import express, { Router } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { UPLOAD_DIR, detectImage } from './uploads.js';
import { z } from 'zod';
import { pool } from './db.js';
import { expirePending } from './expiry.js';
import { normPhone } from './phone.js';
import { quote, nightsOf, addDay } from './pricing.js';
import { chatAdmin, unreadChats } from './chat.js';
import { sign, requireAuth, requireRole, loginGuard, hashPassword, checkPassword, DUMMY_HASH } from './auth.js';

export const admin = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const nights = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const adminOnly = requireRole('admin');

const userDto = (u) => ({
  id: u.id, username: u.username, fullName: u.full_name, role: u.role,
  active: u.active, createdAt: u.created_at,
});
const bookingDto = (b) => ({
  id: b.id, code: b.code, status: b.status, checkIn: b.check_in, checkOut: b.check_out,
  nights: nights(b.check_in, b.check_out), guests: b.guests, guestName: b.guest_name,
  phone: b.phone, email: b.email, note: b.note, totalPrice: b.total_price,
  createdAt: b.created_at, roomName: b.room_name, roomSlug: b.room_slug, roomImage: b.room_image, roomLocation: b.room_location,
  handledBy: b.handled_name || null, handledAt: b.handled_at, seen: !!b.seen_at,
  paid: !!b.paid_at, paidAt: b.paid_at, paidBy: b.paid_name || null, source: b.source,
  cancelReason: b.cancel_reason || null, cancelledAt: b.cancelled_at,
  refund: b.refund_id ? { id: b.refund_id, status: b.refund_status, amount: b.refund_amount, reason: b.refund_reason, note: b.refund_note, byGuest: b.refund_by_guest } : null,
});
// trạng thái phòng theo đơn gần nhất chưa kết thúc: trống / đã đặt / đã thanh toán
const occupancyDto = (r) => !r.b_code ? { state: 'free' } : {
  state: r.b_paid ? 'paid' : 'booked', code: r.b_code, guestName: r.b_guest,
  checkIn: r.b_in, checkOut: r.b_out, inStay: r.b_in_stay, bookingStatus: r.b_status,
};
const roomDto = (r) => ({
  id: r.id, slug: r.slug, name: r.name, type: r.type, location: r.location,
  description: r.description, pricePerNight: r.price_per_night, maxGuests: r.max_guests,
  beds: r.beds, areaM2: r.area_m2, amenities: r.amenities, imageUrl: r.image_url, active: r.active,
  occupancy: occupancyDto(r),
});

const ORDER_SELECT = `SELECT o.*, b.code booking_code, b.guest_name, b.phone, r.name room_name, u.full_name handled_name,
  COALESCE((SELECT json_agg(json_build_object('name', i.name, 'qty', i.qty, 'price', i.price) ORDER BY i.id)
            FROM drink_order_items i WHERE i.order_id = o.id), '[]'::json) items
  FROM drink_orders o JOIN bookings b ON b.id=o.booking_id JOIN rooms r ON r.id=b.room_id
  LEFT JOIN users u ON u.id=o.handled_by`;
const orderDto = (o) => ({
  id: o.id, code: o.code, status: o.status, note: o.note, totalPrice: o.total_price,
  createdAt: o.created_at, seen: !!o.seen_at, bookingCode: o.booking_code, guestName: o.guest_name,
  phone: o.phone, roomName: o.room_name, items: o.items, handledBy: o.handled_name || null,
});
const menuDto = (m) => ({
  id: m.id, name: m.name, category: m.category, description: m.description, price: m.price,
  imageUrl: m.image_url, available: m.available, sortOrder: m.sort_order,
});

const BOOKING_SELECT = `SELECT b.*, r.name room_name, r.slug room_slug, r.image_url room_image, r.location room_location, u.full_name handled_name, p.full_name paid_name,
  rf.id refund_id, rf.status refund_status, rf.amount refund_amount, rf.reason refund_reason, rf.decision_note refund_note, rf.by_guest refund_by_guest
  FROM bookings b JOIN rooms r ON r.id=b.room_id
  LEFT JOIN users u ON u.id=b.handled_by LEFT JOIN users p ON p.id=b.paid_by
  LEFT JOIN LATERAL (SELECT * FROM refunds f WHERE f.booking_id=b.id ORDER BY f.id DESC LIMIT 1) rf ON true`;

const REFUND_SELECT = `SELECT f.*, b.code booking_code, b.guest_name, b.phone, b.total_price, b.check_in, b.check_out, b.paid_at, b.status booking_status,
  r.name room_name, ru.full_name requested_name, du.full_name decided_name
  FROM refunds f JOIN bookings b ON b.id=f.booking_id JOIN rooms r ON r.id=b.room_id
  LEFT JOIN users ru ON ru.id=f.requested_by LEFT JOIN users du ON du.id=f.decided_by`;
const refundDto = (f) => ({
  id: f.id, status: f.status, amount: f.amount, reason: f.reason, note: f.decision_note, byGuest: f.by_guest,
  requestedBy: f.by_guest ? 'Khách hàng' : f.requested_name || null, decidedBy: f.decided_name || null, decidedAt: f.decided_at,
  createdAt: f.created_at, seen: !!f.seen_at, bookingCode: f.booking_code, guestName: f.guest_name, phone: f.phone,
  roomName: f.room_name, totalPrice: f.total_price, checkIn: f.check_in, checkOut: f.check_out, bookingStatus: f.booking_status,
});

// ---------- auth
admin.post('/login', loginGuard.check, wrap(async (req, res) => {
  const { username, password } = z.object({
    username: z.string().trim().toLowerCase().min(1).max(50),
    password: z.string().min(1).max(200),
  }).parse(req.body);
  const u = (await pool.query('SELECT * FROM users WHERE username=$1', [username])).rows[0];
  const ok = await checkPassword(password, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok || !u.active) {
    loginGuard.fail(req);
    return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' });
  }
  loginGuard.reset(req);
  res.json({ token: sign(u), user: userDto(u) });
}));

admin.use(requireAuth);
admin.use('/chats', chatAdmin);
admin.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

admin.get('/me', (req, res) => res.json(userDto({ ...req.user })));

admin.post('/change-password', wrap(async (req, res) => {
  const { current, next } = z.object({ current: z.string(), next: z.string().min(8).max(200) }).parse(req.body);
  const u = (await pool.query('SELECT * FROM users WHERE id=$1', [req.user.id])).rows[0];
  if (!(await checkPassword(current, u.password_hash))) return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });
  // tăng token_version: mọi token cũ (kể cả của kẻ đang giữ token) bị vô hiệu; trả token mới cho phiên hiện tại
  const { rows } = await pool.query(
    'UPDATE users SET password_hash=$1, token_version=token_version+1 WHERE id=$2 RETURNING *',
    [await hashPassword(next), u.id]);
  res.json({ ok: true, token: sign(rows[0]) });
}));

