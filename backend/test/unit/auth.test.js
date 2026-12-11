import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { hashPassword, checkPassword, sign, requireRole, TOKEN_TTL } from '../../src/auth.js';

test('hashPassword/checkPassword: đúng và sai', async () => {
  const h = await hashPassword('Mat-khau-1');
  assert.notEqual(h, 'Mat-khau-1');
  assert.ok(h.startsWith('$2'));
  assert.equal(await checkPassword('Mat-khau-1', h), true);
  assert.equal(await checkPassword('mat-khau-1', h), false);
  assert.notEqual(await hashPassword('Mat-khau-1'), h, 'mỗi lần băm có salt khác nhau');
});
test('sign: payload có sub + token_version và hết hạn', () => {
  const t = sign({ id: 7, token_version: 3 });
  const p = jwt.verify(t, process.env.JWT_SECRET);
  assert.equal(p.sub, 7); assert.equal(p.tv, 3);
  assert.equal(p.exp - p.iat, 4 * 3600); assert.equal(TOKEN_TTL, '4h');
});
test('sign: token ký sai secret bị từ chối', () => {
  const t = jwt.sign({ sub: 1, tv: 0 }, 'another-secret-another-secret');
  assert.throws(() => jwt.verify(t, process.env.JWT_SECRET));
});
test('requireRole: cho đúng quyền, chặn sai quyền', () => {
  const mw = requireRole('admin');
  let st = 0, ok = false;
  const res = { status(s) { st = s; return this; }, json() {} };
  mw({ user: { role: 'staff' } }, res, () => { ok = true; });
  assert.equal(st, 403); assert.equal(ok, false);
  mw({ user: { role: 'admin' } }, res, () => { ok = true; });
  assert.equal(ok, true);
});
