import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// HOLD_HOURS đọc env lúc import nên kiểm tra bằng tiến trình con
const hours = (v) => {
  const env = { ...process.env }; if (v === undefined) delete env.PENDING_EXPIRE_HOURS; else env.PENDING_EXPIRE_HOURS = v;
  return Number(execFileSync('node', ['--input-type=module', '-e', "import('./src/expiry.js').then(m=>{console.log(m.HOLD_HOURS);process.exit(0)})"], { env }).toString().trim());
};
test('PENDING_EXPIRE_HOURS: mặc định 24', () => assert.equal(hours(undefined), 24));
test('PENDING_EXPIRE_HOURS: số hợp lệ', () => { assert.equal(hours('48'), 48); assert.equal(hours('1'), 1); });
test('PENDING_EXPIRE_HOURS: 0 = tắt', () => assert.equal(hours('0'), 0));
test('PENDING_EXPIRE_HOURS: làm tròn xuống số thập phân', () => assert.equal(hours('12.9'), 12));
test('PENDING_EXPIRE_HOURS: giá trị rác / âm => tắt (không crash SQL)', () => {
  assert.equal(hours('abc'), 0); assert.equal(hours('-5'), 0); assert.equal(hours(''), 0);
});
