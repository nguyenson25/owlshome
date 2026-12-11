// Chat giữa khách và nhân viên/admin. Mỗi cặp (tên, SĐT) = 1 phiên, tự xóa sau 48h không có tin nhắn mới.
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from './db.js';
import { rateLimit } from './ratelimit.js';
import { normPhone } from './phone.js';

export const CHAT_HOURS = 48;
const MAX_MSGS = 500; // chặn spam làm phình DB
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
export const nameKey = (s) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

export const purgeChats = async () =>
  (await pool.query('DELETE FROM chat_sessions WHERE expires_at <= now()')).rowCount;

const msgDto = (m) => ({ id: m.id, sender: m.sender, body: m.body, createdAt: m.created_at, staff: m.staff_name || null });
const MSG_SELECT = `SELECT m.id, m.sender, m.body, m.created_at, u.full_name staff_name
  FROM chat_messages m LEFT JOIN users u ON u.id=m.user_id`;
const bodySchema = z.object({ body: z.string().trim().min(1, 'Tin nhắn trống').max(1000, 'Tin nhắn tối đa 1000 ký tự') });
const afterQ = z.coerce.number().int().min(0).catch(0);

// thêm tin nhắn nếu phiên còn hạn (atomic); trả null nếu phiên đã hết hạn/bị xóa
async function addMessage(sessionId, sender, userId, body) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const s = (await c.query(
      `UPDATE chat_sessions SET last_message_at=now(), expires_at=now() + make_interval(hours => $2::int)
       WHERE id=$1 AND expires_at > now() RETURNING id`, [sessionId, CHAT_HOURS])).rows[0];
    if (!s) { await c.query('ROLLBACK'); return null; }
    const n = (await c.query('SELECT count(*)::int n FROM chat_messages WHERE session_id=$1', [sessionId])).rows[0].n;
    if (n >= MAX_MSGS) { await c.query('ROLLBACK'); return 'full'; }
    const m = (await c.query(
      `INSERT INTO chat_messages (session_id,sender,user_id,body) VALUES ($1,$2,$3,$4) RETURNING id`,
      [sessionId, sender, userId, body])).rows[0];
    await c.query('COMMIT');
    return (await pool.query(`${MSG_SELECT} WHERE m.id=$1`, [m.id])).rows[0];
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// ---------- phía khách (/api/chat)
export const chat = Router();
const startLimit = rateLimit({ max: 20, windowMs: 10 * 60 * 1000 });
const sendLimit = rateLimit({ max: 40, windowMs: 5 * 60 * 1000, message: 'Bạn gửi tin nhắn quá nhanh, vui lòng chờ một chút.' });
const pollLimit = rateLimit({ max: 400, windowMs: 5 * 60 * 1000 });
const GONE = { error: 'Phiên chat đã hết hạn (48 giờ không có tin nhắn). Vui lòng bắt đầu lại.' };

const startSchema = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên').max(60, 'Tên tối đa 60 ký tự'),
  phone: z.string().trim().regex(/^[0-9+\s.-]{8,16}$/, 'Số điện thoại không hợp lệ'),
});
chat.post('/start', startLimit, wrap(async (req, res) => {
  const d = startSchema.parse(req.body);
  const key = nameKey(d.name), phone = normPhone(d.phone);
  await purgeChats().catch(() => {});
  // cùng tên + SĐT -> dùng lại phiên đang còn hạn; chưa có thì tạo mới
  let s = (await pool.query(
    `INSERT INTO chat_sessions (name,name_key,phone,token,expires_at)
     VALUES ($1,$2,$3,$4, now() + make_interval(hours => $5::int))
     ON CONFLICT (name_key, phone) DO UPDATE SET name = chat_sessions.name
     RETURNING *`,
    [d.name.replace(/\s+/g, ' '), key, phone, crypto.randomBytes(24).toString('hex'), CHAT_HOURS])).rows[0];
  res.json({ token: s.token, name: s.name, expiresAt: s.expires_at });
}));

const guestAuth = async (req, res, next) => {try{
  const t = String(req.get('x-chat-token') || '');
  if (!/^[0-9a-f]{48}$/.test(t)) return res.status(401).json({ error: 'Thiếu phiên chat' });
  const s = (await pool.query('SELECT * FROM chat_sessions WHERE token=$1 AND expires_at > now()', [t])).rows[0];
  if (!s) return res.status(410).json(GONE);
  req.chat = s; next();
}catch(e){next(e)}};

