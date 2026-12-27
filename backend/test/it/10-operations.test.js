import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeStaff, makeRoom, book, bookingId, addDays, vnToday } from '../helpers.js';

let adm;
test.before(async () => { adm = await admin(); });
const manual = (room, over = {}) => adm.post('/api/admin/bookings', {
  roomId: room.id, checkIn: addDays(vnToday(), 30), checkOut: addDays(vnToday(), 32), guests: 2, guestName: 'Khách Airbnb', ...over,
});

test('đặt phòng thủ công: không cần SĐT, không sinh thông báo, trùng lịch bị chặn, nhân viên cũng nhập được', async () => {
  const r = await makeRoom(adm, { pricePerNight: 400000 });
  const a = await manual(r, { source: 'airbnb' });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.source, 'airbnb'); assert.equal(a.body.status, 'confirmed'); assert.equal(a.body.totalPrice, 800000); assert.equal(a.body.seen, true);
  assert.equal((await manual(r)).status, 409);
  assert.equal((await manual(r, { checkIn: addDays(vnToday(), 40), checkOut: addDays(vnToday(), 40) })).status, 400);
  assert.equal((await manual(r, { guests: 99, checkIn: addDays(vnToday(), 50), checkOut: addDays(vnToday(), 51) })).status, 400);
  assert.equal((await manual(r, { source: 'web', checkIn: addDays(vnToday(), 50), checkOut: addDays(vnToday(), 51) })).status, 400);
  const staff = await makeStaff(adm);
  const s = await staff.post('/api/admin/bookings', { roomId: r.id, checkIn: addDays(vnToday(), 60), checkOut: addDays(vnToday(), 61), guests: 1, guestName: 'Khách Gọi Điện', totalPrice: 123000, paid: true, phone: '0912 345 678' });
  assert.equal(s.status, 201, s.text); assert.equal(s.body.totalPrice, 123000); assert.equal(s.body.paid, true); assert.equal(s.body.phone, '0912345678');
  // khách web không thấy phòng này trong khoảng đã có đơn thủ công
  const pub = await client().get(`/api/rooms?checkIn=${a.body.checkIn}&checkOut=${a.body.checkOut}`);
  assert.ok(!pub.body.some((x) => x.id === r.id));
});

test('giá theo ngày: ghi đè giá, tổng tiền đơn web tính theo từng đêm, về giá mặc định khi xóa', async () => {
  const r = await makeRoom(adm, { pricePerNight: 500000 });
  const d1 = addDays(vnToday(), 15), d2 = addDays(vnToday(), 16);
  assert.equal((await adm.put(`/api/admin/rooms/${r.id}/days`, { from: d1, to: d1, price: 900000 })).status, 200);
  const b = await book(client(), r, { in: d1, nights: 2 });
  assert.equal(b.status, 201, b.text); assert.equal(b.body.totalPrice, 900000 + 500000);
  const detail = await client().get('/api/rooms/' + r.slug); assert.equal(detail.body.prices[d1], 900000);
  const days = await adm.get(`/api/admin/rooms/${r.id}/days?from=${d1}&to=${addDays(d2, 1)}`);
  assert.deepEqual(days.body.map((x) => [x.day, x.price, x.blocked]), [[d1, 900000, false]]);
  await adm.put(`/api/admin/rooms/${r.id}/days`, { from: d1, to: d1, price: null });
  assert.equal((await adm.get(`/api/admin/rooms/${r.id}/days?from=${d1}&to=${d2}`)).body.length, 0);
  // đơn thủ công dùng giá theo ngày khi không nhập tổng
  await adm.put(`/api/admin/rooms/${r.id}/days`, { from: addDays(vnToday(), 20), to: addDays(vnToday(), 21), price: 700000 });
  const m = await manual(r, { checkIn: addDays(vnToday(), 20), checkOut: addDays(vnToday(), 22) }); assert.equal(m.body.totalPrice, 700000 * 2);
});

