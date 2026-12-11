import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeStaff, makeRoom, book, bookingId, addDays, vnToday, newPhone, db } from '../helpers.js';

let adm, st, room;
test.before(async () => { adm = await admin(); st = await makeStaff(adm); room = await makeRoom(adm); });
const mk = async (over = {}) => { const b = await book(client(), room, { offset: 5 + Math.floor(Math.random() * 300), nights: 1, ...over }); if (b.status !== 201) return mk(over); return { ...b, id: await bookingId(b.body.code) }; };
const status = (who, id, s) => who.patch(`/api/admin/bookings/${id}/status`, { status: s });

test('danh sách: phân trang đúng, sắp xếp mới nhất trước', async () => {
  const r2 = await makeRoom(adm); const tag = 'PT' + Date.now().toString(36);
  for (let i = 0; i < 5; i++) await book(client(), r2, { offset: 10 + i * 2, nights: 1, name: tag });
  const get = (n) => adm.get(`/api/admin/bookings?q=${tag}&pageSize=2&page=${n}`).then((r) => r.body);
  const [p1, p2, p3] = [await get(1), await get(2), await get(3)];
  assert.deepEqual([p1.items.length, p2.items.length, p3.items.length], [2, 2, 1]);
  assert.equal(p1.total, 5); assert.equal(p3.page, 3); assert.equal(p3.pageSize, 2);
  const ids = [...p1.items, ...p2.items, ...p3.items].map((x) => x.id);
  assert.equal(new Set(ids).size, 5); assert.deepEqual(ids, [...ids].sort((a, b) => b - a), 'mới nhất trước');
});
test('danh sách: pageSize/page ngoài biên bị từ chối hoặc trả rỗng, không lỗi 500', async () => {
  for (const q of ['page=0', 'pageSize=0', 'pageSize=101', 'page=abc', 'status=lung-tung']) assert.equal((await adm.get('/api/admin/bookings?' + q)).status, 400, q);
  const far = await adm.get('/api/admin/bookings?page=99999'); assert.equal(far.status, 200); assert.deepEqual(far.body.items, []);
  const max = await adm.get('/api/admin/bookings?pageSize=100'); assert.ok(max.body.items.length <= 100);
});
test('danh sách: tổng và counts nhất quán với dữ liệu, tab lọc đúng', async () => {
  const r2 = await makeRoom(adm); const tag = 'Tab' + Date.now().toString(36);
  const a = await book(client(), r2, { offset: 11, nights: 1, name: tag }); const b = await book(client(), r2, { offset: 13, nights: 1, name: tag }); const c = await book(client(), r2, { offset: 15, nights: 1, name: tag });
  await status(adm, await bookingId(b.body.code), 'confirmed'); await status(adm, await bookingId(c.body.code), 'cancelled');
  const all = await adm.get('/api/admin/bookings?q=' + tag);
  assert.deepEqual([all.body.counts.pending, all.body.counts.confirmed, all.body.counts.cancelled, all.body.counts.all, all.body.total], [1, 1, 1, 3, 3]);
  for (const s of ['pending', 'confirmed', 'cancelled']) {
    const x = await adm.get(`/api/admin/bookings?status=${s}&q=${tag}`);
    assert.equal(x.body.items.length, 1, s); assert.equal(x.body.items[0].status, s); assert.equal(x.body.total, 1);
  }
  const pg = await adm.get(`/api/admin/bookings?q=${tag}&pageSize=2&page=2`);
  assert.equal(pg.body.items.length, 1); assert.equal(pg.body.total, 3);
  const ids = [...(await adm.get(`/api/admin/bookings?q=${tag}&pageSize=2&page=1`)).body.items, ...pg.body.items].map((x) => x.id);
  assert.equal(new Set(ids).size, 3, 'không trùng/sót giữa các trang');
});
test('tìm kiếm: theo mã, tên không dấu, SĐT nhiều định dạng; ký tự đặc biệt không lỗi', async () => {
  const phone = newPhone(); const b = await mk({ phone, name: 'Lê Thị Đặc Biệt' });
  const q = async (s) => (await adm.get('/api/admin/bookings?q=' + encodeURIComponent(s))).body.items.map((x) => x.code);
  assert.ok((await q(b.body.code)).includes(b.body.code)); assert.ok((await q(b.body.code.toLowerCase())).includes(b.body.code));
  assert.ok((await q('le thi dac biet')).includes(b.body.code), 'không dấu');
  assert.ok((await q('ĐẶC BIỆT')).includes(b.body.code));
  assert.ok((await q(phone)).includes(b.body.code)); assert.ok((await q('+84' + phone.slice(1))).includes(b.body.code));
  assert.ok((await q(phone.slice(0, 6) + ' ' + phone.slice(6))).includes(b.body.code));
  for (const s of ['%', '_', "'; DROP TABLE bookings;--", '\\']) assert.equal((await adm.get('/api/admin/bookings?q=' + encodeURIComponent(s))).status, 200, s);
  assert.equal((await q('%')).length, 0, '% không khớp mọi thứ');
});
test('chuyển trạng thái: nhân viên chỉ được xác nhận đơn chờ và hủy; không đảo ngược', async () => {
  const x = await mk();
  assert.equal((await status(st, x.id, 'confirmed')).status, 200);
  assert.equal((await status(st, x.id, 'pending')).status, 403, 'confirmed -> pending');
  assert.equal((await status(st, x.id, 'confirmed')).status, 403, 'không đổi');
  assert.equal((await status(st, x.id, 'cancelled')).status, 200);
  assert.equal((await status(st, x.id, 'confirmed')).status, 403, 'không khôi phục đơn hủy');
  assert.equal((await status(st, x.id, 'pending')).status, 403);
  const d = await adm.get('/api/admin/bookings?q=' + x.body.code); assert.equal(d.body.items[0].cancelReason, 'staff'); assert.ok(d.body.items[0].cancelledAt);
  assert.equal((await status(adm, x.id, 'bogus')).status, 400);
  assert.equal((await status(adm, 99999999, 'confirmed')).status, 404);
  assert.equal((await status(adm, 'abc', 'confirmed')).status, 400);
});
test('admin khôi phục đơn hủy; khôi phục khi phòng đã có đơn khác => 409', async () => {
  const r = await makeRoom(adm);
  const a = await book(client(), r, { offset: 100, nights: 2 }); const aid = await bookingId(a.body.code);
  await status(adm, aid, 'cancelled');
  const b = await book(client(), r, { in: a.ci, out: a.co }); assert.equal(b.status, 201);
  const re = await status(adm, aid, 'confirmed'); assert.equal(re.status, 409);
  await status(adm, await bookingId(b.body.code), 'cancelled');
  const ok = await status(adm, aid, 'confirmed'); assert.equal(ok.status, 200); assert.equal(ok.body.cancelReason, null);
});
test('thanh toán: đánh dấu, nhân viên không được bỏ, đơn hủy không cập nhật được', async () => {
  const x = await mk();
  const pay = (who, paid, id = x.id) => who.patch(`/api/admin/bookings/${id}/payment`, { paid });
  const r = await pay(st, true); assert.equal(r.status, 200); assert.equal(r.body.paid, true); assert.ok(r.body.paidBy);
  assert.equal((await pay(st, false)).status, 403);
  assert.equal((await pay(adm, false)).status, 200);
  assert.equal((await adm.patch(`/api/admin/bookings/${x.id}/payment`, { paid: 'yes' })).status, 400);
  assert.equal((await pay(adm, true, 99999999)).status, 404);
  await status(adm, x.id, 'cancelled');
  assert.equal((await pay(adm, true)).status, 400);
});
test('đơn đã thanh toán: không hủy trực tiếp bằng đổi trạng thái (phải hoàn tiền)', async () => {
  const x = await mk(); await adm.patch(`/api/admin/bookings/${x.id}/payment`, { paid: true });
  for (const who of [st, adm]) { const r = await status(who, x.id, 'cancelled'); assert.equal(r.status, 400); assert.match(r.body.error, /hoàn tiền/); }
  const d = await db.query('SELECT status FROM bookings WHERE id=$1', [x.id]); assert.notEqual(d.rows[0].status, 'cancelled');
});
test('hủy đơn: đồ uống mới của đơn tự hủy theo', async () => {
  const x = await mk({ offset: 0 }); await status(adm, x.id, 'confirmed');
  const menu = (await client().get('/api/menu')).body;
  const o = await client().post('/api/orders', { code: x.body.code, phone: x.phone, items: [{ id: menu[0].id, qty: 1 }] });
  assert.equal(o.status, 201, o.text);
  await status(adm, x.id, 'cancelled');
  const rows = (await db.query(`SELECT status FROM drink_orders WHERE code=$1`, [o.body.code])).rows; assert.equal(rows[0].status, 'cancelled');
});
test('thông báo: đơn mới => unread tăng, đọc tất cả => về 0 phần đặt phòng', async () => {
  await adm.post('/api/admin/notifications/read');
  const before = (await adm.get('/api/admin/notifications')).body.unreadBookings;
  await mk();
  const mid = (await adm.get('/api/admin/notifications')).body; assert.equal(mid.unreadBookings, before + 1); assert.equal(mid.items[0].kind !== undefined, true);
  assert.equal((await adm.post('/api/admin/notifications/read')).status, 200);
  const after = (await adm.get('/api/admin/notifications')).body; assert.equal(after.unreadBookings, 0); assert.ok(after.items.length <= 10);
});
test('danh sách admin không lộ trường nhạy cảm và có thông tin người xử lý', async () => {
  const x = await mk(); await status(st, x.id, 'confirmed');
  const it = (await adm.get('/api/admin/bookings?q=' + x.body.code)).body.items[0];
  assert.equal(it.handledBy, st.user.fullName); assert.equal(it.status, 'confirmed'); assert.equal(it.nights, 1);
  assert.ok(!('passwordHash' in it));
});
