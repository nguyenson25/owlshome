import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { client, admin, loginAs, makeStaff, ADMIN, db } from '../helpers.js';

let adm;
test.before(async () => { adm = await admin(); });

test('đăng nhập: đúng / sai mật khẩu / sai user cho cùng thông báo; user không phân biệt hoa thường', async () => {
  const ok = await client().post('/api/admin/login', { username: '  QAADMIN ', password: ADMIN.password });
  assert.equal(ok.status, 200); assert.equal(ok.body.user.role, 'admin');
  assert.ok(!JSON.stringify(ok.body).includes('password'), 'không lộ hash');
  const a = await client().post('/api/admin/login', { username: ADMIN.username, password: 'sai-mat-khau' });
  const b = await client().post('/api/admin/login', { username: 'khong-co-user', password: 'sai-mat-khau' });
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.body.error, b.body.error);
  assert.equal((await client().post('/api/admin/login', {})).status, 400);
  assert.equal((await client().post('/api/admin/login', { username: "admin' --", password: 'x' })).status, 401);
});
test('đăng nhập: khóa sau 10 lần sai theo IP (429), IP khác vẫn vào được', async () => {
  const c = client(); let last;
  for (let i = 0; i < 11; i++) last = await c.post('/api/admin/login', { username: 'nobody', password: 'x' });
  assert.equal(last.status, 429);
  assert.equal((await c.post('/api/admin/login', { username: ADMIN.username, password: ADMIN.password })).status, 429, 'đúng mật khẩu cũng bị khóa');
  assert.equal((await client().post('/api/admin/login', { username: ADMIN.username, password: ADMIN.password })).status, 200);
});
test('API admin: không token / token sai / token ký bằng secret khác / alg=none => 401', async () => {
  const c = client();
  for (const p of ['/api/admin/me', '/api/admin/bookings', '/api/admin/notifications', '/api/admin/chats', '/api/admin/users'])
    assert.equal((await c.get(p, undefined, { token: null })).status, 401, p);
  assert.equal((await c.get('/api/admin/me', undefined, { token: 'abc.def.ghi' })).status, 401);
  const forged = jwt.sign({ sub: 1, tv: 0 }, 'another-secret-another-secret');
  assert.equal((await c.get('/api/admin/me', undefined, { token: forged })).status, 401);
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') + '.' + Buffer.from(JSON.stringify({ sub: 1, tv: 0 })).toString('base64url') + '.';
  assert.equal((await c.get('/api/admin/me', undefined, { token: none })).status, 401);
  const expired = jwt.sign({ sub: 1, tv: 0, exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
  assert.equal((await c.get('/api/admin/me', undefined, { token: expired })).status, 401);
});
test('phản hồi admin không được cache (no-store)', async () => {
  const r = await adm.get('/api/admin/me');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
test('phân quyền: nhân viên bị chặn mọi API chỉ dành cho admin (403)', async () => {
  const st = await makeStaff(adm);
  const forbidden = [['get', '/api/admin/users'], ['post', '/api/admin/users', {}], ['patch', '/api/admin/users/1', {}], ['get', '/api/admin/rooms'], ['post', '/api/admin/rooms', {}],
    ['patch', '/api/admin/rooms/1', {}], ['get', '/api/admin/rooms/1/bookings?from=2026-01-01&to=2026-02-01'], ['get', '/api/admin/menu'], ['post', '/api/admin/menu', {}], ['patch', '/api/admin/menu/1', {}],
    ['get', '/api/admin/refunds'], ['patch', '/api/admin/refunds/1', { decision: 'approve' }]];
  for (const [m, p, b] of forbidden) assert.equal((await st[m](p, b)).status, 403, m + ' ' + p);
  const up = await st.post('/api/admin/uploads', Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(20).fill(0)]), { raw: true, headers: { 'content-type': 'image/jpeg' } });
  assert.equal(up.status, 403);
  for (const p of ['/api/admin/bookings', '/api/admin/orders', '/api/admin/notifications', '/api/admin/chats', '/api/admin/me'])
    assert.equal((await st.get(p)).status, 200, p);
});
test('người dùng: tạo, kiểm tra hợp lệ, trùng tên 409, không lộ password_hash', async () => {
  const mk = (b) => adm.post('/api/admin/users', b);
  const u = 'qa' + Date.now().toString(36);
  const r = await mk({ username: u, password: 'MatKhau123', fullName: 'Nhân Viên A', role: 'staff' });
  assert.equal(r.status, 201); assert.ok(!('passwordHash' in r.body) && !('password_hash' in r.body));
  assert.equal((await mk({ username: u.toUpperCase(), password: 'MatKhau123', fullName: 'Nhân Viên A', role: 'staff' })).status, 409, 'trùng (không phân biệt hoa thường)');
  for (const bad of [{ username: 'ab' }, { username: 'có dấu' }, { username: 'a b c' }, { password: '1234567' }, { fullName: 'A' }, { role: 'superuser' }])
    assert.equal((await mk({ username: u + 'x', password: 'MatKhau123', fullName: 'Nhân Viên', role: 'staff', ...bad })).status, 400, JSON.stringify(bad));
  const list = await adm.get('/api/admin/users');
  assert.ok(list.body.every((x) => !('passwordHash' in x) && !('password_hash' in x)));
});
test('khóa tài khoản có hiệu lực ngay với token đang dùng; mở khóa dùng lại được', async () => {
  const st = await makeStaff(adm);
  assert.equal((await st.get('/api/admin/me')).status, 200);
  assert.equal((await adm.patch('/api/admin/users/' + st.user.id, { active: false })).status, 200);
  assert.equal((await st.get('/api/admin/me')).status, 401);
  assert.equal((await client().post('/api/admin/login', { username: st.username, password: st.password })).status, 401, 'không đăng nhập được khi bị khóa');
  await adm.patch('/api/admin/users/' + st.user.id, { active: true });
  assert.equal((await loginAs(st.username, st.password)).user.role, 'staff');
});
test('đổi quyền có hiệu lực ngay (staff -> admin)', async () => {
  const st = await makeStaff(adm);
  assert.equal((await st.get('/api/admin/users')).status, 403);
  await adm.patch('/api/admin/users/' + st.user.id, { role: 'admin' });
  assert.equal((await st.get('/api/admin/users')).status, 200);
});
test('admin không tự hạ quyền / tự khóa mình', async () => {
  const a2 = await makeStaff(adm, 'admin');
  assert.equal((await a2.patch('/api/admin/users/' + a2.user.id, { role: 'staff' })).status, 400);
  assert.equal((await a2.patch('/api/admin/users/' + a2.user.id, { active: false })).status, 400);
  assert.equal((await a2.patch('/api/admin/users/99999999', { fullName: 'Ai Đó' })).status, 404);
  assert.equal((await a2.patch('/api/admin/users/' + a2.user.id, {})).status, 400);
});
test('đổi mật khẩu: sai mật khẩu cũ 400, mật khẩu mới ngắn 400, token cũ bị vô hiệu, token mới dùng được', async () => {
  const st = await makeStaff(adm); const old = st.token;
  assert.equal((await st.post('/api/admin/change-password', { current: 'sai-roi', next: 'MatKhauMoi123' })).status, 400);
  assert.equal((await st.post('/api/admin/change-password', { current: st.password, next: '123' })).status, 400);
  const r = await st.post('/api/admin/change-password', { current: st.password, next: 'MatKhauMoi123' });
  assert.equal(r.status, 200);
  assert.equal((await st.get('/api/admin/me', undefined, { token: old })).status, 401, 'token cũ');
  assert.equal((await st.get('/api/admin/me', undefined, { token: r.body.token })).status, 200, 'token mới');
  assert.equal((await client().post('/api/admin/login', { username: st.username, password: st.password })).status, 401, 'mật khẩu cũ');
  assert.equal((await client().post('/api/admin/login', { username: st.username, password: 'MatKhauMoi123' })).status, 200);
});
test('admin đặt lại mật khẩu cho nhân viên => token cũ của họ bị vô hiệu', async () => {
  const st = await makeStaff(adm);
  assert.equal((await adm.patch('/api/admin/users/' + st.user.id, { password: 'DatLaiMoi123' })).status, 200);
  assert.equal((await st.get('/api/admin/me')).status, 401);
  assert.equal((await client().post('/api/admin/login', { username: st.username, password: 'DatLaiMoi123' })).status, 200);
});
test('đăng xuất mọi thiết bị: mọi token của tài khoản bị vô hiệu', async () => {
  const st = await makeStaff(adm); const second = await loginAs(st.username, st.password);
  assert.equal((await st.post('/api/admin/logout-all')).status, 200);
  assert.equal((await st.get('/api/admin/me')).status, 401); assert.equal((await second.get('/api/admin/me')).status, 401);
});
test('mật khẩu lưu dạng băm bcrypt, không lưu rõ', async () => {
  const h = (await db.query('SELECT password_hash FROM users WHERE username=$1', [ADMIN.username])).rows[0].password_hash;
  assert.ok(h.startsWith('$2') && !h.includes(ADMIN.password));
});