test('giá theo ngày: kiểm tra dữ liệu + chỉ admin', async () => {
  const r = await makeRoom(adm); const d = addDays(vnToday(), 5); const url = `/api/admin/rooms/${r.id}/days`;
  for (const bad of [{ from: d, to: d }, { from: d, to: addDays(d, -1), price: 100000 }, { from: d, to: d, price: 5 }, { from: d, to: d, price: 1.5 },
    { from: 'x', to: d, price: 100000 }, { from: d, to: addDays(d, 400), price: 100000 }])
    assert.equal((await adm.put(url, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await adm.put('/api/admin/rooms/99999999/days', { from: d, to: d, price: 100000 })).status, 404);
  const staff = await makeStaff(adm);
  assert.equal((await staff.put(url, { from: d, to: d, price: 100000 })).status, 403);
  assert.equal((await staff.get(`${url}?from=${d}&to=${addDays(d, 3)}`)).status, 403);
  assert.equal((await client().put(url, { from: d, to: d, price: 100000 })).status, 401);
});

test('khóa lịch: khách web không đặt được / không thấy phòng; ngày có đơn không bị khóa; mở lại được', async () => {
  const r = await makeRoom(adm); const t = vnToday();
  const bk = await book(client(), r, { in: addDays(t, 12), nights: 1 }); assert.equal(bk.status, 201);
  const lock = await adm.put(`/api/admin/rooms/${r.id}/days`, { from: addDays(t, 10), to: addDays(t, 14), blocked: true });
  assert.deepEqual(lock.body, { updated: 4, skipped: 1 });
  const blocked = await client().post('/api/bookings', { roomId: r.id, checkIn: addDays(t, 10), checkOut: addDays(t, 11), guests: 1, guestName: 'Khách Hai', phone: '0900000001' });
  assert.equal(blocked.status, 409);
  assert.ok(!(await client().get(`/api/rooms?checkIn=${addDays(t, 13)}&checkOut=${addDays(t, 15)}`)).body.some((x) => x.id === r.id));
  const detail = await client().get('/api/rooms/' + r.slug);
  assert.ok(detail.body.booked.some((x) => x.checkIn === addDays(t, 10) && x.checkOut === addDays(t, 11)));
  // ngày không bị khóa vẫn đặt được
  assert.equal((await book(client(), r, { in: addDays(t, 15), nights: 1 })).status, 201);
  // admin tự nhập vẫn được trên ngày đã khóa
  assert.equal((await manual(r, { checkIn: addDays(t, 10), checkOut: addDays(t, 11) })).status, 201);
  await adm.put(`/api/admin/rooms/${r.id}/days`, { from: addDays(t, 13), to: addDays(t, 14), blocked: false });
  assert.equal((await book(client(), r, { in: addDays(t, 13), nights: 1 })).status, 201);
});

test('hôm nay: khách đến/đi, đặt mới, dọn phòng tự tạo (không trùng), hoàn thành, việc thủ công', async () => {
  const r = await makeRoom(adm); const t = vnToday();
  const arr = await manual(r, { checkIn: t, checkOut: addDays(t, 2), guestName: 'Khách Đến Hôm Nay' });
  const r2 = await makeRoom(adm);
  const dep = await manual(r2, { checkIn: addDays(t, -2), checkOut: t, guestName: 'Khách Đi Hôm Nay' });
  const web = await book(client(), r2, { offset: 5 }); assert.equal(web.status, 201);
  const a = (await adm.get('/api/admin/today')).body;
  assert.equal(a.date, t);
  assert.ok(a.arrivals.some((x) => x.code === arr.body.code)); assert.ok(a.departures.some((x) => x.code === dep.body.code));
  assert.ok(a.newBookings.some((x) => x.code === web.body.code)); assert.ok(!a.newBookings.some((x) => x.code === arr.body.code), 'đơn thủ công không phải đặt mới');
  assert.ok(a.inHouse >= 1);
  const clean = a.tasks.filter((x) => x.kind === 'cleaning' && x.bookingCode === dep.body.code); assert.equal(clean.length, 1);
  assert.match(clean[0].title, /Dọn phòng/);
  const b = (await adm.get('/api/admin/today')).body; assert.equal(b.tasks.filter((x) => x.bookingCode === dep.body.code).length, 1, 'không tạo trùng');
  assert.equal((await adm.delete('/api/admin/tasks/' + clean[0].id)).status, 404, 'việc dọn tự động không xóa được');
  assert.equal((await adm.patch('/api/admin/tasks/' + clean[0].id, { done: true })).body.done, true);
  const c = (await adm.get('/api/admin/today')).body;
  assert.ok(c.doneTasks.some((x) => x.id === clean[0].id)); assert.ok(!c.tasks.some((x) => x.id === clean[0].id));
  // việc thủ công gắn với đơn
  const t1 = await adm.post('/api/admin/tasks', { title: 'Đặt dọn phòng cho khách', dueDate: t, bookingId: arr.body.id });
  assert.equal(t1.status, 201, t1.text); assert.equal(t1.body.bookingCode, arr.body.code); assert.equal(t1.body.roomName, r.name);
  const t2 = await adm.post('/api/admin/tasks', { title: 'Việc ngày mai', dueDate: addDays(t, 1) });
  const d = (await adm.get('/api/admin/today')).body;
  assert.ok(d.tasks.some((x) => x.id === t1.body.id)); assert.ok(d.upcomingTasks.some((x) => x.id === t2.body.id));
  assert.equal((await adm.delete('/api/admin/tasks/' + t2.body.id)).status, 200);
  assert.equal((await adm.post('/api/admin/tasks', { title: 'x', dueDate: t })).status, 400);
  assert.equal((await adm.post('/api/admin/tasks', { title: 'Có đơn lạ', dueDate: t, bookingId: 99999999 })).status, 404);
  // đơn hủy thì việc liên quan biến mất khỏi hôm nay
  await adm.patch(`/api/admin/bookings/${arr.body.id}/status`, { status: 'cancelled' });
  assert.ok(!(await adm.get('/api/admin/today')).body.tasks.some((x) => x.id === t1.body.id));
  const staff = await makeStaff(adm); assert.equal((await staff.get('/api/admin/today')).status, 200);
});

test('báo cáo: doanh thu chia theo đêm, công suất, nguồn đơn, kiểm tra tham số + chỉ admin', async () => {
  const r = await makeRoom(adm, { pricePerNight: 1000000 }); const t = vnToday();
  const from = addDays(t, 100), to = addDays(t, 109);
  await manual(r, { checkIn: addDays(t, 100), checkOut: addDays(t, 104), totalPrice: 4000000, paid: true, source: 'airbnb' });   // 4 đêm, đã thu
  await manual(r, { checkIn: addDays(t, 108), checkOut: addDays(t, 112), totalPrice: 4000000, source: 'direct' });                // 2 đêm trong kỳ
  await adm.put(`/api/admin/rooms/${r.id}/days`, { from: addDays(t, 105), to: addDays(t, 106), blocked: true });                 // 2 đêm khóa
  const rep = (await adm.get(`/api/admin/reports?from=${from}&to=${to}`)).body;
  const row = rep.rooms.find((x) => x.id === r.id);
  assert.equal(row.nights, 6); assert.equal(row.revenue, 4000000 + 2000000); assert.equal(row.paid, 4000000);
  assert.equal(row.available, 10 - 2); assert.equal(row.occupancy, 6 / 8); assert.equal(row.adr, 1000000);
  assert.equal(rep.series.length, 10); assert.equal(rep.series[0].revenue >= 1000000, true);
  assert.deepEqual(rep.sources.filter((s) => ['airbnb', 'direct'].includes(s.source)).map((s) => s.source).sort(), ['airbnb', 'direct']);
  assert.ok(rep.summary.revenue >= 6000000); assert.ok(rep.summary.occupancy > 0 && rep.summary.occupancy <= 1);
  assert.ok(rep.summary.bookings >= 2);
  for (const q of [`from=${to}&to=${from}`, `from=2020-01-01&to=2022-01-01`, 'from=x&to=y', '']) assert.equal((await adm.get('/api/admin/reports?' + q)).status, 400, q);
  const staff = await makeStaff(adm); assert.equal((await staff.get(`/api/admin/reports?from=${from}&to=${to}`)).status, 403);
});

test('đơn thủ công ở trạng thái chờ không bị tự hủy do quá hạn xác nhận', async () => {
  const r = await makeRoom(adm);
  const m = await manual(r, { status: 'pending' }); assert.equal(m.status, 201);
  const { db } = await import('../helpers.js');
  await db.query(`UPDATE bookings SET created_at = now() - interval '3 days', handled_at = now() - interval '3 days' WHERE id=$1`, [m.body.id]);
  await new Promise((x) => setTimeout(x, 16000));
  await client().get('/api/rooms/' + r.slug);   // kích hoạt expirePending
  assert.equal((await db.query('SELECT status FROM bookings WHERE id=$1', [m.body.id])).rows[0].status, 'pending');
});

test('thông báo: openRefunds đếm yêu cầu hoàn tiền chờ duyệt và không mất khi bấm "đã đọc"', async () => {
  const r = await makeRoom(adm); const before = (await adm.get('/api/admin/notifications')).body.openRefunds;
  const b = await manual(r, { paid: true }); const staff = await makeStaff(adm);
  assert.equal((await staff.post(`/api/admin/bookings/${b.body.id}/refund`, { reason: 'Khách hủy' })).status, 201);
  assert.equal((await adm.get('/api/admin/notifications')).body.openRefunds, before + 1);
  await adm.post('/api/admin/notifications/read');
  assert.equal((await adm.get('/api/admin/notifications')).body.openRefunds, before + 1);
  assert.equal((await staff.get('/api/admin/notifications')).body.openRefunds, 0);
});

test('xóa bài đăng: phòng chưa có đơn xóa được (kèm ảnh/giá/khóa), đã có đơn thì 409; chỉ admin', async () => {
  const empty = await makeRoom(adm);
  await adm.put(`/api/admin/rooms/${empty.id}/days`, { from: addDays(vnToday(), 3), to: addDays(vnToday(), 4), blocked: true });
  assert.equal((await adm.delete('/api/admin/rooms/' + empty.id)).status, 200);
  assert.ok(!(await adm.get('/api/admin/rooms')).body.some((x) => x.id === empty.id));
  assert.equal((await client().get('/api/rooms/' + empty.slug)).status, 404);
  assert.equal((await adm.delete('/api/admin/rooms/' + empty.id)).status, 404);
  const used = await makeRoom(adm); const m = await manual(used);
  const r = await adm.delete('/api/admin/rooms/' + used.id); assert.equal(r.status, 409); assert.match(r.body.error, /ẩn/);
  await adm.patch(`/api/admin/bookings/${m.body.id}/status`, { status: 'cancelled' });
  assert.equal((await adm.delete('/api/admin/rooms/' + used.id)).status, 409, 'đơn đã hủy vẫn là lịch sử');
  const staff = await makeStaff(adm); assert.equal((await staff.delete('/api/admin/rooms/' + used.id)).status, 403);
});

test('nhiều ảnh bài đăng: lưu đúng thứ tự, thay thế hoàn toàn, giới hạn 10, trang công khai có ảnh bìa + ảnh phụ', async () => {
  const r = await makeRoom(adm, { images: ['/images/hero.png', '/images/placeholder.svg'] });
  assert.deepEqual(r.images, ['/images/hero.png', '/images/placeholder.svg']);
  let pub = (await client().get('/api/rooms/' + r.slug)).body;
  assert.deepEqual(pub.images, [r.imageUrl, '/images/hero.png', '/images/placeholder.svg']);
  const u = await adm.patch('/api/admin/rooms/' + r.id, { images: ['/images/logo.png'] }); assert.deepEqual(u.body.images, ['/images/logo.png']);
  assert.deepEqual((await adm.get('/api/admin/rooms')).body.find((x) => x.id === r.id).images, ['/images/logo.png']);
  await adm.patch('/api/admin/rooms/' + r.id, { name: 'Đổi tên không mất ảnh' });
  assert.deepEqual((await adm.get('/api/admin/rooms')).body.find((x) => x.id === r.id).images, ['/images/logo.png']);
  await adm.patch('/api/admin/rooms/' + r.id, { images: [] });
  assert.deepEqual((await client().get('/api/rooms/' + r.slug)).body.images, [r.imageUrl]);
  assert.equal((await adm.patch('/api/admin/rooms/' + r.id, { images: Array(11).fill('/images/hero.png') })).status, 400);
  assert.equal((await adm.patch('/api/admin/rooms/' + r.id, { images: ['javascript:alert(1)'] })).status, 400);
});

test('biên nhận: tra cứu công khai trả đủ thông tin phòng (ảnh, địa chỉ) và admin cũng có', async () => {
  const r = await makeRoom(adm); const b = await book(client(), r);
  const l = await client().post('/api/bookings/lookup', { code: b.body.code, phone: b.phone });
  assert.equal(l.body.room.location, r.location); assert.equal(l.body.room.imageUrl, r.imageUrl);
  assert.equal(b.body.room.location, r.location);
  const a = (await adm.get('/api/admin/bookings?q=' + b.body.code)).body.items[0];
  assert.equal(a.roomLocation, r.location); assert.equal(a.roomImage, r.imageUrl);
});
