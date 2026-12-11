import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeRoom, book, bookingId, addDays, vnToday } from '../helpers.js';

let adm;
test.before(async () => { adm = await admin(); });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const up = (buf, type = 'image/png', who = adm) => who.post('/api/admin/uploads', buf, { raw: true, headers: { 'content-type': type } });

test('phòng: tạo → slug sinh từ tên (bỏ dấu), trùng tên thêm hậu tố', async () => {
  const name = 'Căn Đẹp Ưu Tiên ' + Date.now().toString(36);
  const a = await makeRoom(adm, { name }); const b = await makeRoom(adm, { name });
  assert.match(a.slug, /^can-dep-uu-tien-/); assert.equal(b.slug, a.slug + '-2');
});
test('phòng: kiểm tra dữ liệu (giá, sức chứa, giường, ảnh, tiện nghi)', async () => {
  const ok = { name: 'Phòng Hợp Lệ', type: 'Studio', location: 'Hà Nội', description: 'mô tả', pricePerNight: 100000, maxGuests: 2, beds: 1, amenities: [], imageUrl: '/images/hero.png', active: true };
  for (const bad of [{ pricePerNight: 0 }, { pricePerNight: -5 }, { pricePerNight: 1.5 }, { maxGuests: 0 }, { maxGuests: 51 }, { beds: 0 }, { name: 'a' }, { imageUrl: 'javascript:alert(1)' },
    { imageUrl: 'ftp://x/y.png' }, { amenities: ['x'.repeat(41)] }, { amenities: Array(31).fill('a') }, { areaM2: -1 }, { active: 'yes' }])
    assert.equal((await adm.post('/api/admin/rooms', { ...ok, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await adm.post('/api/admin/rooms', { ...ok, areaM2: null })).status, 201);
});
test('phòng: sửa từng phần, id lạ 404, body rỗng 400, danh sách admin có cả phòng tắt', async () => {
  const r = await makeRoom(adm);
  const u = await adm.patch('/api/admin/rooms/' + r.id, { pricePerNight: 650000, amenities: ['Wifi', 'Bếp'] }); assert.equal(u.body.pricePerNight, 650000); assert.deepEqual(u.body.amenities, ['Wifi', 'Bếp']);
  assert.equal((await adm.patch('/api/admin/rooms/' + r.id, {})).status, 400);
  assert.equal((await adm.patch('/api/admin/rooms/99999999', { name: 'Không có' })).status, 404);
  assert.equal((await adm.patch('/api/admin/rooms/' + r.id, { pricePerNight: -1 })).status, 400);
  await adm.patch('/api/admin/rooms/' + r.id, { active: false });
  assert.ok((await adm.get('/api/admin/rooms')).body.some((x) => x.id === r.id && x.active === false));
});
test('đổi giá phòng không làm đổi tổng tiền của đơn đã đặt', async () => {
  const r = await makeRoom(adm, { pricePerNight: 300000 }); const b = await book(client(), r, { offset: 20, nights: 2 });
  await adm.patch('/api/admin/rooms/' + r.id, { pricePerNight: 900000 });
  const l = await client().post('/api/bookings/lookup', { code: b.body.code, phone: b.phone }); assert.equal(l.body.totalPrice, 600000);
});
test('trạng thái phòng + danh sách đơn từng phòng (stays) cho trang quản lý phòng', async () => {
  const r = await makeRoom(adm);
  const a = await book(client(), r, { offset: 0, nights: 2 }); const b = await book(client(), r, { offset: 10, nights: 2, name: 'Khách Sau' });
  const c = await book(client(), r, { offset: 20, nights: 1 }); await client().post('/api/bookings/cancel', { code: c.body.code, phone: c.phone });
  const room = (await adm.get('/api/admin/rooms')).body.find((x) => x.id === r.id);
  assert.equal(room.stays.length, 2, 'không tính đơn hủy'); assert.deepEqual(room.stays.map((s) => s.code), [a.body.code, b.body.code]);
  assert.equal(room.stays[0].inStay, true); assert.equal(room.stays[1].inStay, false);
  assert.equal(room.occupancy.state, 'booked'); assert.equal(room.occupancy.code, a.body.code);
  await adm.patch(`/api/admin/bookings/${await bookingId(a.body.code)}/payment`, { paid: true });
  assert.equal((await adm.get('/api/admin/rooms')).body.find((x) => x.id === r.id).occupancy.state, 'paid');
  const empty = await makeRoom(adm); assert.equal((await adm.get('/api/admin/rooms')).body.find((x) => x.id === empty.id).occupancy.state, 'free');
});
test('lịch phòng: trả đơn giao với khoảng [from,to), bỏ đơn hủy, kiểm tra tham số', async () => {
  const r = await makeRoom(adm); const t = vnToday();
  const a = await book(client(), r, { in: addDays(t, 5), nights: 3 }); const b = await book(client(), r, { in: addDays(t, 40), nights: 2 });
  const get = (f, to) => adm.get(`/api/admin/rooms/${r.id}/bookings?from=${f}&to=${to}`);
  assert.deepEqual((await get(addDays(t, 0), addDays(t, 30))).body.map((x) => x.code), [a.body.code]);
  assert.equal((await get(addDays(t, 0), addDays(t, 60))).body.length, 2);
  assert.equal((await get(addDays(t, 8), addDays(t, 40))).body.length, 0, 'đơn a kết thúc đúng ngày 8, b bắt đầu ngày 40 (nửa mở)');
  assert.equal((await get(addDays(t, 7), addDays(t, 9))).body.length, 1, 'đơn a còn đêm 7');
  await client().post('/api/bookings/cancel', { code: b.body.code, phone: b.phone });
  assert.equal((await get(addDays(t, 0), addDays(t, 60))).body.length, 1);
  assert.equal((await adm.get(`/api/admin/rooms/${r.id}/bookings?from=x&to=y`)).status, 400);
  assert.equal((await adm.get(`/api/admin/rooms/${r.id}/bookings`)).status, 400);
});
test('upload ảnh: PNG hợp lệ lưu được và truy cập công khai với header cache + nosniff', async () => {
  const r = await up(PNG); assert.equal(r.status, 201, r.text); assert.match(r.body.url, /^\/api\/uploads\/[0-9a-f]{24}\.png$/);
  const g = await client().get(r.body.url); assert.equal(g.status, 200); assert.equal(g.headers.get('x-content-type-options'), 'nosniff'); assert.match(g.headers.get('cache-control'), /immutable/);
});
test('upload ảnh: từ chối file giả (đuôi/Content-Type ảnh nhưng nội dung khác), SVG/HTML/GIF, rỗng, quá 5MB', async () => {
  assert.equal((await up(Buffer.from('<?php system($_GET[1]); ?>'.padEnd(40, ' ')))).status, 400, 'PHP giả PNG');
  assert.equal((await up(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'image/svg+xml')).status, 400, 'SVG');
  assert.equal((await up(Buffer.from('GIF89a' + 'x'.repeat(30)), 'image/gif')).status, 400, 'GIF');
  assert.equal((await up(Buffer.from('<html></html>'), 'text/html')).status, 400, 'html');
  assert.equal((await up(Buffer.alloc(0))).status, 400, 'rỗng');
  assert.equal((await up(Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024 + 10)]))).status, 413, 'quá 5MB');
  assert.equal((await up(PNG, 'image/png', client())).status, 401, 'chưa đăng nhập');
});
test('file upload: chặn path traversal và dotfiles', async () => {
  const c = client();
  for (const p of ['/api/uploads/../../etc/passwd', '/api/uploads/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/api/uploads/..%2f..%2fapp%2fpackage.json', '/api/uploads/.env', '/api/uploads/'])
    assert.notEqual((await c.get(p)).status, 200, p);
  const r = await c.get('/api/uploads/..%2f..%2fapp%2fpackage.json'); assert.ok(!(r.text || '').includes('owls-backend'));
});
