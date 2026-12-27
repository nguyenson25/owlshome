import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool, migrate } from './db.js';
import { admin } from './admin.js';
import { shop } from './shop.js';
import { chat } from './chat.js';
import { UPLOAD_DIR } from './uploads.js';
import { ensureAdmin } from './auth.js';
import { rateLimit } from './ratelimit.js';
import { normPhone } from './phone.js';
import { HOLD_HOURS, startExpiry, expirePending } from './expiry.js';
import { quote, addDay } from './pricing.js';

const app = express();
app.set('trust proxy', 1); // sau Traefik, để lấy đúng IP khách
app.disable('x-powered-by');
// Cùng origin sau Traefik nên không bật CORS. Thêm header bảo mật cho mọi phản hồi API.
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  next();
});
app.use(express.json({ limit: '50kb' }));
// Postgres không lưu được ký tự NUL (\u0000) trong text -> trước đây gây lỗi 500; chặn sớm bằng 400
const hasNul = (v) => typeof v === 'string' ? v.includes('\u0000')
  : Array.isArray(v) ? v.some(hasNul) : v && typeof v === 'object' ? Object.entries(v).some(([k, x]) => hasNul(k) || hasNul(x)) : false;
app.use((req, res, next) => {
  let url = req.originalUrl; try { url = decodeURIComponent(url); } catch { /* để express xử lý URL sai định dạng */ }
  if (url.includes('\u0000') || hasNul(req.body)) return res.status(400).json({ error: 'Dữ liệu chứa ký tự không hợp lệ' });
  next();
});

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
// ngày phải đúng định dạng và có thật (không nhận 2030-02-30)
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, 'Ngày không hợp lệ');
const nights = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const today = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10); // theo giờ Việt Nam
const MAX_NIGHTS = 30;
const bookLimit = rateLimit({ max: 10, windowMs: 60 * 60 * 1000, message: 'Bạn đặt phòng quá nhiều lần, vui lòng thử lại sau hoặc liên hệ nhân viên.' });
const lookupLimit = rateLimit({ max: 30, windowMs: 10 * 60 * 1000 });

const roomDto = (r) => ({
  id: r.id, slug: r.slug, name: r.name, type: r.type, location: r.location,
  description: r.description, pricePerNight: r.price_per_night, maxGuests: r.max_guests,
  beds: r.beds, areaM2: r.area_m2, amenities: r.amenities, imageUrl: r.image_url,
});
const bookingDto = (b) => ({
  code: b.code, status: b.status, checkIn: b.check_in, checkOut: b.check_out,
  guests: b.guests, guestName: b.guest_name, totalPrice: b.total_price,
  nights: nights(b.check_in, b.check_out), createdAt: b.created_at,
  cancelReason: b.cancel_reason || undefined,
  // đơn chờ xác nhận được giữ tới thời điểm này (nếu bật tự hủy)
  holdUntil: b.status === 'pending' && !b.paid_at && HOLD_HOURS
    ? new Date(Math.max(+new Date(b.created_at), +new Date(b.handled_at || b.created_at)) + HOLD_HOURS * 3600e3).toISOString() : undefined,
  paid: !!b.paid_at,
  refund: b.refund_status ? { status: b.refund_status, amount: b.refund_amount, note: b.refund_note || undefined } : undefined,
  canOrderDrinks: b.status === 'confirmed' && b.check_in <= today() && b.check_out >= today(),
  room: b.room_name ? { name: b.room_name, slug: b.room_slug, imageUrl: b.room_image, location: b.room_location } : undefined,
});
// pg trả DATE thành Date theo múi giờ server; ép về chuỗi YYYY-MM-DD
import pg from 'pg';
pg.types.setTypeParser(1082, (v) => v);

app.get('/api/health', wrap(async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, db: true }); }
  catch (e) { console.error('health: DB lỗi:', e.message); res.status(503).json({ ok: false, db: false }); }
}));

