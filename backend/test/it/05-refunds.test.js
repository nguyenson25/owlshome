import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeStaff, makeRoom, book, bookingId, db } from '../helpers.js';

let adm, st, room, nth = 0;
test.before(async () => { adm = await admin(); st = await makeStaff(adm); room = await makeRoom(adm); });
// đơn đã thanh toán, cách nhau 3 ngày
const paid = async (o = {}) => {
  const b = await book(client(), room, { offset: 3 + 3 * nth++ + 20, nights: 2, ...o });
  assert.equal(b.status, 201, b.text);
  const id = await bookingId(b.body.code);
  await adm.patch(`/api/admin/bookings/${id}/payment`, { paid: true });
  return { ...b, id, total: b.body.totalPrice };
};
const reqRefund = (who, id, body) => who.post(`/api/admin/bookings/${id}/refund`, body);
const decide = (id, body) => adm.patch(`/api/admin/refunds/${id}`, body);
const refundOf = async (bid) => (await db.query('SELECT * FROM refunds WHERE booking_id=$1 ORDER BY id DESC LIMIT 1', [bid])).rows[0];
const bk = async (id) => (await db.query('SELECT status, paid_at, cancel_reason FROM bookings WHERE id=$1', [id])).rows[0];

test('nhân viên gửi yêu cầu: đơn giữ nguyên, tạo refund requested, admin nhận thông báo', async () => {
  const x = await paid();
  const r = await reqRefund(st, x.id, { reason: 'Khách đổi kế hoạch' });
  assert.equal(r.status, 201, r.text); assert.equal(r.body.refund.status, 'requested'); assert.equal(r.body.refund.amount, x.total);
  const b = await bk(x.id); assert.equal(b.status, 'pending'); assert.ok(b.paid_at, 'vẫn đã thanh toán');
  const n = (await adm.get('/api/admin/notifications')).body;
  assert.ok(n.unreadRefunds >= 1); assert.ok(n.items.some((i) => i.kind === 'refund' && i.bookingCode === x.body.code));
  const sn = (await st.get('/api/admin/notifications')).body; assert.equal(sn.unreadRefunds, 0, 'nhân viên không thấy loại này');
  assert.ok(!sn.items.some((i) => i.kind === 'refund'));
});
test('yêu cầu trùng 409; thiếu/ngắn lý do 400; đơn chưa thanh toán 400; đơn không tồn tại 404', async () => {
  const x = await paid(); assert.equal((await reqRefund(st, x.id, { reason: 'Lý do rõ ràng' })).status, 201);
  assert.equal((await reqRefund(st, x.id, { reason: 'Gửi lần nữa' })).status, 409);
  assert.equal((await reqRefund(adm, x.id, { reason: 'Admin gửi lần nữa' })).status, 409, 'admin cũng không tạo trùng');
  const y = await paid(); for (const b of [{}, { reason: 'ab' }, { reason: '   ' }]) assert.equal((await reqRefund(st, y.id, b)).status, 400, JSON.stringify(b));
  const u = await book(client(), room, { offset: 300, nights: 1 }); const uid = await bookingId(u.body.code);
  const e = await reqRefund(st, uid, { reason: 'Chưa trả tiền' }); assert.equal(e.status, 400); assert.match(e.body.error, /chưa thanh toán/i);
  assert.equal((await reqRefund(st, 99999999, { reason: 'Không có' })).status, 404);
});
test('admin duyệt: hủy đơn, bỏ dấu thanh toán, ghi số tiền hoàn + ghi chú + người duyệt', async () => {
  const x = await paid(); await reqRefund(st, x.id, { reason: 'Khách ốm' });
  const f = await refundOf(x.id);
  const d = await decide(f.id, { decision: 'approve', amount: Math.floor(x.total / 2), note: 'CK 123456' });
  assert.equal(d.status, 200, d.text); assert.equal(d.body.status, 'approved'); assert.equal(d.body.amount, Math.floor(x.total / 2)); assert.equal(d.body.note, 'CK 123456');
  assert.equal(d.body.decidedBy, adm.user.fullName);
  const b = await bk(x.id); assert.equal(b.status, 'cancelled'); assert.equal(b.paid_at, null); assert.equal(b.cancel_reason, 'staff');
  const l = await client().post('/api/bookings/lookup', { code: x.body.code, phone: x.phone });
  assert.equal(l.body.status, 'cancelled'); assert.equal(l.body.refund.status, 'approved'); assert.equal(l.body.refund.amount, Math.floor(x.total / 2));
});
test('duyệt mặc định hoàn đủ tổng tiền; số tiền = 0 hợp lệ; > tổng bị chặn và rollback', async () => {
  const a = await paid(); await reqRefund(st, a.id, { reason: 'Hủy đủ' });
  const fa = await refundOf(a.id); const d = await decide(fa.id, { decision: 'approve' }); assert.equal(d.body.amount, a.total);
  const z = await paid(); await reqRefund(st, z.id, { reason: 'Không hoàn' }); const fz = await refundOf(z.id);
  assert.equal((await decide(fz.id, { decision: 'approve', amount: 0 })).body.amount, 0);
  const o = await paid(); await reqRefund(st, o.id, { reason: 'Hoàn quá' }); const fo = await refundOf(o.id);
  for (const amount of [o.total + 1, -1, 1.5]) assert.equal((await decide(fo.id, { decision: 'approve', amount })).status, 400, 'amount ' + amount);
  const after = await refundOf(o.id); assert.equal(after.status, 'requested', 'vẫn chờ duyệt');
  assert.equal((await bk(o.id)).status, 'pending', 'đơn không bị hủy dở dang');
});
test('admin từ chối: bắt buộc lý do; đơn giữ nguyên; có thể yêu cầu lại sau khi bị từ chối', async () => {
  const x = await paid(); await reqRefund(st, x.id, { reason: 'Xin hoàn' }); const f = await refundOf(x.id);
  assert.equal((await decide(f.id, { decision: 'reject' })).status, 400);
  assert.equal((await decide(f.id, { decision: 'reject', note: 'ab' })).status, 400);
  const r = await decide(f.id, { decision: 'reject', note: 'Quá hạn hoàn tiền' }); assert.equal(r.status, 200); assert.equal(r.body.status, 'rejected');
  const b = await bk(x.id); assert.equal(b.status, 'pending'); assert.ok(b.paid_at);
  assert.equal((await reqRefund(st, x.id, { reason: 'Xin lại lần nữa' })).status, 201);
});
test('xử lý lại yêu cầu đã duyệt/từ chối => 409; id sai 404; decision sai 400', async () => {
  const x = await paid(); await reqRefund(st, x.id, { reason: 'Xin hoàn' }); const f = await refundOf(x.id);
  await decide(f.id, { decision: 'approve' });
  assert.equal((await decide(f.id, { decision: 'approve' })).status, 409);
  assert.equal((await decide(f.id, { decision: 'reject', note: 'Từ chối muộn' })).status, 409);
  assert.equal((await decide(99999999, { decision: 'approve' })).status, 404);
  assert.equal((await decide(f.id, { decision: 'maybe' })).status, 400);
});
test('duyệt đồng thời: chỉ một lần thành công, không hoàn hai lần', async () => {
  const x = await paid(); await reqRefund(st, x.id, { reason: 'Song song' }); const f = await refundOf(x.id);
  const res = await Promise.all(Array.from({ length: 6 }, () => decide(f.id, { decision: 'approve' })));
  const s = res.map((r) => r.status).sort();
  assert.equal(s.filter((v) => v === 200).length, 1, s.join()); assert.ok(s.every((v) => v === 200 || v === 409), s.join());
  assert.equal((await db.query('SELECT count(*)::int n FROM refunds WHERE booking_id=$1 AND status=$2', [x.id, 'approved'])).rows[0].n, 1);
});
test('admin tự hủy đơn đã thanh toán: duyệt luôn, vẫn lưu lịch sử hoàn tiền', async () => {
  const x = await paid();
  const r = await reqRefund(adm, x.id, { reason: 'Phòng hỏng', amount: x.total - 1000, note: 'CK ngay' });
  assert.equal(r.status, 201, r.text); assert.equal(r.body.status, 'cancelled'); assert.equal(r.body.refund.status, 'approved'); assert.equal(r.body.refund.amount, x.total - 1000);
  assert.equal((await bk(x.id)).paid_at, null);
  const f = await refundOf(x.id); assert.equal(f.reason, 'Phòng hỏng'); assert.equal(f.decided_by, adm.user.id);
  assert.equal((await reqRefund(adm, x.id, { reason: 'Hủy lần hai' })).status, 400, 'đơn đã hủy');
  const y = await paid(); assert.equal((await reqRefund(adm, y.id, { reason: 'Quá tiền', amount: y.total + 1 })).status, 400);
  assert.equal((await refundOf(y.id)), undefined, 'không để lại bản ghi dở dang');
  assert.equal((await bk(y.id)).status, 'pending');
});
test('đơn có yêu cầu đang chờ: không bỏ dấu thanh toán, không hủy trực tiếp', async () => {
  const x = await paid(); await reqRefund(st, x.id, { reason: 'Chờ duyệt' });
  const u = await adm.patch(`/api/admin/bookings/${x.id}/payment`, { paid: false }); assert.equal(u.status, 400);
  assert.equal((await adm.patch(`/api/admin/bookings/${x.id}/status`, { status: 'cancelled' })).status, 400);
});
test('khách hủy đơn đã thanh toán: 202 yêu cầu; cần lý do; không trùng; admin duyệt => huỷ với cancelReason=guest', async () => {
  const x = await paid(); const c = client(); const body = { code: x.body.code, phone: x.phone };
  assert.equal((await c.post('/api/bookings/cancel', body)).status, 400, 'thiếu lý do');
  assert.equal((await c.post('/api/bookings/cancel', { ...body, reason: 'a' })).status, 400);
  const r = await c.post('/api/bookings/cancel', { ...body, reason: 'Gia đình có việc đột xuất' });
  assert.equal(r.status, 202, r.text); assert.equal(r.body.requested, true); assert.equal(r.body.refund.status, 'requested');
  assert.equal((await bk(x.id)).status, 'pending', 'chưa hủy cho tới khi admin duyệt');
  assert.equal((await c.post('/api/bookings/cancel', { ...body, reason: 'Gửi lại lần nữa' })).status, 400);
  const lk = await c.post('/api/bookings/lookup', body); assert.equal(lk.body.refund.status, 'requested');
  const list = await adm.get('/api/admin/refunds?status=requested'); const it = list.body.items.find((i) => i.bookingCode === x.body.code);
  assert.ok(it && it.byGuest && it.requestedBy === 'Khách hàng' && it.reason === 'Gia đình có việc đột xuất');
  await decide(it.id, { decision: 'approve', note: 'Đã CK' });
  const b = await bk(x.id); assert.equal(b.status, 'cancelled'); assert.equal(b.cancel_reason, 'guest');
  assert.equal((await c.post('/api/bookings/cancel', body)).status, 400, 'đã hủy');
});
test('duyệt hoàn tiền tự hủy đồ uống mới; đồ uống đang pha/đã giao giữ nguyên', async () => {
  const x = await paid({ offset: 0, nights: 1 }); // nhận phòng hôm nay
  await adm.patch(`/api/admin/bookings/${x.id}/status`, { status: 'confirmed' });
  const menu = (await client().get('/api/menu')).body; const c = client();
  const mkOrder = async () => (await c.post('/api/orders', { code: x.body.code, phone: x.phone, items: [{ id: menu[0].id, qty: 1 }] })).body.code;
  const [o1, o2] = [await mkOrder(), await mkOrder()];
  await db.query(`UPDATE drink_orders SET status='preparing' WHERE code=$1`, [o2]);
  await reqRefund(st, x.id, { reason: 'Hủy cả đồ uống' }); await decide((await refundOf(x.id)).id, { decision: 'approve' });
  const rows = Object.fromEntries((await db.query('SELECT code,status FROM drink_orders WHERE booking_id=$1', [x.id])).rows.map((r) => [r.code, r.status]));
  assert.equal(rows[o1], 'cancelled'); assert.equal(rows[o2], 'preparing');
});
test('trang Hoàn tiền: phân trang, đếm theo trạng thái, yêu cầu chờ xếp trước', async () => {
  const r = await adm.get('/api/admin/refunds?pageSize=5'); assert.equal(r.status, 200);
  const c = r.body.counts; assert.equal(c.all, c.requested + c.approved + c.rejected);
  assert.ok(r.body.items.length <= 5);
  const st1 = r.body.items.map((i) => i.status === 'requested'); assert.deepEqual(st1, [...st1].sort((a, b) => b - a), 'requested trước');
  for (const s of ['requested', 'approved', 'rejected']) assert.ok((await adm.get('/api/admin/refunds?status=' + s)).body.items.every((i) => i.status === s));
  assert.equal((await adm.get('/api/admin/refunds?status=xyz')).status, 400);
});
