import test from 'node:test';
import assert from 'node:assert/strict';
import { nameKey } from '../../src/chat.js';

test('nameKey: không phân biệt hoa/thường và khoảng trắng thừa', () => {
  assert.equal(nameKey('  Nguyễn   Văn  A '), 'nguyễn văn a');
  assert.equal(nameKey('NGUYỄN VĂN A'), nameKey('nguyễn văn a'));
});
test('nameKey: chuẩn hóa Unicode NFC/NFD về cùng một khóa', () => {
  const nfd = 'Nguyễn'; // ễ dạng tổ hợp
  assert.equal(nameKey(nfd), nameKey('Nguyễn'));
});
test('nameKey: tên khác dấu là người khác', () => {
  assert.notEqual(nameKey('Son'), nameKey('Sơn'));
});
test('nameKey: xử lý tab / xuống dòng', () => {
  assert.equal(nameKey('An\t\nBình'), 'an bình');
});
