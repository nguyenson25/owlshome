import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeRoom, book, addDays, vnToday } from '../helpers.js';

const c = client();

test('health: API + DB sống, có header bảo mật', async () => {
  const r = await c.get('/api/health');
  assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true, db: true });
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-powered-by'), null);
  assert.equal(r.headers.get('access-control-allow-origin'), null, 'không bật CORS');
});

test('rooms: danh sách seed đầy đủ trường, không lộ trường nội bộ', async () => {
  const r = await c.get('/api/rooms');
  assert.equal(r.status, 200); assert.ok(r.body.length >= 9);
  const x = r.body[0];
  for (const k of ['id', 'slug', 'name', 'type', 'location', 'description', 'pricePerNight', 'maxGuests', 'beds', 'amenities', 'imageUrl']) assert.ok(k in x, k);
  assert.ok(!('active' in x));
  assert.ok(r.body.every((q) => q.pricePerNight > 0 && q.maxGuests > 0));
});
test('rooms: lọc theo số khách, loại, giá, tiện nghi, địa điểm', async () => {
  const g = await c.get('/api/rooms?guests=6'); assert.ok(g.body.length >= 1 && g.body.every((r) => r.maxGuests >= 6));
  const t = await c.get('/api/rooms?type=' + encodeURIComponent('Studio')); assert.ok(t.body.length >= 1 && t.body.every((r) => r.type === 'Studio'));
  const p = await c.get('/api/rooms?maxPrice=800000'); assert.ok(p.body.every((r) => r.pricePerNight <= 800000));
  const a = await c.get('/api/rooms?amenities=' + encodeURIComponent('Hồ bơi,BBQ')); assert.ok(a.body.length >= 1 && a.body.every((r) => r.amenities.includes('Hồ bơi') && r.amenities.includes('BBQ')));
  const l = await c.get('/api/rooms?location=' + encodeURIComponent('da lat')); assert.ok(l.body.length >= 2, 'tìm không dấu');
  const l2 = await c.get('/api/rooms?location=' + encodeURIComponent('ĐÀ LẠT')); assert.equal(l2.body.length, l.body.length, 'không phân biệt hoa thường');
  const none = await c.get('/api/rooms?location=zzzz'); assert.deepEqual(none.body, []);
});
test('rooms: sắp xếp giá tăng/giảm/sức chứa', async () => {
  const up = (await c.get('/api/rooms?sort=price_asc')).body.map((r) => r.pricePerNight);
  assert.deepEqual(up, [...up].sort((a, b) => a - b));
  const dn = (await c.get('/api/rooms?sort=price_desc')).body.map((r) => r.pricePerNight);
  assert.deepEqual(dn, [...dn].sort((a, b) => b - a));
  const cap = (await c.get('/api/rooms?sort=capacity')).body.map((r) => r.maxGuests);
  assert.deepEqual(cap, [...cap].sort((a, b) => b - a));
});
test('rooms: tham số sai trả 400, không 500', async () => {
  for (const q of ['checkIn=2026-02-30&checkOut=2026-03-02', 'checkIn=abc&checkOut=def', 'guests=abc', 'guests=0', 'sort=hack', 'maxPrice=x'])
    assert.equal((await c.get('/api/rooms?' + q)).status, 400, q);
});
test('rooms: chuỗi SQL injection/ký tự đặc biệt trong bộ lọc an toàn', async () => {
  for (const v of ["'; DROP TABLE rooms;--", '%', '_', '\\', "' OR '1'='1"]) {
    const r = await c.get('/api/rooms?location=' + encodeURIComponent(v) + '&type=' + encodeURIComponent(v));
    assert.equal(r.status, 200, v);
  }
  assert.ok((await c.get('/api/rooms')).body.length >= 9, 'bảng rooms còn nguyên');
  assert.deepEqual((await c.get('/api/rooms?location=%25')).body, [], '% được escape, không khớp tất cả');
});
test('rooms/meta: loại, tiện nghi, địa điểm', async () => {
  const r = await c.get('/api/rooms/meta');
  assert.equal(r.status, 200);
  assert.ok(r.body.types.includes('Studio') && r.body.amenities.includes('Wifi') && r.body.locations.includes('Lâm Đồng'));
  assert.ok(r.body.locations.length >= 3);
});
test('rooms/:slug: chi tiết + 404', async () => {
  const r = await c.get('/api/rooms/phong-nui-som');
  assert.equal(r.status, 200); assert.equal(r.body.name, 'Phòng Núi Sớm'); assert.ok(Array.isArray(r.body.booked));
  assert.equal((await c.get('/api/rooms/khong-ton-tai')).status, 404);
  assert.equal((await c.get('/api/rooms/' + encodeURIComponent("x' OR 1=1"))).status, 404);
});
test('rooms: phòng đã tắt bị ẩn khỏi danh sách, chi tiết, đặt phòng', async () => {
  const adm = await admin(); const room = await makeRoom(adm);
  assert.equal((await c.get('/api/rooms/' + room.slug)).status, 200);
  assert.equal((await adm.patch('/api/admin/rooms/' + room.id, { active: false })).status, 200);
  assert.equal((await c.get('/api/rooms/' + room.slug)).status, 404);
  assert.ok(!(await c.get('/api/rooms')).body.some((r) => r.id === room.id));
  assert.equal((await book(client(), room)).status, 404);
});
test('rooms: lọc theo ngày loại phòng đã kín, nhận lại khi đơn hủy', async () => {
  const adm = await admin(); const room = await makeRoom(adm);
  const b = await book(client(), room, { offset: 20, nights: 3 });
  assert.equal(b.status, 201);
  const q = (a, z) => c.get(`/api/rooms?checkIn=${a}&checkOut=${z}`).then((r) => r.body.some((x) => x.id === room.id));
  assert.equal(await q(b.ci, b.co), false, 'trùng hoàn toàn');
  assert.equal(await q(addDays(b.ci, 1), addDays(b.ci, 2)), false, 'nằm trong');
  assert.equal(await q(addDays(b.ci, -1), addDays(b.ci, 1)), false, 'chồng đầu');
  assert.equal(await q(b.co, addDays(b.co, 2)), true, 'nhận phòng đúng ngày trả của đơn trước');
  assert.equal(await q(addDays(b.ci, -2), b.ci), true, 'trả phòng đúng ngày nhận của đơn sau');
  const d = await c.get('/api/rooms/' + room.slug);
  assert.deepEqual(d.body.booked, [{ checkIn: b.ci, checkOut: b.co }]);
  const cancel = await client().post('/api/bookings/cancel', { code: b.body.code, phone: b.phone });
  assert.equal(cancel.status, 200);
  assert.equal(await q(b.ci, b.co), true, 'đơn hủy nhả phòng');
});
test('API: route không tồn tại / JSON hỏng / body quá lớn', async () => {
  assert.equal((await c.get('/api/khong-co')).status, 404);
  const bad = await c.post('/api/bookings', '{"a":', { raw: true, headers: { 'content-type': 'application/json' } });
  assert.equal(bad.status, 400);
  const big = await c.post('/api/bookings', { note: 'x'.repeat(60000) });
  assert.equal(big.status, 413);
});
