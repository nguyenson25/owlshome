import pg from 'pg';
import assert from 'node:assert/strict';

export const API = process.env.API_URL || 'http://127.0.0.1:4100';
export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
export const ADMIN = { username: process.env.ADMIN_USERNAME || 'qaadmin', password: process.env.ADMIN_PASSWORD || 'QaAdminPass123' };

let ipN = 100;
// mỗi client có IP giả riêng (qua X-Forwarded-For; server tin proxy 1 lớp) để rate-limit không ảnh hưởng chéo
export const newIp = () => `10.${(++ipN >> 16) & 255}.${(ipN >> 8) & 255}.${ipN & 255}`;

export function client({ ip = newIp(), token = null } = {}) {
  const c = { ip, token };
  c.req = async (method, path, body, opts = {}) => {
    const headers = { 'x-forwarded-for': c.ip, ...(opts.headers || {}) };
    if (body !== undefined && !opts.raw) headers['content-type'] = 'application/json';
    const tk = opts.token === undefined ? c.token : opts.token;
    if (tk) headers.authorization = 'Bearer ' + tk;
    const res = await fetch(API + path, { method, headers, body: opts.raw ? body : body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, body: json, text, headers: res.headers };
  };
  for (const m of ['get', 'post', 'patch', 'put', 'delete']) c[m] = (p, b, o) => c.req(m.toUpperCase(), p, b, o);
  return c;
}

export async function loginAs(username, password) {
  const c = client();
  const r = await c.post('/api/admin/login', { username, password });
  assert.equal(r.status, 200, 'login ' + username + ': ' + r.text);
  c.token = r.body.token; c.user = r.body.user; c.password = password;
  return c;
}
export const admin = () => loginAs(ADMIN.username, ADMIN.password);

let uN = 0;
export async function makeStaff(adm, role = 'staff') {
  const username = `u${Date.now().toString(36)}${++uN}`;
  const password = 'Passw0rd-' + username;
  const r = await adm.post('/api/admin/users', { username, password, fullName: 'Nhân viên ' + username, role });
  assert.equal(r.status, 201, r.text);
  const c = await loginAs(username, password);
  c.id = r.body.id; c.username = username;
  return c;
}

export const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let phN = 0;
export const newPhone = () => '09' + String(Date.now() % 1e5).padStart(5, '0') + String(++phN).padStart(3, '0');

// Phòng riêng cho mỗi test (cách ly lịch đặt)
let rN = 0;
export async function makeRoom(adm, over = {}) {
  const r = await adm.post('/api/admin/rooms', {
    name: `QA Room ${Date.now().toString(36)}${++rN}`, type: 'Phòng đôi', location: 'Đà Lạt, Lâm Đồng',
    description: 'Phòng test', pricePerNight: 500000, maxGuests: 3, beds: 1, amenities: ['Wifi'],
    imageUrl: '/images/hero.png', active: true, ...over,
  });
  assert.equal(r.status, 201, r.text);
  return r.body;
}
export async function book(c, room, { in: ci, out: co, nights = 2, offset = 10, phone = newPhone(), guests = 2, name = 'Khách QA', ...rest } = {}) {
  ci ??= addDays(vnToday(), offset); co ??= addDays(ci, nights);
  const r = await c.post('/api/bookings', { roomId: room.id, checkIn: ci, checkOut: co, guests, guestName: name, phone, ...rest });
  return { ...r, phone, ci, co };
}
// đặt + lấy id nội bộ để thao tác admin
export async function bookingId(code) { return (await db.query('SELECT id FROM bookings WHERE code=$1', [code])).rows[0].id; }

// expirePending bị throttle 15s phía server => chờ tới khi điều kiện đúng (tối đa ~20s)
export async function eventually(fn, ms = 20000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 1000)); }
  return last;
}
