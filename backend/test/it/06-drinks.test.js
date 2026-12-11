import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeStaff, makeRoom, book, bookingId, addDays, vnToday, db } from '../helpers.js';

let adm, st, room, menu;
test.before(async () => { adm = await admin(); st = await makeStaff(adm); room = await makeRoom(adm); menu = (await client().get('/api/menu')).body; });
const order = (b, items, extra = {}) => client().post('/api/orders', { code: b.body.code, phone: b.phone, items, ...extra });
const stay = async (o = {}) => { const b = await book(client(), await makeRoom(adm), { offset: 0, nights: 2, ...o }); b.id = await bookingId(b.body.code); return b; };

test('thực đơn công khai: chỉ món đang bán, đủ trường', async () => {
  assert.ok(menu.length >= 8); assert.ok(menu.every((m) => m.id && m.name && m.price >= 0 && m.category));
  const m = await adm.post('/api/admin/menu', { name: 'Món ẩn ' + Date.now(), category: 'Test', description: '', price: 10000, imageUrl: '/images/drink-placeholder.svg', available: false, sortOrder: 1 });
  assert.equal(m.status, 201);
  assert.ok(!(await client().get('/api/menu')).body.some((x) => x.id === m.body.id), 'món tắt bị ẩn');
  const b = await stay(); await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'confirmed' });
  assert.equal((await order(b, [{ id: m.body.id, qty: 1 }])).status, 400, 'không đặt được món đã tắt');
});
test('đặt đồ uống: đơn chờ xác nhận bị từ chối; sau khi xác nhận + đến ngày nhận phòng thì được', async () => {
  const b = await stay();
  const e = await order(b, [{ id: menu[0].id, qty: 1 }]); assert.equal(e.status, 400); assert.match(e.body.error, /xác nhận/);
  await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'confirmed' });
  const ok = await order(b, [{ id: menu[0].id, qty: 2 }, { id: menu[1].id, qty: 1 }], { note: 'Ít đá' });
  assert.equal(ok.status, 201, ok.text); assert.match(ok.body.code, /^DRK/); assert.equal(ok.body.totalPrice, menu[0].price * 2 + menu[1].price); assert.equal(ok.body.items.length, 2);
  const l = await client().post('/api/bookings/lookup', { code: b.body.code, phone: b.phone }); assert.equal(l.body.canOrderDrinks, true);
});
test('đặt đồ uống: chưa đến ngày nhận phòng bị từ chối, nói rõ ngày', async () => {
  const b = await book(client(), await makeRoom(adm), { offset: 5 }); const id = await bookingId(b.body.code);
  await adm.patch(`/api/admin/bookings/${id}/status`, { status: 'confirmed' });
  const e = await order(b, [{ id: menu[0].id, qty: 1 }]); assert.equal(e.status, 400); assert.match(e.body.error, /ngày nhận phòng/);
  const l = await client().post('/api/bookings/lookup', { code: b.body.code, phone: b.phone }); assert.equal(l.body.canOrderDrinks, false);
});
test('đặt đồ uống: đơn đã hủy, sai SĐT, sai mã', async () => {
  const b = await stay(); await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'confirmed' });
  assert.equal((await client().post('/api/orders', { code: b.body.code, phone: '0900000002', items: [{ id: menu[0].id, qty: 1 }] })).status, 404);
  assert.equal((await client().post('/api/orders', { code: 'OWL00000000', phone: b.phone, items: [{ id: menu[0].id, qty: 1 }] })).status, 404);
  await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'cancelled' });
  assert.equal((await order(b, [{ id: menu[0].id, qty: 1 }])).status, 400);
});
test('đặt đồ uống: kiểm tra số lượng, món lạ, giỏ rỗng; gộp món trùng; chặn qty quá lớn', async () => {
  const b = await stay(); await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'confirmed' });
  for (const items of [[], [{ id: menu[0].id, qty: 0 }], [{ id: menu[0].id, qty: 21 }], [{ id: menu[0].id, qty: -1 }], [{ id: menu[0].id, qty: 1.5 }], [{ id: 99999999, qty: 1 }], [{ id: 'x', qty: 1 }]])
    assert.equal((await order(b, items)).status, 400, JSON.stringify(items));
  assert.equal((await order(b, [{ id: menu[0].id, qty: 1 }], { note: 'x'.repeat(301) })).status, 400);
  const dup = await order(b, [{ id: menu[0].id, qty: 15 }, { id: menu[0].id, qty: 15 }]);
  assert.equal(dup.status, 201); assert.equal(dup.body.items.length, 1); assert.equal(dup.body.items[0].qty, 20, 'gộp và chặn ở 20');
});
test('giá đơn đồ uống lấy từ DB, không tin giá client gửi; đổi giá sau đó không ảnh hưởng đơn cũ', async () => {
  const b = await stay(); await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'confirmed' });
  const o = await order(b, [{ id: menu[0].id, qty: 1, price: 1 }]); assert.equal(o.body.totalPrice, menu[0].price);
  const m = await adm.post('/api/admin/menu', { name: 'Giá đổi ' + Date.now(), category: 'Test', description: '', price: 20000, imageUrl: '/images/drink-placeholder.svg', available: true, sortOrder: 5 });
  const o2 = await order(b, [{ id: m.body.id, qty: 1 }]);
  await adm.patch('/api/admin/menu/' + m.body.id, { price: 99000 });
  const row = (await db.query('SELECT total_price FROM drink_orders WHERE code=$1', [o2.body.code])).rows[0]; assert.equal(row.total_price, 20000);
});
test('quy trình xử lý đơn đồ uống: nhân viên đi tuần tự; admin tự do; sai trạng thái 400/403/404', async () => {
  const b = await stay(); await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'confirmed' });
  const o = await order(b, [{ id: menu[0].id, qty: 1 }]); const oid = (await db.query('SELECT id FROM drink_orders WHERE code=$1', [o.body.code])).rows[0].id;
  const set = (who, s, id = oid) => who.patch(`/api/admin/orders/${id}/status`, { status: s });
  assert.equal((await set(st, 'delivered')).status, 403, 'không nhảy cóc');
  assert.equal((await set(st, 'preparing')).status, 200);
  assert.equal((await set(st, 'new')).status, 403, 'không quay lại');
  assert.equal((await set(st, 'delivered')).status, 200);
  assert.equal((await set(st, 'cancelled')).status, 403, 'đã giao không hủy được');
  assert.equal((await set(adm, 'preparing')).status, 200, 'admin sửa lại');
  assert.equal((await set(adm, 'bogus')).status, 400); assert.equal((await set(adm, 'new', 99999999)).status, 404);
  const it = (await adm.get('/api/admin/orders?q=' + o.body.code)).body.items[0]; assert.equal(it.status, 'preparing'); assert.equal(it.roomName.startsWith('QA Room'), true);
});
test('danh sách đơn đồ uống: phân trang, đếm, tìm theo mã đơn/đặt phòng/tên/SĐT/phòng', async () => {
  const b = await stay({ name: 'Uống Nước QA' }); await adm.patch(`/api/admin/bookings/${b.id}/status`, { status: 'confirmed' });
  for (let i = 0; i < 3; i++) await order(b, [{ id: menu[i].id, qty: 1 }]);
  const r = await adm.get('/api/admin/orders?q=' + b.body.code + '&pageSize=2'); assert.equal(r.body.total, 3); assert.equal(r.body.items.length, 2); assert.equal(r.body.counts.new, 3);
  for (const q of ['uong nuoc qa', b.phone, '+84' + b.phone.slice(1)]) assert.equal((await adm.get('/api/admin/orders?q=' + encodeURIComponent(q))).body.total, 3, q);
  for (const q of ['page=0', 'pageSize=500', 'status=zzz']) assert.equal((await adm.get('/api/admin/orders?' + q)).status, 400, q);
  const n = (await adm.get('/api/admin/notifications')).body; assert.ok(n.unreadOrders >= 3);
});
test('quản lý thực đơn: tạo/sửa/trùng tên/validate', async () => {
  const name = 'Món QA ' + Date.now(); const body = { name, category: 'Test', description: 'mô tả', price: 30000, imageUrl: '/images/drink-placeholder.svg', available: true, sortOrder: 9 };
  const c = await adm.post('/api/admin/menu', body); assert.equal(c.status, 201);
  assert.equal((await adm.post('/api/admin/menu', body)).status, 409);
  for (const bad of [{ price: -1 }, { price: 1.5 }, { price: 99999999 }, { name: 'a' }, { imageUrl: 'javascript:alert(1)' }, { imageUrl: 'data:text/html,x' }]) assert.equal((await adm.post('/api/admin/menu', { ...body, name: name + 'b', ...bad })).status, 400, JSON.stringify(bad));
  const u = await adm.patch('/api/admin/menu/' + c.body.id, { price: 31000, available: false }); assert.equal(u.body.price, 31000); assert.equal(u.body.available, false);
  assert.equal((await adm.patch('/api/admin/menu/' + c.body.id, {})).status, 400);
  assert.equal((await adm.patch('/api/admin/menu/99999999', { price: 1 })).status, 404);
  assert.equal((await adm.patch('/api/admin/menu/' + c.body.id, { name: menu[0].name })).status, 409);
});