admin.post('/logout-all', wrap(async (req, res) => {
  await pool.query('UPDATE users SET token_version=token_version+1 WHERE id=$1', [req.user.id]);
  res.json({ ok: true });
}));

// ---------- thông báo đặt phòng mới (admin + nhân viên)
admin.get('/notifications', wrap(async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const [cb, co, cr] = await Promise.all([
    pool.query('SELECT count(*)::int n FROM bookings WHERE seen_at IS NULL'),
    pool.query('SELECT count(*)::int n FROM drink_orders WHERE seen_at IS NULL'),
    isAdmin ? pool.query("SELECT count(*)::int n FROM refunds WHERE status='requested' AND seen_at IS NULL") : { rows: [{ n: 0 }] },
  ]);
  const [bk, od, rf] = await Promise.all([
    pool.query(`${BOOKING_SELECT} ORDER BY GREATEST(b.created_at, COALESCE(b.cancelled_at, b.created_at)) DESC LIMIT 10`),
    pool.query(`${ORDER_SELECT} ORDER BY o.created_at DESC LIMIT 10`),
    isAdmin ? pool.query(`${REFUND_SELECT} WHERE f.status='requested' ORDER BY f.created_at DESC LIMIT 10`) : { rows: [] },
  ]);
  const at = (x) => new Date(x.kind === 'booking' && x.cancelReason === 'guest' && x.cancelledAt ? x.cancelledAt : x.createdAt);
  const items = [...bk.rows.map((r) => ({ kind: 'booking', ...bookingDto(r) })), ...od.rows.map((r) => ({ kind: 'order', ...orderDto(r) })), ...rf.rows.map((r) => ({ kind: 'refund', ...refundDto(r) }))]
    .map((x) => ({ ...x, activityAt: at(x) })).sort((x, y) => y.activityAt - x.activityAt).slice(0, 10);
  // số yêu cầu hoàn tiền còn chờ duyệt (khác unreadRefunds: không mất đi khi đã bấm "đã đọc")
  const openRefunds = isAdmin ? (await pool.query("SELECT count(*)::int n FROM refunds WHERE status='requested'")).rows[0].n : 0;
  res.json({ openRefunds, unreadChats: await unreadChats(), unread: cb.rows[0].n + co.rows[0].n + cr.rows[0].n, unreadBookings: cb.rows[0].n, unreadOrders: co.rows[0].n, unreadRefunds: cr.rows[0].n, items });
}));
admin.post('/notifications/read', wrap(async (req, res) => {
  if (req.user.role === 'admin') await pool.query('UPDATE refunds SET seen_at=now() WHERE seen_at IS NULL');
  await pool.query('UPDATE bookings SET seen_at=now() WHERE seen_at IS NULL');
  await pool.query('UPDATE drink_orders SET seen_at=now() WHERE seen_at IS NULL');
  res.json({ ok: true });
}));

// ---------- đặt phòng
const pageQ = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
admin.get('/bookings', wrap(async (req, res) => {
  const q = z.object({
    status: z.enum(['pending', 'confirmed', 'cancelled']).optional(),
    q: z.string().trim().max(60).optional(), ...pageQ,
  }).parse(req.query);
  await expirePending().catch(() => {});
  const like = q.q ? `%${q.q.replace(/[%_\\]/g, '\\$&')}%` : null;
  const phoneLike = q.q && /^[0-9+\s.-]{3,}$/.test(q.q) ? `%${normPhone(q.q)}%` : like;
  const SEARCH = `($1::text IS NULL OR b.code ILIKE $1 OR unaccent(b.guest_name) ILIKE unaccent($1) OR b.phone ILIKE $2)`;
  const [list, cnt] = await Promise.all([
    pool.query(`${BOOKING_SELECT} WHERE ($3::text IS NULL OR b.status=$3) AND ${SEARCH}
      ORDER BY b.created_at DESC, b.id DESC LIMIT $4 OFFSET $5`,
      [like, phoneLike, q.status || null, q.pageSize, (q.page - 1) * q.pageSize]),
    pool.query(`SELECT b.status, count(*)::int n FROM bookings b WHERE ${SEARCH} GROUP BY b.status`, [like, phoneLike]),
  ]);
  const counts = { pending: 0, confirmed: 0, cancelled: 0 };
  for (const r of cnt.rows) counts[r.status] = r.n;
  counts.all = counts.pending + counts.confirmed + counts.cancelled;
  res.json({ items: list.rows.map(bookingDto), total: q.status ? counts[q.status] : counts.all, counts, page: q.page, pageSize: q.pageSize });
}));

