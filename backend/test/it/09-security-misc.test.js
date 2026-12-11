import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeRoom, book, bookingId, db, API } from '../helpers.js';

let adm;
test.before(async () => { adm = await admin(); });

test('SQL injection: các điểm nhập công khai không gây lỗi 500 và không rò dữ liệu', async () => {
  const evil = ["'; DROP TABLE bookings; --", "' OR '1'='1", "1; SELECT pg_sleep(5)--", '" OR ""="', '\u0000', '%27%20OR%201=1']; const c = client();
  for (const v of evil) {
    const t0 = Date.now();
    for (const r of [await c.get('/api/rooms/' + encodeURIComponent(v)), await c.post('/api/bookings/lookup', { code: v, phone: v }), await c.post('/api/orders', { code: v, phone: v, items: [{ id: 1, qty: 1 }] }),
      await adm.get('/api/admin/bookings?q=' + encodeURIComponent(v)), await adm.get('/api/admin/orders?q=' + encodeURIComponent(v))])
      assert.ok(r.status < 500, v + ' => ' + r.status);
    assert.ok(Date.now() - t0 < 4000, 'không bị sleep injection');
  }
  assert.ok((await db.query('SELECT count(*) FROM bookings')).rowCount === 1);
});
test('đặt phòng: ký tự đặc biệt/emoji/XSS trong tên được lưu nguyên và trả lại đúng (không lỗi mã hóa)', async () => {
  const r = await makeRoom(adm); const name = '<script>alert(1)</script> Nguyễn 😀 ơ';
  const b = await book(client(), r, { offset: 25, name }); assert.equal(b.status, 201, b.text); assert.equal(b.body.guestName, name);
  assert.equal((await adm.get('/api/admin/bookings?q=' + b.body.code)).body.items[0].guestName, name);
});
test('mass assignment: không ghi đè status/paid/total_price/code qua body đặt phòng', async () => {
  const r = await makeRoom(adm, { pricePerNight: 100000 });
  const b = await book(client(), r, { offset: 26, nights: 2, status: 'confirmed', totalPrice: 1, paid: true, paid_at: new Date().toISOString(), code: 'HACK' });
  assert.equal(b.status, 201); assert.equal(b.body.status, 'pending'); assert.equal(b.body.totalPrice, 200000); assert.equal(b.body.paid, false); assert.notEqual(b.body.code, 'HACK');
});
test('IDOR: khách không xem/hủy đơn của người khác chỉ bằng mã (cần đúng SĐT)', async () => {
  const r = await makeRoom(adm); const a = await book(client(), r, { offset: 27 });
  assert.equal((await client().post('/api/bookings/cancel', { code: a.body.code, phone: '0999999999' })).status, 404);
  assert.equal((await client().post('/api/bookings/lookup', { code: a.body.code, phone: '' })).status, 404);
});
test('tra cứu bị giới hạn tần suất (30 lần/10 phút/IP) chống dò mã', async () => {
  const c = client(); let last;
  for (let i = 0; i < 32; i++) last = await c.post('/api/bookings/lookup', { code: 'OWL' + String(i).padStart(8, '0'), phone: '0900000000' });
  assert.equal(last.status, 429);
});
test('đặt đồ uống bị giới hạn tần suất theo IP', async () => {
  const c = client(); let last;
  for (let i = 0; i < 22; i++) last = await c.post('/api/orders', { code: 'OWL00000000', phone: '0900000000', items: [{ id: 1, qty: 1 }] });
  assert.equal(last.status, 429);
});
test('X-Forwarded-For giả không vượt được rate limit qua nhiều giá trị (chỉ tin 1 proxy)', async () => {
  const c = client(); let last;
  for (let i = 0; i < 12; i++) last = await c.post('/api/bookings', { roomId: 1 }, { headers: { 'x-forwarded-for': `6.6.6.${i}, ${c.ip}` } });
  // proxy cuối cùng (c.ip) là IP tin cậy => các request cùng một IP => bị chặn dù chuỗi đầu thay đổi
  assert.equal(last.status, 429);
});
test('lỗi 500 không lộ stack trace; lỗi validation trả thông báo gọn', async () => {
  const r = await client().post('/api/bookings', { roomId: 1, checkIn: 'x' });
  assert.equal(r.status, 400); assert.ok(!r.text.includes('node_modules') && !r.text.includes(' at '));
});
test('phương thức không hỗ trợ không gây 500', async () => {
  for (const [m, p] of [['PUT', '/api/rooms'], ['DELETE', '/api/bookings'], ['PATCH', '/api/menu'], ['GET', '/api/bookings/cancel']]) assert.ok((await client().req(m, p)).status < 500, m + p);
});
test('cơ sở dữ liệu: ràng buộc chống chồng lịch chặn cả khi chèn thẳng (không phụ thuộc code)', async () => {
  const r = await makeRoom(adm); const a = await book(client(), r, { offset: 28, nights: 3 });
  await assert.rejects(db.query(`INSERT INTO bookings (code,room_id,check_in,check_out,guests,guest_name,phone,total_price) VALUES ('RAW1',$1,$2,$3,1,'x','0900000009',1)`, [r.id, a.ci, a.co]), /no_overlap|exclusion/i);
  await assert.rejects(db.query(`INSERT INTO bookings (code,room_id,check_in,check_out,guests,guest_name,phone,total_price) VALUES ('RAW2',$1,$2,$3,1,'x','0900000009',1)`, [r.id, a.co, a.ci]));
});
test('dữ liệu: mã đặt phòng duy nhất; không có SĐT chưa chuẩn hóa trong DB', async () => {
  assert.equal((await db.query(`SELECT count(*)::int n FROM (SELECT code FROM bookings GROUP BY code HAVING count(*)>1) x`)).rows[0].n, 0);
  assert.equal((await db.query(`SELECT count(*)::int n FROM bookings WHERE phone ~ '[^0-9+]' OR phone ~ '^\\+84[0-9]{9}$'`)).rows[0].n, 0);
});
test('tính toàn vẹn sau toàn bộ test: không đơn đã hủy còn đánh dấu thanh toán, không refund mồ côi', async () => {
  assert.equal((await db.query(`SELECT count(*)::int n FROM bookings WHERE status='cancelled' AND paid_at IS NOT NULL`)).rows[0].n, 0);
  assert.equal((await db.query(`SELECT count(*)::int n FROM refunds f JOIN bookings b ON b.id=f.booking_id WHERE f.status='approved' AND b.status<>'cancelled'`)).rows[0].n, 0);
  assert.equal((await db.query(`SELECT count(*)::int n FROM bookings WHERE check_out<=check_in`)).rows[0].n, 0);
  assert.equal((await db.query(`SELECT count(*)::int n FROM drink_orders o JOIN bookings b ON b.id=o.booking_id WHERE b.status='cancelled' AND o.status='new'`)).rows[0].n, 0);
});
test('ký tự NUL (\\u0000) trong mọi đầu vào bị từ chối 400 thay vì lỗi 500 của Postgres', async () => {
  const c = client(); const v = '\u0000';
  const rs = [await c.get('/api/rooms/' + encodeURIComponent(v)), await c.get('/api/rooms?location=' + encodeURIComponent(v)), await c.post('/api/bookings/lookup', { code: v, phone: v }),
    await c.post('/api/orders', { code: v, phone: v, items: [{ id: 1, qty: 1 }] }), await c.post('/api/chat/start', { name: 'a' + v + 'b', phone: '0900000000' }),
    await c.post('/api/admin/login', { username: v, password: 'x' }), await adm.get('/api/admin/bookings?q=' + encodeURIComponent(v)),
    await c.post('/api/bookings/cancel', { code: 'OWL1', phone: '0900000000', reason: 'a' + v })];
  for (const r of rs) assert.equal(r.status, 400, r.text);
});
test('JSON quá lớn: 413 với thông báo đúng ngữ cảnh (không nhắc “ảnh”)', async () => {
  const r = await client().post('/api/bookings', { note: 'x'.repeat(60000) });
  assert.equal(r.status, 413); assert.ok(!/ảnh/i.test(r.body.error), r.body.error);
});
