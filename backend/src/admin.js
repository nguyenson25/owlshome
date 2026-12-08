import express, { Router } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { UPLOAD_DIR, detectImage } from './uploads.js';
import { z } from 'zod';
import { pool } from './db.js';
import { expirePending } from './expiry.js';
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
  createdAt: b.created_at, roomName: b.room_name, roomSlug: b.room_slug,
  handledBy: b.handled_name || null, handledAt: b.handled_at, seen: !!b.seen_at,
  paid: !!b.paid_at, paidAt: b.paid_at, paidBy: b.paid_name || null,
  cancelReason: b.cancel_reason || null, cancelledAt: b.cancelled_at,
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

const BOOKING_SELECT = `SELECT b.*, r.name room_name, r.slug room_slug, u.full_name handled_name, p.full_name paid_name
  FROM bookings b JOIN rooms r ON r.id=b.room_id
  LEFT JOIN users u ON u.id=b.handled_by LEFT JOIN users p ON p.id=b.paid_by`;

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
admin.get('/notifications', wrap(async (_req, res) => {
  const [cb, co] = await Promise.all([
    pool.query('SELECT count(*)::int n FROM bookings WHERE seen_at IS NULL'),
    pool.query('SELECT count(*)::int n FROM drink_orders WHERE seen_at IS NULL'),
  ]);
  const [bk, od] = await Promise.all([
    pool.query(`${BOOKING_SELECT} ORDER BY GREATEST(b.created_at, COALESCE(b.cancelled_at, b.created_at)) DESC LIMIT 10`),
    pool.query(`${ORDER_SELECT} ORDER BY o.created_at DESC LIMIT 10`),
  ]);
  const at = (x) => new Date(x.kind === 'booking' && x.cancelReason === 'guest' && x.cancelledAt ? x.cancelledAt : x.createdAt);
  const items = [...bk.rows.map((r) => ({ kind: 'booking', ...bookingDto(r) })), ...od.rows.map((r) => ({ kind: 'order', ...orderDto(r) }))]
    .map((x) => ({ ...x, activityAt: at(x) })).sort((x, y) => y.activityAt - x.activityAt).slice(0, 10);
  res.json({ unread: cb.rows[0].n + co.rows[0].n, unreadBookings: cb.rows[0].n, unreadOrders: co.rows[0].n, items });
}));
admin.post('/notifications/read', wrap(async (_req, res) => {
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
  const SEARCH = `($1::text IS NULL OR b.code ILIKE $1 OR unaccent(b.guest_name) ILIKE unaccent($1) OR b.phone ILIKE $1)`;
  const [list, cnt] = await Promise.all([
    pool.query(`${BOOKING_SELECT} WHERE ($2::text IS NULL OR b.status=$2) AND ${SEARCH}
      ORDER BY b.created_at DESC, b.id DESC LIMIT $3 OFFSET $4`,
      [like, q.status || null, q.pageSize, (q.page - 1) * q.pageSize]),
    pool.query(`SELECT b.status, count(*)::int n FROM bookings b WHERE ${SEARCH} GROUP BY b.status`, [like]),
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
  try {
    await pool.query(
      `UPDATE bookings SET status=$1::text, handled_by=$2, handled_at=now(), seen_at=COALESCE(seen_at, now()),
         cancel_reason = CASE WHEN $1::text='cancelled' THEN 'staff' END, cancelled_at = CASE WHEN $1::text='cancelled' THEN now() END WHERE id=$3`,
      [status, req.user.id, id]);
  } catch (e) {
    if (e.code === '23P01') return res.status(409).json({ error: 'Khoảng ngày này đã có đơn khác, không thể khôi phục' });
    throw e;
  }
  res.json(bookingDto((await pool.query(`${BOOKING_SELECT} WHERE b.id=$1`, [id])).rows[0]));
}));

admin.patch('/bookings/:id/payment', wrap(async (req, res) => {
  const { paid } = z.object({ paid: z.boolean() }).parse(req.body);
  const id = z.coerce.number().int().parse(req.params.id);
  const cur = (await pool.query('SELECT * FROM bookings WHERE id=$1', [id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'Không tìm thấy đặt phòng' });
  if (cur.status === 'cancelled') return res.status(400).json({ error: 'Đơn đã hủy, không thể cập nhật thanh toán' });
  if (!paid && req.user.role !== 'admin') return res.status(403).json({ error: 'Chỉ admin được bỏ đánh dấu thanh toán' });
  await pool.query('UPDATE bookings SET paid_at=$1, paid_by=$2 WHERE id=$3',
    [paid ? new Date() : null, paid ? req.user.id : null, id]);
  res.json(bookingDto((await pool.query(`${BOOKING_SELECT} WHERE b.id=$1`, [id])).rows[0]));
}));

// ---------- phòng (chỉ admin)
const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'phong';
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
  imageUrl: z.string().trim().min(1).max(500).refine((u) => u.startsWith('/') || /^https?:\/\//.test(u), 'Đường dẫn ảnh không hợp lệ'),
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
  res.json(rows.map((r) => ({ ...roomDto(r), stays: by.get(r.id) || [] })));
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
  const { rows } = await pool.query(
    `INSERT INTO rooms (slug,name,type,location,description,price_per_night,max_guests,beds,area_m2,amenities,image_url,active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [slug, d.name, d.type, d.location, d.description, d.pricePerNight, d.maxGuests, d.beds,
     d.areaM2 ?? null, d.amenities, d.imageUrl, d.active]);
  res.status(201).json(roomDto(rows[0]));
}));

admin.patch('/rooms/:id', adminOnly, wrap(async (req, res) => {
  const id = z.coerce.number().int().parse(req.params.id);
  const d = roomSchema.partial().parse(req.body);
  const keys = Object.keys(d).filter((k) => COL[k]);
  if (!keys.length) return res.status(400).json({ error: 'Không có dữ liệu để cập nhật' });
  const set = keys.map((k, i) => `${COL[k]}=$${i + 1}`).join(', ');
  const { rows } = await pool.query(
    `UPDATE rooms SET ${set} WHERE id=$${keys.length + 1} RETURNING *`, [...keys.map((k) => d[k]), id]);
  if (!rows[0]) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  res.json(roomDto(rows[0]));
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
  const SEARCH = `($1::text IS NULL OR o.code ILIKE $1 OR b.code ILIKE $1 OR unaccent(b.guest_name) ILIKE unaccent($1) OR b.phone ILIKE $1 OR unaccent(r.name) ILIKE unaccent($1))`;
  const [list, cnt] = await Promise.all([
    pool.query(`${ORDER_SELECT} WHERE ($2::text IS NULL OR o.status=$2) AND ${SEARCH}
      ORDER BY o.created_at DESC, o.id DESC LIMIT $3 OFFSET $4`,
      [like, q.status || null, q.pageSize, (q.page - 1) * q.pageSize]),
    pool.query(`SELECT o.status, count(*)::int n FROM drink_orders o JOIN bookings b ON b.id=o.booking_id JOIN rooms r ON r.id=b.room_id
                WHERE ${SEARCH} GROUP BY o.status`, [like]),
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