app.get('/api/rooms', wrap(async (req, res) => {
  await expirePending().catch(() => {});
  const q = z.object({
    checkIn: dateStr.optional(), checkOut: dateStr.optional(),
    guests: z.coerce.number().int().min(1).optional(),
    type: z.string().optional(), maxPrice: z.coerce.number().int().optional(),
    amenities: z.string().optional(),
    location: z.string().trim().max(100).optional(),
    sort: z.enum(['price_asc', 'price_desc', 'capacity']).optional(),
  }).parse(req.query);

  const where = ['r.active']; const p = [];
  if (q.guests) { p.push(q.guests); where.push(`r.max_guests >= $${p.length}`); }
  if (q.location) { p.push(`%${q.location.replace(/[%_\\]/g, '\\$&')}%`); where.push(`unaccent(r.location) ILIKE unaccent($${p.length})`); }
  if (q.type) { p.push(q.type); where.push(`r.type = $${p.length}`); }
  if (q.maxPrice) { p.push(q.maxPrice); where.push(`r.price_per_night <= $${p.length}`); }
  if (q.amenities) { p.push(q.amenities.split(',').filter(Boolean)); where.push(`r.amenities @> $${p.length}::text[]`); }
  if (q.checkIn && q.checkOut) {
    p.push(q.checkIn, q.checkOut);
    where.push(`NOT EXISTS (SELECT 1 FROM bookings b WHERE b.room_id=r.id AND b.status<>'cancelled'
      AND daterange(b.check_in,b.check_out) && daterange($${p.length - 1}::date,$${p.length}::date))
      AND NOT EXISTS (SELECT 1 FROM room_days d WHERE d.room_id=r.id AND d.blocked AND d.day >= $${p.length - 1}::date AND d.day < $${p.length}::date)`);
  }
  const order = { price_asc: 'r.price_per_night ASC', price_desc: 'r.price_per_night DESC', capacity: 'r.max_guests DESC' }[q.sort] || 'r.id ASC';
  const { rows } = await pool.query(`SELECT r.* FROM rooms r WHERE ${where.join(' AND ')} ORDER BY ${order}`, p);
  res.json(rows.map(roomDto));
}));

app.get('/api/rooms/meta', wrap(async (_req, res) => {
  const { rows } = await pool.query(`SELECT DISTINCT type FROM rooms WHERE active ORDER BY type`);
  const am = await pool.query(`SELECT DISTINCT unnest(amenities) a FROM rooms WHERE active ORDER BY a`);
  // địa điểm gợi ý = tỉnh/thành (phần cuối của địa chỉ)
  const lo = await pool.query(`SELECT DISTINCT trim((string_to_array(location, ','))[array_length(string_to_array(location, ','), 1)]) l
                               FROM rooms WHERE active ORDER BY l`);
  res.json({ types: rows.map((r) => r.type), amenities: am.rows.map((r) => r.a), locations: lo.rows.map((r) => r.l) });
}));

app.get('/api/rooms/:slug', wrap(async (req, res) => {
  await expirePending().catch(() => {});
  const { rows } = await pool.query('SELECT * FROM rooms WHERE slug=$1 AND active', [req.params.slug]);
  if (!rows[0]) return res.status(404).json({ error: 'Chưa tìm thấy căn này' });
  const busy = await pool.query(
    `SELECT check_in, check_out FROM bookings WHERE room_id=$1 AND status<>'cancelled' AND check_out >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date ORDER BY check_in`,
    [rows[0].id]);
  // ngày chủ nhà khóa hiển thị như đã kín; giá riêng từng ngày trả về để tính tổng tiền
  const days = await pool.query(
    `SELECT day, price, blocked FROM room_days WHERE room_id=$1 AND day >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND (blocked OR price IS NOT NULL)`, [rows[0].id]);
  const booked = busy.rows.map((b) => ({ checkIn: b.check_in, checkOut: b.check_out }));
  for (const d of days.rows) if (d.blocked) booked.push({ checkIn: d.day, checkOut: addDay(d.day, 1) });
  const prices = {}; for (const d of days.rows) if (d.price) prices[d.day] = d.price;
  const gal = await pool.query('SELECT url FROM room_images WHERE room_id=$1 ORDER BY sort_order, id', [rows[0].id]);
  res.json({ ...roomDto(rows[0]), images: [rows[0].image_url, ...gal.rows.map((g) => g.url)], booked, prices });
}));

