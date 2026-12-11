import test from 'node:test';
import assert from 'node:assert/strict';
import { eventually, client, admin, makeRoom, book, bookingId, addDays, vnToday, newPhone, db } from '../helpers.js';

let adm, room;
test.before(async () => { adm = await admin(); room = await makeRoom(adm, { pricePerNight: 400000, maxGuests: 2 }); });

test('đặt phòng hợp lệ: 201, mã OWL…, tổng tiền = đêm × giá, trạng thái chờ', async () => {
  const r = await book(client(), room, { offset: 30, nights: 3, email: 'khach@example.com', note: 'Đến muộn' });
  assert.equal(r.status, 201, r.text);
  assert.match(r.body.code, /^OWL[0-9A-F]{8}$/);
  assert.equal(r.body.status, 'pending'); assert.equal(r.body.nights, 3); assert.equal(r.body.totalPrice, 1200000);
  assert.equal(r.body.paid, false); assert.equal(r.body.canOrderDrinks, false);
  assert.ok(r.body.holdUntil, 'có hạn giữ chỗ');
  assert.ok(!('phone' in r.body) && !('email' in r.body), 'không trả lại SĐT/email');
});
test('đặt phòng: kiểm tra dữ liệu đầu vào', async () => {
  const base = { roomId: room.id, checkIn: addDays(vnToday(), 40), checkOut: addDays(vnToday(), 42), guests: 2, guestName: 'Khách QA', phone: newPhone() };
  const bad = async (patch, why) => { const r = await client().post('/api/bookings', { ...base, ...patch }); assert.equal(r.status, 400, why + ' -> ' + r.text); assert.ok(r.body.error, why); };
  await bad({ guestName: 'A' }, 'tên 1 ký tự');
  await bad({ guestName: ' ' }, 'tên trống');
  await bad({ guestName: 'x'.repeat(101) }, 'tên quá dài');
  await bad({ phone: '123' }, 'SĐT ngắn');
  await bad({ phone: 'abcdefghij' }, 'SĐT chữ');
  await bad({ phone: '09123456789012345' }, 'SĐT quá dài');
  await bad({ email: 'khong-phai-email' }, 'email sai');
  await bad({ guests: 0 }, '0 khách');
  await bad({ guests: -1 }, 'khách âm');
  await bad({ guests: 1.5 }, 'khách lẻ');
  await bad({ guests: '2' }, 'khách kiểu chuỗi');
  await bad({ checkOut: base.checkIn }, 'trả = nhận');
  await bad({ checkOut: addDays(base.checkIn, -1) }, 'trả trước nhận');
  await bad({ checkIn: '2026-02-30' }, 'ngày không có thật');
  await bad({ checkIn: '31/12/2026' }, 'định dạng ngày');
  await bad({ checkIn: addDays(vnToday(), -1), checkOut: vnToday() }, 'ngày quá khứ');
  await bad({ checkOut: addDays(base.checkIn, 31) }, '> 30 đêm');
  await bad({ checkIn: addDays(vnToday(), 400), checkOut: addDays(vnToday(), 402) }, '> 12 tháng');
  await bad({ guests: 3 }, 'vượt sức chứa phòng');
  await bad({ note: 'x'.repeat(501) }, 'ghi chú quá dài');
  await bad({ roomId: 'abc' }, 'roomId chuỗi');
  assert.equal((await client().post('/api/bookings', { ...base, roomId: 99999999 })).status, 404);
  assert.equal((await client().post('/api/bookings', {})).status, 400);
});
test('đặt phòng: biên hợp lệ (đúng 30 đêm, đúng sức chứa, nhận phòng hôm nay)', async () => {
  const r2 = await makeRoom(adm, { maxGuests: 2 });
  const a = await book(client(), r2, { offset: 0, nights: 30, guests: 2 });
  assert.equal(a.status, 201, a.text); assert.equal(a.body.nights, 30);
});
test('đặt phòng: chống đặt trùng ngày (409) nhưng cho phép nối ngày', async () => {
  const r = await makeRoom(adm);
  const a = await book(client(), r, { offset: 50, nights: 3 }); assert.equal(a.status, 201);
  for (const [i, o] of [[0, 3], [1, 2], [-1, 1], [2, 5], [-2, 5]]) {
    const x = await book(client(), r, { in: addDays(a.ci, i), out: addDays(a.ci, o) });
    assert.equal(x.status, 409, `chồng [${i},${o}]`);
  }
  assert.equal((await book(client(), r, { in: a.co, nights: 1 })).status, 201, 'nhận ngay ngày trả của đơn trước');
  assert.equal((await book(client(), r, { in: addDays(a.ci, -1), out: a.ci })).status, 201, 'trả đúng ngày nhận của đơn sau');
});
test('đặt phòng: đồng thời 12 yêu cầu cùng phòng/ngày => đúng 1 thành công', async () => {
  const r = await makeRoom(adm); const ci = addDays(vnToday(), 60);
  const res = await Promise.all(Array.from({ length: 12 }, () => book(client(), r, { in: ci, nights: 2 })));
  const codes = res.map((x) => x.status);
  assert.equal(codes.filter((s) => s === 201).length, 1, codes.join());
  assert.ok(codes.every((s) => s === 201 || s === 409), codes.join());
  const n = (await db.query(`SELECT count(*)::int n FROM bookings WHERE room_id=$1 AND status<>'cancelled'`, [r.id])).rows[0].n;
  assert.equal(n, 1);
});
test('đặt phòng: mỗi SĐT tối đa 3 đơn chờ xác nhận (429)', async () => {
  const r = await makeRoom(adm); const phone = newPhone();
  for (let i = 0; i < 3; i++) assert.equal((await book(client(), r, { offset: 70 + i * 3, phone })).status, 201);
  const x = await book(client(), r, { offset: 90, phone });
  assert.equal(x.status, 429);
  // SĐT viết kiểu khác vẫn bị tính chung
  assert.equal((await book(client(), r, { offset: 95, phone: '+84' + phone.slice(1) })).status, 429);
  // hủy 1 đơn thì đặt lại được
  const lst = (await db.query(`SELECT code FROM bookings WHERE phone=$1 ORDER BY id LIMIT 1`, [phone])).rows[0];
  assert.equal((await client().post('/api/bookings/cancel', { code: lst.code, phone })).status, 200);
  assert.equal((await book(client(), r, { offset: 98, phone })).status, 201);
});
test('tra cứu: khớp mã không phân biệt hoa/thường, SĐT nhiều định dạng', async () => {
  const r = await makeRoom(adm); const phone = newPhone();
  const b = await book(client(), r, { offset: 110, phone, name: 'Trần Thị Tra Cứu' });
  const c = client();
  for (const p of [phone, '+84' + phone.slice(1), '84' + phone.slice(1), phone.slice(0, 4) + ' ' + phone.slice(4)]) {
    const x = await c.post('/api/bookings/lookup', { code: b.body.code.toLowerCase(), phone: p });
    assert.equal(x.status, 200, p); assert.equal(x.body.code, b.body.code); assert.equal(x.body.room.slug, r.slug);
  }
  assert.equal((await c.post('/api/bookings/lookup', { code: b.body.code, phone: '0900000000' })).status, 404, 'sai SĐT');
  assert.equal((await c.post('/api/bookings/lookup', { code: 'OWL00000000', phone })).status, 404, 'sai mã');
  assert.equal((await c.post('/api/bookings/lookup', { code: b.body.code })).status, 400, 'thiếu SĐT');
  assert.equal((await c.post('/api/bookings/lookup', { code: "' OR 1=1 --", phone: "' OR 1=1 --" })).status, 404, 'SQLi');
});
test('tra cứu: không lộ mã khác khi đoán (thông báo giống nhau cho sai mã / sai SĐT)', async () => {
  const r = await makeRoom(adm); const b = await book(client(), r, { offset: 115 });
  const a = await client().post('/api/bookings/lookup', { code: b.body.code, phone: '0911111111' });
  const z = await client().post('/api/bookings/lookup', { code: 'OWLFFFFFFFF', phone: b.phone });
  assert.equal(a.body.error, z.body.error);
});
test('khách hủy: hợp lệ khi còn > 24h, ghi nhận cancelReason=guest và đẩy thông báo cho admin', async () => {
  const r = await makeRoom(adm); const b = await book(client(), r, { offset: 120 });
  await db.query('UPDATE bookings SET seen_at=now() WHERE code=$1', [b.body.code]);
  const x = await client().post('/api/bookings/cancel', { code: b.body.code, phone: b.phone });
  assert.equal(x.status, 200); assert.equal(x.body.status, 'cancelled'); assert.equal(x.body.cancelReason, 'guest');
  const row = (await db.query('SELECT status, cancel_reason, cancelled_at, seen_at FROM bookings WHERE code=$1', [b.body.code])).rows[0];
  assert.equal(row.cancel_reason, 'guest'); assert.ok(row.cancelled_at); assert.equal(row.seen_at, null, 'chưa đọc => thông báo');
  const n = await adm.get('/api/admin/notifications');
  assert.ok(n.body.items.some((i) => i.code === b.body.code && i.cancelReason === 'guest' && i.seen === false));
  assert.equal((await client().post('/api/bookings/cancel', { code: b.body.code, phone: b.phone })).status, 400, 'hủy lần 2');
});
test('khách hủy: bị từ chối khi < 24h trước giờ nhận phòng; sai SĐT 404', async () => {
  const r = await makeRoom(adm); const b = await book(client(), r, { offset: 0 });
  const x = await client().post('/api/bookings/cancel', { code: b.body.code, phone: b.phone });
  assert.equal(x.status, 400); assert.match(x.body.error, /24/);
  assert.equal((await client().post('/api/bookings/cancel', { code: b.body.code, phone: '0900000001' })).status, 404);
});
test('hết hạn giữ chỗ: đơn chờ quá 24h tự hủy (expired), nhả phòng; đơn đã thanh toán thì không', async () => {
  const r = await makeRoom(adm);
  const a = await book(client(), r, { offset: 130 }); const p = await book(client(), r, { offset: 140 });
  await db.query(`UPDATE bookings SET paid_at=now() WHERE code=$1`, [p.body.code]);
  await db.query(`UPDATE bookings SET created_at=now()-interval '25 hours' WHERE code IN ($1,$2)`, [a.body.code, p.body.code]);
  const la = await eventually(async () => { const x = await client().post('/api/bookings/lookup', { code: a.body.code, phone: a.phone }); return x.body.status === 'cancelled' && x.body; });
  assert.equal(la.status, 'cancelled'); assert.equal(la.cancelReason, 'expired');
  const lp = await client().post('/api/bookings/lookup', { code: p.body.code, phone: p.phone });
  assert.equal(lp.body.status, 'pending', 'đã thu tiền thì giữ nguyên');
  assert.equal((await book(client(), r, { in: a.ci, out: a.co })).status, 201, 'phòng được nhả');
});
test('hết hạn giữ chỗ: mốc tính lại khi nhân viên khôi phục về chờ', async () => {
  const r = await makeRoom(adm); const a = await book(client(), r, { offset: 150 });
  const id = await bookingId(a.body.code);
  await adm.patch(`/api/admin/bookings/${id}/status`, { status: 'confirmed' });
  await db.query(`UPDATE bookings SET created_at=now()-interval '30 hours' WHERE id=$1`, [id]);
  assert.equal((await adm.patch(`/api/admin/bookings/${id}/status`, { status: 'pending' })).status, 200);
  const l = await client().post('/api/bookings/lookup', { code: a.body.code, phone: a.phone });
  assert.equal(l.body.status, 'pending', 'handled_at mới => còn hạn');
});
test('giới hạn tần suất đặt phòng theo IP (10 đơn/giờ)', async () => {
  const c = client(); const r = await makeRoom(adm, { maxGuests: 2 }); let last;
  for (let i = 0; i < 11; i++) last = await book(c, r, { offset: 160 + i * 2, nights: 1 });
  assert.equal(last.status, 429);
  assert.equal((await book(client(), r, { offset: 200 })).status, 201, 'IP khác không bị ảnh hưởng');
});
