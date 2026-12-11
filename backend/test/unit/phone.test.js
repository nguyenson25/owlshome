import test from 'node:test';
import assert from 'node:assert/strict';
import { normPhone } from '../../src/phone.js';

test('normPhone: chuẩn hóa các dạng số điện thoại VN', () => {
  const cases = [
    ['0912345678', '0912345678'],
    ['+84912345678', '0912345678'],
    ['84912345678', '0912345678'],
    ['0912 345 678', '0912345678'],
    ['0912.345.678', '0912345678'],
    ['0912-345-678', '0912345678'],
    ['  +84 912 345 678 ', '0912345678'],
    ['(0912) 345678', '0912345678'],
  ];
  for (const [i, o] of cases) assert.equal(normPhone(i), o, i);
});
test('normPhone: không đổi số quốc tế khác / sai độ dài', () => {
  assert.equal(normPhone('+8491234567'), '+8491234567');   // thiếu 1 chữ số
  assert.equal(normPhone('+1 415 555 0100'), '+14155550100');
  assert.equal(normPhone('849123456789'), '849123456789'); // thừa chữ số
  assert.equal(normPhone(''), '');
});
test('normPhone: nhận kiểu số/null an toàn', () => {
  assert.equal(normPhone(912345678), '912345678');
  assert.equal(normPhone(null), 'null'.replace(/[^\d+]/g, ''));
});