const bookingSchema = z.object({
  roomId: z.number().int(), checkIn: dateStr, checkOut: dateStr,
  guests: z.number().int().min(1),
  guestName: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^[0-9+\s.-]{8,16}$/, 'Số điện thoại không hợp lệ'),
  email: z.string().trim().email().optional().or(z.literal('')),
  note: z.string().max(500).optional(),
});

app.post('/api/bookings', bookLimit, wrap(async (req, res) => {
  const d = bookingSchema.parse(req.body);
  await expirePending().catch(() => {});
  const n = nights(d.checkIn, d.checkOut);
  if (n < 1) return res.status(400).json({ error: 'Ngày trả phòng phải sau ngày nhận phòng' });
  if (n > MAX_NIGHTS) return res.status(400).json({ error: `Mỗi lần đặt tối đa ${MAX_NIGHTS} đêm. Vui lòng liên hệ nhân viên cho kỳ lưu trú dài hơn.` });
  if (d.checkIn < today()) return res.status(400).json({ error: 'Ngày nhận phòng không hợp lệ' });
  if (d.checkIn > new Date(Date.now() + (7 * 3600 + 365 * 86400) * 1000).toISOString().slice(0, 10))
    return res.status(400).json({ error: 'Chỉ nhận đặt phòng trong vòng 12 tháng tới' });
  // chống giữ chỗ hàng loạt: mỗi số điện thoại tối đa 3 đơn đang chờ xác nhận
  const pending = await pool.query(
    `SELECT count(*)::int n FROM bookings WHERE phone=$1 AND status='pending' AND check_out >= $2`,
    [normPhone(d.phone), today()]);
  if (pending.rows[0].n >= 3)
    return res.status(429).json({ error: 'Số điện thoại này đang có nhiều đặt phòng chờ xác nhận. Vui lòng liên hệ nhân viên.' });
  const room = (await pool.query('SELECT * FROM rooms WHERE id=$1 AND active', [d.roomId])).rows[0];
  if (!room) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  if (d.guests > room.max_guests) return res.status(400).json({ error: `Phòng tối đa ${room.max_guests} khách` });
  const qt = await quote(pool, room, d.checkIn, d.checkOut);
  if (qt.blocked.length) return res.status(409).json({ error: 'Phòng không nhận đặt trong khoảng ngày này' });
  const code = 'OWL' + crypto.randomBytes(4).toString('hex').toUpperCase();
  try {
    const { rows } = await pool.query(
      `INSERT INTO bookings (code,room_id,check_in,check_out,guests,guest_name,phone,email,note,total_price)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [code, room.id, d.checkIn, d.checkOut, d.guests, d.guestName, normPhone(d.phone),
       d.email || null, d.note || null, qt.total]);
    res.status(201).json({ ...bookingDto({ ...rows[0], room_name: room.name, room_slug: room.slug, room_image: room.image_url, room_location: room.location }) });
  } catch (e) {
    if (e.code === '23P01') return res.status(409).json({ error: 'Phòng đã có người đặt trong khoảng ngày này' });
    throw e;
  }
}));

const lookupSchema = z.object({ code: z.string().trim().toUpperCase(), phone: z.string().trim() }).passthrough();
const findBooking = async (code, phone) => {
  await expirePending().catch(() => {}); // áp dụng hạn giữ chỗ ngay khi khách tra cứu
  return findBookingRow(code, phone);
};
const findBookingRow = async (code, phone) => (await pool.query(
  `SELECT b.*, r.name room_name, r.slug room_slug, r.image_url room_image, r.location room_location,
          rf.status refund_status, rf.amount refund_amount, rf.decision_note refund_note
   FROM bookings b JOIN rooms r ON r.id=b.room_id
   LEFT JOIN LATERAL (SELECT * FROM refunds f WHERE f.booking_id=b.id ORDER BY f.id DESC LIMIT 1) rf ON true
   WHERE b.code=$1 AND b.phone=$2`,
  [code, normPhone(phone)])).rows[0];

app.post('/api/bookings/lookup', lookupLimit, wrap(async (req, res) => {
  const { code, phone } = lookupSchema.parse(req.body);
  const b = await findBooking(code, phone);
  if (!b) return res.status(404).json({ error: 'Không tìm thấy đặt phòng. Kiểm tra lại mã và số điện thoại.' });
  res.json(bookingDto(b));
}));

app.post('/api/bookings/cancel', lookupLimit, wrap(async (req, res) => {
  const { code, phone } = lookupSchema.parse(req.body);
  const b = await findBooking(code, phone);
  if (!b) return res.status(404).json({ error: 'Không tìm thấy đặt phòng.' });
  if (b.status === 'cancelled') return res.status(400).json({ error: 'Đặt phòng đã được hủy trước đó.' });
  if (b.paid_at) {
    // đơn đã thanh toán: gửi yêu cầu hủy & hoàn tiền, chờ admin xác nhận
    const reason = z.object({ reason: z.string().trim().min(3, 'Vui lòng nhập lý do').max(300) }).parse({ reason: req.body.reason }).reason;
    try {
      await pool.query(`INSERT INTO refunds (booking_id, amount, reason, by_guest) VALUES ($1,$2,$3,TRUE)`, [b.id, b.total_price, reason]);
    } catch (e) {
      if (e.code === '23505') return res.status(400).json({ error: 'Bạn đã gửi yêu cầu hoàn tiền, vui lòng chờ nhân viên xác nhận.' });
      throw e;
    }
    return res.status(202).json({ ...bookingDto({ ...b, refund_status: 'requested', refund_amount: b.total_price }), requested: true });
  }
  if (new Date(`${b.check_in}T14:00:00+07:00`) - Date.now() <= 24 * 3600 * 1000)
    return res.status(400).json({ error: 'Chỉ hủy được khi còn hơn 24 giờ trước giờ nhận phòng 14:00. Vui lòng liên hệ nhân viên.' });
  // seen_at=NULL: đẩy thông báo cho nhân viên biết khách vừa hủy
  await pool.query(`UPDATE bookings SET status='cancelled', cancel_reason='guest', cancelled_at=now(), seen_at=NULL WHERE id=$1`, [b.id]);
  await pool.query(`UPDATE drink_orders SET status='cancelled', handled_at=now() WHERE booking_id=$1 AND status='new'`, [b.id]);
  res.json({ ...bookingDto({ ...b, status: 'cancelled', cancel_reason: 'guest' }) });
}));

app.use('/api/uploads', express.static(UPLOAD_DIR, {
  maxAge: '30d', immutable: true, index: false, dotfiles: 'deny',
  setHeaders: (res) => res.set('X-Content-Type-Options', 'nosniff'),
}));
app.use('/api/chat', chat);
app.use('/api', shop);
app.use('/api/admin', admin);

app.use((err, req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: req.is('json') ? 'Dữ liệu gửi lên quá lớn' : 'Ảnh quá lớn (tối đa 5MB)' });
  if (err instanceof z.ZodError)
    return res.status(400).json({ error: err.issues[0]?.message || 'Dữ liệu không hợp lệ' });
  console.error(err);
  res.status(500).json({ error: 'Lỗi máy chủ' });
});

await migrate();
await ensureAdmin();
startExpiry();
app.listen(process.env.PORT || 4000, () => console.log('API ready'));
