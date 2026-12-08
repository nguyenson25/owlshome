// API công khai: thực đơn đồ uống + đặt đồ uống theo phòng đã đặt
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from './db.js';
import { rateLimit } from './ratelimit.js';
import { normPhone } from './phone.js';
import { expirePending } from './expiry.js';

export const shop = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

const orderLimit = rateLimit({ max: 20, windowMs: 10 * 60 * 1000 });

shop.get('/menu', wrap(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id,name,category,description,price,image_url FROM menu_items WHERE available ORDER BY sort_order, id`);
  res.json(rows.map((r) => ({ id: r.id, name: r.name, category: r.category, description: r.description, price: r.price, imageUrl: r.image_url })));
}));

const orderSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(30),
  phone: z.string().trim().min(1).max(20),
  note: z.string().trim().max(300).optional(),
  items: z.array(z.object({ id: z.number().int(), qty: z.number().int().min(1).max(20) })).min(1).max(30),
});

shop.post('/orders', orderLimit, wrap(async (req, res) => {
  const d = orderSchema.parse(req.body);
  await expirePending().catch(() => {});
  const b = (await pool.query(
    `SELECT b.*, r.name room_name, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date today
     FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE b.code=$1 AND b.phone=$2`,
    [d.code, normPhone(d.phone)])).rows[0];
  if (!b) return res.status(404).json({ error: 'Không tìm thấy đặt phòng. Kiểm tra lại mã đặt phòng và số điện thoại.' });
  if (b.status === 'cancelled') return res.status(400).json({ error: 'Đặt phòng đã hủy, không thể đặt đồ uống.' });
  if (b.check_out < b.today) return res.status(400).json({ error: 'Kỳ lưu trú đã kết thúc.' });
  if (b.status !== 'confirmed') return res.status(400).json({ error: 'Đặt phòng chưa được nhân viên xác nhận. Bạn có thể đặt đồ uống sau khi đơn được xác nhận.' });
  if (b.check_in > b.today) return res.status(400).json({ error: `Bạn có thể đặt đồ uống từ ngày nhận phòng (${b.check_in.split('-').reverse().join('/')}).` });

  const qty = new Map();
  for (const i of d.items) qty.set(i.id, Math.min(20, (qty.get(i.id) || 0) + i.qty));
  const { rows: menu } = await pool.query(
    'SELECT id,name,price FROM menu_items WHERE id = ANY($1) AND available', [[...qty.keys()]]);
  if (menu.length !== qty.size) return res.status(400).json({ error: 'Có món không còn phục vụ. Vui lòng tải lại thực đơn.' });
  const total = menu.reduce((s, m) => s + m.price * qty.get(m.id), 0);

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const code = 'DRK' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const o = (await c.query(
      `INSERT INTO drink_orders (code,booking_id,note,total_price) VALUES ($1,$2,$3,$4) RETURNING *`,
      [code, b.id, d.note || null, total])).rows[0];
    for (const m of menu)
      await c.query('INSERT INTO drink_order_items (order_id,item_id,name,price,qty) VALUES ($1,$2,$3,$4,$5)',
        [o.id, m.id, m.name, m.price, qty.get(m.id)]);
    await c.query('COMMIT');
    res.status(201).json({
      code: o.code, status: o.status, totalPrice: total, roomName: b.room_name,
      items: menu.map((m) => ({ name: m.name, qty: qty.get(m.id), price: m.price })),
    });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));