admin.patch('/bookings/:id/status', wrap(async (req, res) => {
  const { status } = z.object({ status: z.enum(['pending', 'confirmed', 'cancelled']) }).parse(req.body);
  const id = z.coerce.number().int().parse(req.params.id);
  const cur = (await pool.query('SELECT * FROM bookings WHERE id=$1', [id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'Không tìm thấy đặt phòng' });
  const isAdmin = req.user.role === 'admin';
  // admin: đổi tự do; nhân viên: chỉ xác nhận đơn đang chờ, hoặc hủy đơn chưa hủy
  const allowed = isAdmin
    ? status !== cur.status
    : (cur.status === 'pending' && ['confirmed', 'cancelled'].includes(status)) ||
      (cur.status === 'confirmed' && status === 'cancelled');
  if (!allowed) return res.status(403).json({ error: 'Bạn không có quyền đổi sang trạng thái này' });
  if (status === 'cancelled' && cur.paid_at)
    return res.status(400).json({ error: 'Đơn đã thanh toán: hãy dùng “Hủy & hoàn tiền” để admin xác nhận hoàn tiền.' });
  try {
    await pool.query(
      `UPDATE bookings SET status=$1::text, handled_by=$2, handled_at=now(), seen_at=COALESCE(seen_at, now()),
         cancel_reason = CASE WHEN $1::text='cancelled' THEN 'staff' END, cancelled_at = CASE WHEN $1::text='cancelled' THEN now() END WHERE id=$3`,
      [status, req.user.id, id]);
  } catch (e) {
    if (e.code === '23P01') return res.status(409).json({ error: 'Khoảng ngày này đã có đơn khác, không thể khôi phục' });
    throw e;
  }
  if (status === 'cancelled') await pool.query(`UPDATE drink_orders SET status='cancelled', handled_at=now() WHERE booking_id=$1 AND status='new'`, [id]);
  res.json(bookingDto((await pool.query(`${BOOKING_SELECT} WHERE b.id=$1`, [id])).rows[0]));
}));

admin.patch('/bookings/:id/payment', wrap(async (req, res) => {
  const { paid } = z.object({ paid: z.boolean() }).parse(req.body);
  const id = z.coerce.number().int().parse(req.params.id);
  const cur = (await pool.query('SELECT * FROM bookings WHERE id=$1', [id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'Không tìm thấy đặt phòng' });
  if (cur.status === 'cancelled') return res.status(400).json({ error: 'Đơn đã hủy, không thể cập nhật thanh toán' });
  if (!paid && req.user.role !== 'admin') return res.status(403).json({ error: 'Chỉ admin được bỏ đánh dấu thanh toán' });
  if (!paid && (await pool.query(`SELECT 1 FROM refunds WHERE booking_id=$1 AND status='requested'`, [id])).rowCount)
    return res.status(400).json({ error: 'Đơn đang có yêu cầu hoàn tiền chờ duyệt.' });
  await pool.query('UPDATE bookings SET paid_at=$1, paid_by=$2, handled_at=CASE WHEN $1::timestamptz IS NULL THEN now() ELSE handled_at END WHERE id=$3',
    [paid ? new Date() : null, paid ? req.user.id : null, id]);
  res.json(bookingDto((await pool.query(`${BOOKING_SELECT} WHERE b.id=$1`, [id])).rows[0]));
}));

// ---------- hoàn tiền khi hủy đơn đã thanh toán
// Nhân viên chỉ gửi yêu cầu; admin xác nhận (duyệt/từ chối). Admin tự hủy thì duyệt luôn.
export async function approveRefund(c, refundId, userId, amount, note) {
  const f = (await c.query('SELECT * FROM refunds WHERE id=$1 FOR UPDATE', [refundId])).rows[0];
  if (!f || f.status !== 'requested') throw Object.assign(new Error('Yêu cầu hoàn tiền đã được xử lý'), { http: 409 });
  const b = (await c.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [f.booking_id])).rows[0];
  if (amount > b.total_price) throw Object.assign(new Error('Số tiền hoàn không được lớn hơn tổng tiền đơn'), { http: 400 });
  // hoàn tiền = hủy đơn, bỏ trạng thái đã thanh toán (lịch sử nằm ở bảng refunds), hủy đồ uống chưa nhận
  await c.query(
    `UPDATE bookings SET status='cancelled', cancel_reason=$2, cancelled_at=now(), paid_at=NULL, paid_by=NULL,
       handled_by=$3, handled_at=now(), seen_at=COALESCE(seen_at, now()) WHERE id=$1`,
    [b.id, f.by_guest ? 'guest' : 'staff', userId]);
  await c.query(`UPDATE drink_orders SET status='cancelled', handled_at=now() WHERE booking_id=$1 AND status='new'`, [b.id]);
  await c.query(`UPDATE refunds SET status='approved', amount=$2, decided_by=$3, decided_at=now(), decision_note=$4, seen_at=COALESCE(seen_at, now()) WHERE id=$1`,
    [f.id, amount, userId, note || null]);
}
const inTx = async (fn) => {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
};
const httpErr = (res, e) => e.http ? res.status(e.http).json({ error: e.message }) : null;

admin.post('/bookings/:id/refund', wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const d = z.object({
    reason: z.string().trim().min(3, 'Vui lòng nhập lý do hủy').max(300),
    amount: z.number().int().min(0).optional(), note: z.string().trim().max(300).optional(),
  }).parse(req.body);
  const b = (await pool.query('SELECT * FROM bookings WHERE id=$1', [id])).rows[0];
  if (!b) return res.status(404).json({ error: 'Không tìm thấy đặt phòng' });
  if (b.status === 'cancelled') return res.status(400).json({ error: 'Đơn đã hủy' });
  if (!b.paid_at) return res.status(400).json({ error: 'Đơn chưa thanh toán, dùng nút “Hủy” thông thường.' });
  const isAdmin = req.user.role === 'admin';
  const amount = d.amount ?? b.total_price;
  if (amount > b.total_price) return res.status(400).json({ error: 'Số tiền hoàn không được lớn hơn tổng tiền đơn' });
  try {
    await inTx(async (c) => {
      const f = (await c.query(
        `INSERT INTO refunds (booking_id, amount, reason, requested_by) VALUES ($1,$2,$3,$4) RETURNING id`,
        [id, b.total_price, d.reason, req.user.id])).rows[0];
      if (isAdmin) await approveRefund(c, f.id, req.user.id, amount, d.note);
    });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Đơn này đã có yêu cầu hoàn tiền đang chờ duyệt' });
    if (httpErr(res, e)) return;
    throw e;
  }
  res.status(201).json(bookingDto((await pool.query(`${BOOKING_SELECT} WHERE b.id=$1`, [id])).rows[0]));
}));

admin.get('/refunds', adminOnly, wrap(async (req, res) => {
  const q = z.object({ status: z.enum(['requested', 'approved', 'rejected']).optional(), ...pageQ }).parse(req.query);
  const [list, cnt] = await Promise.all([
    pool.query(`${REFUND_SELECT} WHERE ($1::text IS NULL OR f.status=$1) ORDER BY (f.status='requested') DESC, f.created_at DESC, f.id DESC LIMIT $2 OFFSET $3`,
      [q.status || null, q.pageSize, (q.page - 1) * q.pageSize]),
    pool.query('SELECT status, count(*)::int n FROM refunds GROUP BY status'),
  ]);
  const counts = { requested: 0, approved: 0, rejected: 0 };
  for (const r of cnt.rows) counts[r.status] = r.n;
  counts.all = counts.requested + counts.approved + counts.rejected;
  res.json({ items: list.rows.map(refundDto), total: q.status ? counts[q.status] : counts.all, counts, page: q.page, pageSize: q.pageSize });
}));

