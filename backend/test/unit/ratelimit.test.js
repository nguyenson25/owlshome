import test from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit } from '../../src/ratelimit.js';

const run = (mw, ip) => {
  let status = 200, body, nexted = false;
  mw({ ip }, { status(s) { status = s; return this; }, json(b) { body = b; return this; } }, () => { nexted = true; });
  return { status, body, nexted };
};
test('rateLimit: cho qua đến max rồi chặn 429', () => {
  const mw = rateLimit({ max: 3, windowMs: 60000 });
  for (let i = 0; i < 3; i++) assert.equal(run(mw, '1.1.1.1').nexted, true);
  const r = run(mw, '1.1.1.1');
  assert.equal(r.status, 429); assert.equal(r.nexted, false); assert.ok(r.body.error);
});
test('rateLimit: tách theo IP', () => {
  const mw = rateLimit({ max: 1, windowMs: 60000 });
  assert.equal(run(mw, 'a').nexted, true);
  assert.equal(run(mw, 'a').status, 429);
  assert.equal(run(mw, 'b').nexted, true);
});
test('rateLimit: reset sau khi hết cửa sổ', async () => {
  const mw = rateLimit({ max: 1, windowMs: 80 });
  assert.equal(run(mw, 'x').nexted, true);
  assert.equal(run(mw, 'x').status, 429);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(run(mw, 'x').nexted, true);
});
test('rateLimit: dùng thông báo tùy chỉnh', () => {
  const mw = rateLimit({ max: 1, windowMs: 1000, message: 'xin chờ' });
  run(mw, 'm');
  assert.equal(run(mw, 'm').body.error, 'xin chờ');
});
