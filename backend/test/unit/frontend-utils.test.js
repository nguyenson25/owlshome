import test from 'node:test';
import assert from 'node:assert/strict';
import { vnd, fmtDate, iso, addDays, todayStr } from '/frontend/src/api.js';
import { fmtDateTime, STATUS, ORDER_STATUS, OCCUPANCY, ROLE } from '/frontend/src/admin/adminApi.js';

test('addDays: qua tháng, năm, năm nhuận, số âm', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-05-10', 0), '2026-05-10');
  assert.equal(addDays('2026-01-01', 365), '2027-01-01');
});
test('iso: định dạng YYYY-MM-DD', () => assert.equal(iso(new Date('2026-07-04T10:00:00Z')), '2026-07-04'));
test('vnd: có dấu chấm ngăn cách và ký hiệu ₫', () => {
  assert.equal(vnd(0), '0₫'); assert.equal(vnd(850000), '850.000₫'); assert.equal(vnd(1650000), '1.650.000₫');
});
test('fmtDate: dd/mm/yyyy và chuỗi rỗng', () => {
  assert.match(fmtDate('2026-03-05'), /^0?5\/0?3\/2026$/); assert.equal(fmtDate(''), ''); assert.equal(fmtDate(null), '');
});
test('todayStr: hợp lệ và khớp ngày cục bộ', () => {
  assert.match(todayStr(), /^\d{4}-\d{2}-\d{2}$/);
  const d = new Date(); const l = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  assert.equal(todayStr(), l);
});
test('fmtDateTime: rỗng an toàn, có giá trị thì chứa năm', () => {
  assert.equal(fmtDateTime(null), ''); assert.match(fmtDateTime('2026-07-04T10:00:00Z'), /2026/);
});
test('nhãn trạng thái đầy đủ tiếng Việt', () => {
  assert.deepEqual(Object.keys(STATUS), ['pending', 'confirmed', 'cancelled']);
  assert.deepEqual(Object.keys(ORDER_STATUS), ['new', 'preparing', 'delivered', 'cancelled']);
  assert.ok(OCCUPANCY.free && OCCUPANCY.booked && OCCUPANCY.paid && ROLE.admin && ROLE.staff);
});