chat.get('/messages', pollLimit, guestAuth, wrap(async (req, res) => {
  const after = afterQ.parse(req.query.after);
  const { rows } = await pool.query(`${MSG_SELECT} WHERE m.session_id=$1 AND m.id>$2 ORDER BY m.id LIMIT 200`, [req.chat.id, after]);
  await pool.query(`UPDATE chat_messages SET seen_at=now() WHERE session_id=$1 AND sender='admin' AND seen_at IS NULL`, [req.chat.id]);
  res.json({ name: req.chat.name, expiresAt: req.chat.expires_at, messages: rows.map(msgDto) });
}));
chat.post('/messages', sendLimit, guestAuth, wrap(async (req, res) => {
  const { body } = bodySchema.parse(req.body);
  const m = await addMessage(req.chat.id, 'guest', null, body);
  if (!m) return res.status(410).json(GONE);
  if (m === 'full') return res.status(400).json({ error: 'Cuộc trò chuyện đã đạt giới hạn tin nhắn. Vui lòng gọi điện cho chúng tôi.' });
  res.status(201).json(msgDto(m));
}));

// ---------- phía nhân viên/admin (/api/admin/chats, đã qua requireAuth)
export const chatAdmin = Router();
const idOf = (req) => z.coerce.number().int().parse(req.params.id);
const liveSession = async (id) =>
  (await pool.query('SELECT * FROM chat_sessions WHERE id=$1 AND expires_at > now()', [id])).rows[0];

export const unreadChats = async () =>
  (await pool.query(
    `SELECT count(DISTINCT m.session_id)::int n FROM chat_messages m JOIN chat_sessions s ON s.id=m.session_id
     WHERE m.sender='guest' AND m.seen_at IS NULL AND s.expires_at > now()`)).rows[0].n;

chatAdmin.get('/', wrap(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT s.id, s.name, s.phone, s.created_at, s.last_message_at, s.expires_at,
       (SELECT count(*)::int FROM chat_messages m WHERE m.session_id=s.id AND m.sender='guest' AND m.seen_at IS NULL) unread,
       (SELECT body FROM chat_messages m WHERE m.session_id=s.id ORDER BY m.id DESC LIMIT 1) last_body,
       (SELECT sender FROM chat_messages m WHERE m.session_id=s.id ORDER BY m.id DESC LIMIT 1) last_sender
     FROM chat_sessions s WHERE s.expires_at > now()
     ORDER BY s.last_message_at DESC, s.id DESC LIMIT 200`);
  res.json({
    items: rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, createdAt: r.created_at, lastMessageAt: r.last_message_at,
      expiresAt: r.expires_at, unread: r.unread, lastBody: r.last_body, lastSender: r.last_sender })),
    unreadSessions: rows.filter((r) => r.unread > 0).length,
  });
}));
chatAdmin.get('/:id/messages', wrap(async (req, res) => {
  const s = await liveSession(idOf(req));
  if (!s) return res.status(404).json({ error: 'Phiên chat không tồn tại hoặc đã hết hạn' });
  const after = afterQ.parse(req.query.after);
  const { rows } = await pool.query(`${MSG_SELECT} WHERE m.session_id=$1 AND m.id>$2 ORDER BY m.id LIMIT 200`, [s.id, after]);
  await pool.query(`UPDATE chat_messages SET seen_at=now() WHERE session_id=$1 AND sender='guest' AND seen_at IS NULL`, [s.id]);
  res.json({ session: { id: s.id, name: s.name, phone: s.phone, expiresAt: s.expires_at }, messages: rows.map(msgDto) });
}));
chatAdmin.post('/:id/messages', wrap(async (req, res) => {
  const { body } = bodySchema.parse(req.body);
  const m = await addMessage(idOf(req), 'admin', req.user.id, body);
  if (!m) return res.status(404).json({ error: 'Phiên chat không tồn tại hoặc đã hết hạn' });
  if (m === 'full') return res.status(400).json({ error: 'Cuộc trò chuyện đã đạt giới hạn tin nhắn' });
  res.status(201).json(msgDto(m));
}));