admin.patch('/refunds/:id', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const d = z.object({
    decision: z.enum(['approve', 'reject']),
    amount: z.number().int().min(0).optional(),
    note: z.string().trim().max(300).optional(),
  }).parse(req.body);
  if (d.decision === 'reject' && !(d.note && d.note.length >= 3)) return res.status(400).json({ error: 'Vui lòng nhập lý do từ chối' });
  try {
    await inTx(async (c) => {
      const f = (await c.query('SELECT * FROM refunds WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!f) throw Object.assign(new Error('Không tìm thấy yêu cầu'), { http: 404 });
      if (f.status !== 'requested') throw Object.assign(new Error('Yêu cầu đã được xử lý'), { http: 409 });
      if (d.decision === 'approve') await approveRefund(c, id, req.user.id, d.amount ?? f.amount, d.note);
      else await c.query(`UPDATE refunds SET status='rejected', decided_by=$2, decided_at=now(), decision_note=$3, seen_at=COALESCE(seen_at, now()) WHERE id=$1`, [id, req.user.id, d.note]);
    });
  } catch (e) { if (httpErr(res, e)) return; throw e; }
  res.json(refundDto((await pool.query(`${REFUND_SELECT} WHERE f.id=$1`, [id])).rows[0]));
}));

// ---------- phòng (chỉ admin)
const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'phong';
const imageUrl = z.string().trim().min(1).max(500).refine((u) => u.startsWith('/') || /^https?:\/\//.test(u), 'Đường dẫn ảnh không hợp lệ');
// ảnh phụ của bài đăng (ngoài ảnh bìa): thay toàn bộ theo đúng thứ tự gửi lên
const loadImages = async (c, ids) => {
  const { rows } = await c.query('SELECT room_id, url FROM room_images WHERE room_id = ANY($1::int[]) ORDER BY sort_order, id', [ids]);
  const m = new Map(); for (const r of rows) m.set(r.room_id, [...(m.get(r.room_id) || []), r.url]);
  return m;
};
const saveImages = async (c, id, urls) => {
  await c.query('DELETE FROM room_images WHERE room_id=$1', [id]);
  if (urls.length) await c.query('INSERT INTO room_images (room_id, url, sort_order) SELECT $1, u, o - 1 FROM unnest($2::text[]) WITH ORDINALITY t(u, o)', [id, urls]);
};
const roomSchema = z.object({
  name: z.string().trim().min(2).max(100),
  type: z.string().trim().min(1).max(50),
  location: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(2000),
  pricePerNight: z.number().int().positive(),
  maxGuests: z.number().int().positive().max(50),
  beds: z.number().int().min(1).max(50),
  areaM2: z.number().int().positive().nullable().optional(),
  amenities: z.array(z.string().trim().min(1).max(40)).max(30),
  imageUrl: imageUrl,
  images: z.array(imageUrl).max(10, 'Tối đa 10 ảnh phụ').optional(),
  active: z.boolean(),
});
const COL = { name: 'name', type: 'type', location: 'location', description: 'description',
  pricePerNight: 'price_per_night', maxGuests: 'max_guests', beds: 'beds', areaM2: 'area_m2',
  amenities: 'amenities', imageUrl: 'image_url', active: 'active' };

admin.get('/rooms', adminOnly, wrap(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT r.*, c.code b_code, c.guest_name b_guest, c.check_in b_in, c.check_out b_out,
           c.status b_status, c.paid_at b_paid, c.in_stay b_in_stay
    FROM rooms r LEFT JOIN LATERAL (
      SELECT b.code, b.guest_name, b.check_in, b.check_out, b.status, b.paid_at,
             (b.check_in <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS in_stay
      FROM bookings b
      WHERE b.room_id = r.id AND b.status <> 'cancelled'
        AND b.check_out > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      ORDER BY b.check_in LIMIT 1) c ON true
    ORDER BY r.id`);
  // toàn bộ đơn còn hiệu lực chưa kết thúc của từng phòng (không chỉ đơn gần nhất)
  const st = await pool.query(`
    SELECT b.room_id, b.code, b.guest_name, b.phone, b.check_in, b.check_out, b.status, b.paid_at,
           (b.check_in <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS in_stay
    FROM bookings b WHERE b.status <> 'cancelled' AND b.check_out > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    ORDER BY b.check_in, b.id`);
  const by = new Map();
  for (const b of st.rows) {
    if (!by.has(b.room_id)) by.set(b.room_id, []);
    by.get(b.room_id).push({ code: b.code, guestName: b.guest_name, phone: b.phone, checkIn: b.check_in, checkOut: b.check_out,
      status: b.status, paid: !!b.paid_at, inStay: b.in_stay });
  }
  const imgs = await loadImages(pool, rows.map((r) => r.id));
  res.json(rows.map((r) => ({ ...roomDto(r), images: imgs.get(r.id) || [], stays: by.get(r.id) || [] })));
}));

// lịch phòng: các đơn còn hiệu lực giao với khoảng [from, to)
admin.get('/rooms/:id/bookings', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const { from, to } = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
  const { rows } = await pool.query(
    `${BOOKING_SELECT} WHERE b.room_id=$1 AND b.status<>'cancelled' AND b.check_in < $3::date AND b.check_out > $2::date
     ORDER BY b.check_in`, [id, from, to]);
  res.json(rows.map(bookingDto));
}));

admin.post('/rooms', adminOnly, wrap(async (req, res) => {
  const d = roomSchema.parse(req.body);
  const base = slugify(d.name);
  let slug = base;
  for (let i = 2; (await pool.query('SELECT 1 FROM rooms WHERE slug=$1', [slug])).rowCount; i++) slug = `${base}-${i}`;
  const room = await inTx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO rooms (slug,name,type,location,description,price_per_night,max_guests,beds,area_m2,amenities,image_url,active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [slug, d.name, d.type, d.location, d.description, d.pricePerNight, d.maxGuests, d.beds,
       d.areaM2 ?? null, d.amenities, d.imageUrl, d.active]);
    await saveImages(c, rows[0].id, d.images || []);
    return rows[0];
  });
  res.status(201).json({ ...roomDto(room), images: d.images || [] });
}));

admin.patch('/rooms/:id', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const d = roomSchema.partial().parse(req.body);
  const keys = Object.keys(d).filter((k) => COL[k]);
  if (!keys.length && d.images === undefined) return res.status(400).json({ error: 'Không có dữ liệu để cập nhật' });
  const room = await inTx(async (c) => {
    const { rows } = keys.length
      ? await c.query(`UPDATE rooms SET ${keys.map((k, i) => `${COL[k]}=$${i + 1}`).join(', ')} WHERE id=$${keys.length + 1} RETURNING *`, [...keys.map((k) => d[k]), id])
      : await c.query('SELECT * FROM rooms WHERE id=$1', [id]);
    if (!rows[0]) return null;
    if (d.images !== undefined) await saveImages(c, id, d.images);
    return rows[0];
  });
  if (!room) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  res.json({ ...roomDto(room), images: (await loadImages(pool, [id])).get(id) || [] });
}));

// xóa bài đăng: chỉ khi phòng chưa từng có đơn đặt (đơn cũ cần giữ cho báo cáo/hóa đơn); nếu đã có đơn thì ẩn bài đăng
admin.delete('/rooms/:id', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  if (!(await pool.query('SELECT 1 FROM rooms WHERE id=$1', [id])).rowCount) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  const n = (await pool.query('SELECT count(*)::int n FROM bookings WHERE room_id=$1', [id])).rows[0].n;
  if (n) return res.status(409).json({ error: `Phòng đã có ${n} đơn đặt nên không thể xóa (cần giữ lịch sử và báo cáo). Hãy ẩn bài đăng thay vì xóa.` });
  await pool.query('DELETE FROM rooms WHERE id=$1', [id]);
  res.json({ ok: true });
}));

// ---------- đặt phòng thủ công (khách đặt ngoài web: gọi điện, Airbnb, Booking.com, trực tiếp…)
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, 'Ngày không hợp lệ');
const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const SOURCES = ['direct', 'airbnb', 'booking', 'other'];

admin.post('/bookings', wrap(async (req, res) => {
  const d = z.object({
    roomId: z.number().int(), checkIn: dateStr, checkOut: dateStr,
    guests: z.number().int().min(1).max(50),
    guestName: z.string().trim().min(2, 'Vui lòng nhập tên khách').max(100),
    phone: z.string().trim().regex(/^([0-9+\s.-]{8,16})?$/, 'Số điện thoại không hợp lệ').optional(),
    email: z.string().trim().email().optional().or(z.literal('')),
    note: z.string().trim().max(500).optional(),
    source: z.enum(SOURCES).default('direct'),
    status: z.enum(['confirmed', 'pending']).default('confirmed'),
    totalPrice: z.number().int().min(0).optional(),
    paid: z.boolean().default(false),
  }).parse(req.body);
  const n = nights(d.checkIn, d.checkOut);
  if (n < 1) return res.status(400).json({ error: 'Ngày trả phòng phải sau ngày nhận phòng' });
  if (n > 365) return res.status(400).json({ error: 'Kỳ lưu trú tối đa 365 đêm' });
  const room = (await pool.query('SELECT * FROM rooms WHERE id=$1', [d.roomId])).rows[0];
  if (!room) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  if (d.guests > room.max_guests) return res.status(400).json({ error: `Phòng tối đa ${room.max_guests} khách` });
  // chủ nhà tự nhập thì không bị chặn bởi ngày đã khóa; chỉ chặn trùng với đơn khác (ràng buộc DB)
  const total = d.totalPrice ?? (await quote(pool, room, d.checkIn, d.checkOut)).total;
  const code = 'OWL' + crypto.randomBytes(4).toString('hex').toUpperCase();
  let id;
  try {
    id = (await pool.query(
      `INSERT INTO bookings (code,room_id,check_in,check_out,guests,guest_name,phone,email,note,total_price,status,source,
                             seen_at,handled_by,handled_at,paid_at,paid_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now(),$13,now(),$14,$15) RETURNING id`,
      [code, room.id, d.checkIn, d.checkOut, d.guests, d.guestName, d.phone ? normPhone(d.phone) : '',
       d.email || null, d.note || null, total, d.status, d.source, req.user.id,
       d.paid ? new Date() : null, d.paid ? req.user.id : null])).rows[0].id;
  } catch (e) {
    if (e.code === '23P01') return res.status(409).json({ error: 'Phòng đã có đơn khác trong khoảng ngày này' });
    throw e;
  }
  res.status(201).json(bookingDto((await pool.query(`${BOOKING_SELECT} WHERE b.id=$1`, [id])).rows[0]));
}));

// ---------- giá theo ngày + khóa lịch (admin)
const rangeQ = z.object({ from: dateStr, to: dateStr });
admin.get('/rooms/:id/days', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const { from, to } = rangeQ.parse(req.query);
  const { rows } = await pool.query(
    'SELECT day, price, blocked FROM room_days WHERE room_id=$1 AND day >= $2::date AND day < $3::date ORDER BY day', [id, from, to]);
  res.json(rows);
}));

// đặt giá và/hoặc khóa/mở cho mọi ngày trong [from, to] (gồm cả hai đầu); price = null: về giá mặc định
admin.put('/rooms/:id/days', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const d = z.object({
    from: dateStr, to: dateStr,
    price: z.number().int().min(1000, 'Giá tối thiểu 1.000₫').max(1e9).nullable().optional(),
    blocked: z.boolean().optional(),
  }).parse(req.body);
  if (d.price === undefined && d.blocked === undefined) return res.status(400).json({ error: 'Không có thay đổi nào' });
  if (d.to < d.from) return res.status(400).json({ error: 'Khoảng ngày không hợp lệ' });
  if (nights(d.from, d.to) >= 366) return res.status(400).json({ error: 'Chỉ chọn tối đa 366 ngày mỗi lần' });
  if (!(await pool.query('SELECT 1 FROM rooms WHERE id=$1', [id])).rowCount) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  const out = await inTx(async (c) => {
    const days = nightsOf(d.from, addDay(d.to, 1));
    const ex = new Map((await c.query('SELECT day, price, blocked FROM room_days WHERE room_id=$1 AND day BETWEEN $2::date AND $3::date', [id, d.from, d.to])).rows.map((r) => [r.day, r]));
    // không khóa ngày đã có khách (đơn còn hiệu lực)
    const taken = new Set();
    if (d.blocked === true) {
      const bk = await c.query(`SELECT check_in, check_out FROM bookings WHERE room_id=$1 AND status<>'cancelled' AND check_in <= $3::date AND check_out > $2::date`, [id, d.from, d.to]);
      for (const b of bk.rows) for (const x of nightsOf(b.check_in, b.check_out)) taken.add(x);
    }
    const keep = [], price = [], blocked = [], drop = [];
    let skipped = 0;
    for (const day of days) {
      if (taken.has(day)) { skipped++; continue; }
      const cur = ex.get(day);
      const p = d.price !== undefined ? d.price : cur?.price ?? null;
      const b = d.blocked !== undefined ? d.blocked : cur?.blocked ?? false;
      if (p === null && !b) drop.push(day); else { keep.push(day); price.push(p); blocked.push(b); }
    }
    if (keep.length) await c.query(
      `INSERT INTO room_days (room_id, day, price, blocked) SELECT $1, * FROM unnest($2::date[], $3::int[], $4::bool[])
       ON CONFLICT (room_id, day) DO UPDATE SET price=EXCLUDED.price, blocked=EXCLUDED.blocked`, [id, keep, price, blocked]);
    if (drop.length) await c.query('DELETE FROM room_days WHERE room_id=$1 AND day = ANY($2::date[])', [id, drop]);
    return { updated: keep.length + drop.length, skipped };
  });
  res.json(out);
}));

// ---------- hôm nay: đặt mới, khách đến/đi, việc cần làm
const TASK_SELECT = `SELECT t.*, b.code booking_code, b.guest_name, r.name room_name, u.full_name done_name
  FROM tasks t LEFT JOIN bookings b ON b.id=t.booking_id LEFT JOIN rooms r ON r.id=COALESCE(t.room_id, b.room_id)
  LEFT JOIN users u ON u.id=t.done_by`;
const taskDto = (t) => ({
  id: t.id, title: t.title, kind: t.kind, dueDate: t.due_date, done: !!t.done_at, doneAt: t.done_at, doneBy: t.done_name || null,
  bookingCode: t.booking_code || null, guestName: t.guest_name || null, roomName: t.room_name || null,
});

admin.get('/today', wrap(async (req, res) => {
  await expirePending().catch(() => {});
  const t = vnToday();
  // mỗi đơn có khách trả phòng hôm nay tự có một việc "dọn phòng"
  await pool.query(
    `INSERT INTO tasks (title, kind, due_date, booking_id, room_id)
     SELECT 'Dọn phòng ' || r.name || ' sau khi ' || b.guest_name || ' trả phòng', 'cleaning', b.check_out, b.id, b.room_id
     FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE b.check_out=$1::date AND b.status<>'cancelled'
     ON CONFLICT (booking_id) WHERE kind='cleaning' DO NOTHING`, [t]);
  const isAdmin = req.user.role === 'admin';
  const [arr, dep, inh, fresh, pend, tasks, drinks, refunds] = await Promise.all([
    pool.query(`${BOOKING_SELECT} WHERE b.check_in=$1::date AND b.status<>'cancelled' ORDER BY r.name, b.id`, [t]),
    pool.query(`${BOOKING_SELECT} WHERE b.check_out=$1::date AND b.status<>'cancelled' ORDER BY r.name, b.id`, [t]),
    pool.query(`SELECT count(*)::int n FROM bookings WHERE status<>'cancelled' AND check_in <= $1::date AND check_out > $1::date`, [t]),
    pool.query(`${BOOKING_SELECT} WHERE b.source='web' AND b.status<>'cancelled' AND (b.seen_at IS NULL OR b.created_at > now() - interval '24 hours')
                ORDER BY b.created_at DESC LIMIT 20`),
    pool.query(`SELECT count(*)::int n FROM bookings WHERE status='pending'`),
    pool.query(`${TASK_SELECT} WHERE (t.booking_id IS NULL OR b.status<>'cancelled') AND (
        (t.done_at IS NULL AND t.due_date <= $1::date + 7) OR (t.done_at IS NOT NULL AND (t.done_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $1::date))
      ORDER BY (t.done_at IS NOT NULL), t.due_date, t.id`, [t]),
    pool.query(`SELECT count(*)::int n FROM drink_orders WHERE status='new'`),
    isAdmin ? pool.query(`SELECT count(*)::int n FROM refunds WHERE status='requested'`) : { rows: [{ n: 0 }] },
  ]);
  const all = tasks.rows.map(taskDto);
  res.json({
    date: t,
    arrivals: arr.rows.map(bookingDto), departures: dep.rows.map(bookingDto), inHouse: inh.rows[0].n,
    newBookings: fresh.rows.map(bookingDto), pendingCount: pend.rows[0].n,
    newOrders: drinks.rows[0].n, openRefunds: refunds.rows[0].n,
    tasks: all.filter((x) => !x.done && x.dueDate <= t), upcomingTasks: all.filter((x) => !x.done && x.dueDate > t),
    doneTasks: all.filter((x) => x.done),
  });
}));

admin.post('/tasks', wrap(async (req, res) => {
  const d = z.object({
    title: z.string().trim().min(2, 'Vui lòng nhập nội dung việc cần làm').max(200),
    dueDate: dateStr, bookingId: z.number().int().optional(), roomId: z.number().int().optional(),
  }).parse(req.body);
  let roomId = d.roomId ?? null;
  if (d.bookingId) {
    const b = (await pool.query('SELECT room_id FROM bookings WHERE id=$1', [d.bookingId])).rows[0];
    if (!b) return res.status(404).json({ error: 'Không tìm thấy đặt phòng' });
    roomId = b.room_id;
  }
  const id = (await pool.query(
    'INSERT INTO tasks (title, due_date, booking_id, room_id, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [d.title, d.dueDate, d.bookingId ?? null, roomId, req.user.id])).rows[0].id;
  res.status(201).json(taskDto((await pool.query(`${TASK_SELECT} WHERE t.id=$1`, [id])).rows[0]));
}));
admin.patch('/tasks/:id', wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const { done } = z.object({ done: z.boolean() }).parse(req.body);
  const r = await pool.query('UPDATE tasks SET done_at=$2, done_by=$3 WHERE id=$1', [id, done ? new Date() : null, done ? req.user.id : null]);
  if (!r.rowCount) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  res.json(taskDto((await pool.query(`${TASK_SELECT} WHERE t.id=$1`, [id])).rows[0]));
}));
admin.delete('/tasks/:id', wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const r = await pool.query(`DELETE FROM tasks WHERE id=$1 AND kind='custom'`, [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Không xóa được (việc dọn phòng tự động chỉ có thể đánh dấu hoàn thành)' });
  res.json({ ok: true });
}));

// ---------- thu nhập / hiệu suất / báo cáo (admin)
// Doanh thu của một đơn được chia đều cho các đêm lưu trú, nên báo cáo theo khoảng ngày luôn khớp với lịch.
admin.get('/reports', adminOnly, wrap(async (req, res) => {
  const { from, to } = rangeQ.parse(req.query);
  if (to < from) return res.status(400).json({ error: 'Khoảng ngày không hợp lệ' });
  const days = nights(from, to) + 1;
  if (days > 366) return res.status(400).json({ error: 'Báo cáo tối đa 366 ngày' });
  const [rooms, nl, blk, bk, rf, dr] = await Promise.all([
    pool.query('SELECT id, name, active FROM rooms ORDER BY id'),
    pool.query(`SELECT b.room_id, b.status, b.source, g::date AS day, b.total_price::float8 / (b.check_out - b.check_in) AS rev, (b.paid_at IS NOT NULL) AS paid
      FROM bookings b CROSS JOIN LATERAL generate_series(b.check_in::timestamp, (b.check_out - 1)::timestamp, interval '1 day') g
      WHERE b.status <> 'cancelled' AND b.check_in <= $2::date AND b.check_out > $1::date AND g::date BETWEEN $1::date AND $2::date`, [from, to]),
    // ngày khóa mà không có khách ở: không tính là phòng có thể bán
    pool.query(`SELECT d.room_id, d.day FROM room_days d WHERE d.blocked AND d.day BETWEEN $1::date AND $2::date
      AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.room_id=d.room_id AND b.status<>'cancelled' AND d.day >= b.check_in AND d.day < b.check_out)`, [from, to]),
    pool.query(`SELECT status, source, count(*)::int n, COALESCE(sum(total_price),0)::float8 amount,
        avg(check_out - check_in)::float8 avg_nights, avg(guests)::float8 avg_guests
      FROM bookings WHERE check_in BETWEEN $1::date AND $2::date GROUP BY status, source`, [from, to]),
    pool.query(`SELECT COALESCE(sum(amount),0)::float8 n FROM refunds WHERE status='approved' AND (decided_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1::date AND $2::date`, [from, to]),
    pool.query(`SELECT COALESCE(sum(total_price),0)::float8 n FROM drink_orders WHERE status='delivered' AND (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1::date AND $2::date`, [from, to]),
  ]);
  const confirmed = nl.rows.filter((r) => r.status === 'confirmed');
  const pendingRevenue = nl.rows.filter((r) => r.status === 'pending').reduce((s, r) => s + r.rev, 0);
  const series = new Map(nightsOf(from, addDay(to, 1)).map((day) => [day, { day, revenue: 0, paid: 0, nights: 0, available: 0 }]));
  const perRoom = new Map(rooms.rows.map((r) => [r.id, { id: r.id, name: r.name, active: r.active, revenue: 0, paid: 0, nights: 0, blocked: 0 }]));
  const perSource = new Map();
  for (const r of confirmed) {
    const s = series.get(r.day), p = perRoom.get(r.room_id);
    s.revenue += r.rev; s.nights++; p.revenue += r.rev; p.nights++;
    if (r.paid) { s.paid += r.rev; p.paid += r.rev; }
    const so = perSource.get(r.source) || { source: r.source, nights: 0, revenue: 0 }; so.nights++; so.revenue += r.rev; perSource.set(r.source, so);
  }
  // phòng đang ẩn chỉ tính vào số đêm bán được nếu trong kỳ vẫn có khách ở
  const sellable = new Set([...perRoom.values()].filter((p) => p.active || p.nights).map((p) => p.id));
  for (const s of series.values()) s.available = sellable.size;
  for (const r of blk.rows) if (sellable.has(r.room_id)) { series.get(r.day).available--; perRoom.get(r.room_id).blocked++; }
  const roomsOut = [...perRoom.values()].filter((p) => sellable.has(p.id)).map((p) => {
    const available = days - p.blocked;
    return { id: p.id, name: p.name, revenue: Math.round(p.revenue), paid: Math.round(p.paid), nights: p.nights, available,
      occupancy: available ? p.nights / available : 0, adr: p.nights ? Math.round(p.revenue / p.nights) : 0 };
  });
  const sum = (k) => roomsOut.reduce((s, r) => s + r[k], 0);
  const revenue = confirmed.reduce((s, r) => s + r.rev, 0), paid = confirmed.filter((r) => r.paid).reduce((s, r) => s + r.rev, 0);
  const nightsSold = confirmed.length, available = sum('available');
  const by = (st) => bk.rows.filter((r) => r.status === st);
  const cnt = (rows) => rows.reduce((s, r) => s + r.n, 0);
  const totalBookings = cnt(bk.rows), cancelled = cnt(by('cancelled'));
  const live = bk.rows.filter((r) => r.status !== 'cancelled'), liveN = cnt(live);
  const wavg = (k) => liveN ? live.reduce((s, r) => s + r[k] * r.n, 0) / liveN : 0;
  res.json({
    from, to, days,
    summary: {
      revenue: Math.round(revenue), paid: Math.round(paid), unpaid: Math.round(revenue - paid), pending: Math.round(pendingRevenue),
      refunded: Math.round(rf.rows[0].n), drinks: Math.round(dr.rows[0].n),
      nights: nightsSold, available, occupancy: available ? nightsSold / available : 0,
      adr: nightsSold ? Math.round(revenue / nightsSold) : 0, revpar: available ? Math.round(revenue / available) : 0,
      bookings: totalBookings, confirmed: cnt(by('confirmed')), pendingBookings: cnt(by('pending')), cancelled,
      cancelRate: totalBookings ? cancelled / totalBookings : 0, avgNights: wavg('avg_nights'), avgGuests: wavg('avg_guests'),
    },
    series: [...series.values()].map((s) => ({ ...s, revenue: Math.round(s.revenue), paid: Math.round(s.paid) })),
    rooms: roomsOut.sort((a, b) => b.revenue - a.revenue),
    sources: [...perSource.values()].map((s) => ({ ...s, revenue: Math.round(s.revenue) })).sort((a, b) => b.revenue - a.revenue),
  });
}));

// ---------- người dùng (chỉ admin)
admin.get('/users', adminOnly, wrap(async (_req, res) => {
  res.json((await pool.query('SELECT * FROM users ORDER BY id')).rows.map(userDto));
}));

admin.post('/users', adminOnly, wrap(async (req, res) => {
  const d = z.object({
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, 'Tên đăng nhập 3–30 ký tự: chữ thường, số, . _ -'),
    password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(200),
    fullName: z.string().trim().min(2).max(100),
    role: z.enum(['admin', 'staff']),
  }).parse(req.body);
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (username,password_hash,full_name,role) VALUES ($1,$2,$3,$4) RETURNING *`,
      [d.username, await hashPassword(d.password), d.fullName, d.role]);
    res.status(201).json(userDto(rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Tên đăng nhập đã tồn tại' });
    throw e;
  }
}));

admin.patch('/users/:id', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const d = z.object({
    fullName: z.string().trim().min(2).max(100).optional(),
    role: z.enum(['admin', 'staff']).optional(),
    active: z.boolean().optional(),
    password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(200).optional(),
  }).parse(req.body);
  if (id === req.user.id && (d.role === 'staff' || d.active === false))
    return res.status(400).json({ error: 'Không thể tự hạ quyền hoặc khóa chính mình' });
  const sets = []; const p = [];
  const add = (col, v) => { p.push(v); sets.push(`${col}=$${p.length}`); };
  if (d.fullName !== undefined) add('full_name', d.fullName);
  if (d.role !== undefined) add('role', d.role);
  if (d.active !== undefined) add('active', d.active);
  if (d.password !== undefined) { add('password_hash', await hashPassword(d.password)); sets.push('token_version=token_version+1'); }
  if (!sets.length) return res.status(400).json({ error: 'Không có dữ liệu để cập nhật' });
  p.push(id);
  const { rows } = await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id=$${p.length} RETURNING *`, p);
  if (!rows[0]) return res.status(404).json({ error: 'Không tìm thấy người dùng' });
  res.json(userDto(rows[0]));
}));

// ---------- upload ảnh từ máy tính (chỉ admin): gửi file nhị phân với Content-Type image/*
admin.post('/uploads', adminOnly,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }),
  wrap(async (req, res) => {
    const buf = req.body;
    const ext = Buffer.isBuffer(buf) ? detectImage(buf) : null;
    if (!ext) return res.status(400).json({ error: 'Chỉ nhận ảnh JPG, PNG hoặc WebP (tối đa 5MB)' });
    const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
    await writeFile(path.join(UPLOAD_DIR, name), buf, { flag: 'wx' });
    res.status(201).json({ url: `/api/uploads/${name}` });
  }));

// ---------- đơn đồ uống (admin + nhân viên)
admin.get('/orders', wrap(async (req, res) => {
  const q = z.object({
    status: z.enum(['new', 'preparing', 'delivered', 'cancelled']).optional(),
    q: z.string().trim().max(60).optional(), ...pageQ,
  }).parse(req.query);
  const like = q.q ? `%${q.q.replace(/[%_\\]/g, '\\$&')}%` : null;
  const phoneLike = q.q && /^[0-9+\s.-]{3,}$/.test(q.q) ? `%${normPhone(q.q)}%` : like;
  const SEARCH = `($1::text IS NULL OR o.code ILIKE $1 OR b.code ILIKE $1 OR unaccent(b.guest_name) ILIKE unaccent($1) OR b.phone ILIKE $2 OR unaccent(r.name) ILIKE unaccent($1))`;
  const [list, cnt] = await Promise.all([
    pool.query(`${ORDER_SELECT} WHERE ($3::text IS NULL OR o.status=$3) AND ${SEARCH}
      ORDER BY o.created_at DESC, o.id DESC LIMIT $4 OFFSET $5`,
      [like, phoneLike, q.status || null, q.pageSize, (q.page - 1) * q.pageSize]),
    pool.query(`SELECT o.status, count(*)::int n FROM drink_orders o JOIN bookings b ON b.id=o.booking_id JOIN rooms r ON r.id=b.room_id
                WHERE ${SEARCH} GROUP BY o.status`, [like, phoneLike]),
  ]);
  const counts = { new: 0, preparing: 0, delivered: 0, cancelled: 0 };
  for (const r of cnt.rows) counts[r.status] = r.n;
  counts.all = counts.new + counts.preparing + counts.delivered + counts.cancelled;
  res.json({ items: list.rows.map(orderDto), total: q.status ? counts[q.status] : counts.all, counts, page: q.page, pageSize: q.pageSize });
}));

const ORDER_FLOW = { new: ['preparing', 'cancelled'], preparing: ['delivered', 'cancelled'] };
admin.patch('/orders/:id/status', wrap(async (req, res) => {
  const { status } = z.object({ status: z.enum(['new', 'preparing', 'delivered', 'cancelled']) }).parse(req.body);
  const id = z.coerce.number().int().parse(req.params.id);
  const cur = (await pool.query('SELECT * FROM drink_orders WHERE id=$1', [id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'Không tìm thấy đơn' });
  const allowed = req.user.role === 'admin' ? status !== cur.status : (ORDER_FLOW[cur.status] || []).includes(status);
  if (!allowed) return res.status(403).json({ error: 'Bạn không có quyền đổi sang trạng thái này' });
  await pool.query(
    'UPDATE drink_orders SET status=$1, handled_by=$2, handled_at=now(), seen_at=COALESCE(seen_at, now()) WHERE id=$3',
    [status, req.user.id, id]);
  res.json(orderDto((await pool.query(`${ORDER_SELECT} WHERE o.id=$1`, [id])).rows[0]));
}));

// ---------- thực đơn (chỉ admin)
const imgUrl = z.string().trim().min(1).max(500).refine((u) => u.startsWith('/') || /^https?:\/\//.test(u), 'Đường dẫn ảnh không hợp lệ');
const menuSchema = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.string().trim().min(1).max(50),
  description: z.string().trim().max(500),
  price: z.number().int().min(0).max(10000000),
  imageUrl: imgUrl,
  available: z.boolean(),
  sortOrder: z.number().int().min(0).max(9999),
});
const MCOL = { name: 'name', category: 'category', description: 'description', price: 'price',
  imageUrl: 'image_url', available: 'available', sortOrder: 'sort_order' };

admin.get('/menu', adminOnly, wrap(async (_req, res) => {
  res.json((await pool.query('SELECT * FROM menu_items ORDER BY sort_order, id')).rows.map(menuDto));
}));
admin.post('/menu', adminOnly, wrap(async (req, res) => {
  const d = menuSchema.parse(req.body);
  try {
    const { rows } = await pool.query(
      `INSERT INTO menu_items (name,category,description,price,image_url,available,sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [d.name, d.category, d.description, d.price, d.imageUrl, d.available, d.sortOrder]);
    res.status(201).json(menuDto(rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Đã có món trùng tên' });
    throw e;
  }
}));
admin.patch('/menu/:id', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const d = menuSchema.partial().parse(req.body);
  const keys = Object.keys(d).filter((k) => MCOL[k]);
  if (!keys.length) return res.status(400).json({ error: 'Không có dữ liệu để cập nhật' });
  try {
    const { rows } = await pool.query(
      `UPDATE menu_items SET ${keys.map((k, i) => `${MCOL[k]}=$${i + 1}`).join(', ')} WHERE id=$${keys.length + 1} RETURNING *`,
      [...keys.map((k) => d[k]), id]);
    if (!rows[0]) return res.status(404).json({ error: 'Không tìm thấy món' });
    res.json(menuDto(rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Đã có món trùng tên' });
    throw e;
  }
}));

// danh sách phòng rút gọn cho form nhập đặt phòng (nhân viên cũng dùng được)
admin.get('/room-options', wrap(async (_req, res) => {
  const { rows } = await pool.query('SELECT id, name, max_guests, active, price_per_night FROM rooms ORDER BY active DESC, id');
  res.json(rows.map((r) => ({ id: r.id, name: r.name, maxGuests: r.max_guests, active: r.active, pricePerNight: r.price_per_night })));
}));
