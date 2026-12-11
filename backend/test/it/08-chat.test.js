import test from 'node:test';
import assert from 'node:assert/strict';
import { client, admin, makeStaff, newPhone, db } from '../helpers.js';

let adm, st;
test.before(async () => { adm = await admin(); st = await makeStaff(adm); });
const start = (c, name, phone) => c.post('/api/chat/start', { name, phone });
const T = (tok) => ({ headers: { 'x-chat-token': tok } });
const guest = async (name = 'Khách Chat', phone = newPhone()) => { const c = client(); const r = await start(c, name, phone); assert.equal(r.status, 200, r.text); return { c, token: r.body.token, name, phone, send: (b) => c.post('/api/chat/messages', { body: b }, T(r.body.token)), list: (after = 0) => c.get('/api/chat/messages?after=' + after, undefined, T(r.body.token)) }; };
const sid = async (token) => (await db.query('SELECT id FROM chat_sessions WHERE token=$1', [token])).rows[0].id;

test('bắt đầu chat: kiểm tra tên + SĐT', async () => {
  for (const b of [{}, { name: '', phone: newPhone() }, { name: 'A' }, { name: 'A', phone: '12' }, { name: 'A', phone: 'abcdefghij' }, { name: 'x'.repeat(61), phone: newPhone() }])
    assert.equal((await client().post('/api/chat/start', b)).status, 400, JSON.stringify(b));
});
test('cùng tên + SĐT (bất kể hoa/thường, khoảng trắng, +84) => cùng một phiên; khác SĐT hoặc khác tên => phiên khác', async () => {
  const phone = newPhone(); const a = await guest('  Nguyễn  Văn   An ', phone);
  const b = await start(client(), 'nguyễn văn an', '+84' + phone.slice(1)); assert.equal(b.body.token, a.token);
  const other = await start(client(), 'Nguyễn Văn An', newPhone()); assert.notEqual(other.body.token, a.token);
  const other2 = await start(client(), 'Nguyễn Văn Ân', phone); assert.notEqual(other2.body.token, a.token);
  assert.equal((await db.query('SELECT count(*)::int n FROM chat_sessions WHERE phone=$1', [phone])).rows[0].n, 2);
});
test('đồng thời 10 lần bắt đầu cùng tên + SĐT => đúng 1 phiên', async () => {
  const phone = newPhone(); const res = await Promise.all(Array.from({ length: 10 }, () => start(client(), 'Song Song', phone)));
  assert.equal(new Set(res.map((r) => r.body.token)).size, 1); assert.ok(res.every((r) => r.status === 200));
});
test('gửi/nhận: khách ↔ nhân viên, thứ tự, tải gia tăng bằng after, trim nội dung', async () => {
  const g = await guest(); const id = await sid(g.token);
  const m1 = await g.send('  Xin chào  '); assert.equal(m1.status, 201); assert.equal(m1.body.body, 'Xin chào'); assert.equal(m1.body.sender, 'guest');
  const reply = await st.post(`/api/admin/chats/${id}/messages`, { body: 'Dạ em nghe ạ' }); assert.equal(reply.status, 201); assert.equal(reply.body.staff, st.user.fullName);
  const all = await g.list(); assert.deepEqual(all.body.messages.map((m) => m.sender), ['guest', 'admin']); assert.equal(all.body.messages[1].staff, st.user.fullName);
  assert.equal((await g.list(m1.body.id)).body.messages.length, 1);
  assert.equal((await g.list(reply.body.id)).body.messages.length, 0);
  assert.equal((await g.send('   ')).status, 400); assert.equal((await g.send('x'.repeat(1001))).status, 400); assert.equal((await g.send('x'.repeat(1000))).status, 201);
});
test('nội dung được lưu nguyên văn dạng text (XSS không bị thực thi ở API; client render text)', async () => {
  const g = await guest(); const payload = '<img src=x onerror=alert(1)> & "quote"';
  const m = await g.send(payload); assert.equal(m.body.body, payload);
  assert.match((await g.list()).headers.get('content-type'), /application\/json/);
});
test('cách ly: token của phiên A không đọc/ghi được phiên B; token sai/thiếu', async () => {
  const a = await guest('Người A'); const b = await guest('Người B'); await a.send('bí mật của A');
  assert.ok(!(await b.list()).body.messages.some((m) => m.body === 'bí mật của A'));
  assert.equal((await client().get('/api/chat/messages', undefined, T('z'.repeat(48)))).status, 401, 'định dạng sai');
  assert.equal((await client().get('/api/chat/messages', undefined, T('a'.repeat(48)))).status, 410, 'token không tồn tại');
  assert.equal((await client().get('/api/chat/messages')).status, 401);
  assert.equal((await client().get('/api/chat/messages', undefined, T("' OR 1=1 --"))).status, 401);
});
test('chưa đọc: tin khách => admin thấy unread; mở hội thoại => đã đọc; thông báo chuông có unreadChats', async () => {
  const g = await guest('Chưa Đọc QA'); const id = await sid(g.token);
  await g.send('tin 1'); await g.send('tin 2');
  const l = (await adm.get('/api/admin/chats')).body; const it = l.items.find((x) => x.id === id);
  assert.equal(it.unread, 2); assert.equal(it.lastBody, 'tin 2'); assert.equal(it.lastSender, 'guest'); assert.ok(l.unreadSessions >= 1);
  assert.ok((await st.get('/api/admin/notifications')).body.unreadChats >= 1);
  const m = await adm.get(`/api/admin/chats/${id}/messages`); assert.equal(m.body.messages.length, 2); assert.equal(m.body.session.name, 'Chưa Đọc QA');
  assert.equal((await adm.get('/api/admin/chats')).body.items.find((x) => x.id === id).unread, 0);
  await adm.post(`/api/admin/chats/${id}/messages`, { body: 'ok' }); assert.equal((await adm.get('/api/admin/chats')).body.items.find((x) => x.id === id).unread, 0, 'tin của admin không tính chưa đọc');
});
test('danh sách chat admin: sắp theo tin mới nhất; id lạ 404; gửi rỗng 400', async () => {
  const a = await guest('Cũ'); const b = await guest('Mới'); await a.send('1'); await b.send('2');
  const ids = (await adm.get('/api/admin/chats')).body.items.map((x) => x.id); assert.ok(ids.indexOf(await sid(b.token)) < ids.indexOf(await sid(a.token)));
  assert.equal((await adm.get('/api/admin/chats/99999999/messages')).status, 404);
  assert.equal((await adm.post('/api/admin/chats/99999999/messages', { body: 'x' })).status, 404);
  assert.equal((await adm.post(`/api/admin/chats/${await sid(a.token)}/messages`, { body: ' ' })).status, 400);
  assert.equal((await adm.get('/api/admin/chats/abc/messages')).status, 400);
});
test('hết hạn 48h: kể từ tin nhắn cuối (trượt); gửi tin mới gia hạn lại 48h', async () => {
  const g = await guest(); const id = await sid(g.token);
  const q = async () => (await db.query(`SELECT extract(epoch FROM expires_at-now())/3600 h FROM chat_sessions WHERE id=$1`, [id])).rows[0].h;
  assert.ok(Math.abs((await q()) - 48) < 0.1);
  await db.query(`UPDATE chat_sessions SET expires_at=now()+interval '1 hour' WHERE id=$1`, [id]);
  await g.send('gia hạn'); assert.ok(Math.abs((await q()) - 48) < 0.1, 'gia hạn 48h kể từ tin nhắn');
  await adm.post(`/api/admin/chats/${id}/messages`, { body: 'admin trả lời' }); assert.ok(Math.abs((await q()) - 48) < 0.1);
});
test('hết hạn: 410 cho khách, 404 cho admin; dữ liệu bị xóa sạch; bắt đầu lại = phiên mới trống', async () => {
  const g = await guest('Hết Hạn', newPhone()); const id = await sid(g.token); await g.send('sắp mất');
  await db.query(`UPDATE chat_sessions SET expires_at=now()-interval '1 second' WHERE id=$1`, [id]);
  assert.equal((await g.list()).status, 410); assert.equal((await g.send('còn không')).status, 410);
  assert.equal((await adm.get(`/api/admin/chats/${id}/messages`)).status, 404); assert.equal((await adm.post(`/api/admin/chats/${id}/messages`, { body: 'x' })).status, 404);
  assert.ok(!(await adm.get('/api/admin/chats')).body.items.some((x) => x.id === id), 'ẩn khỏi danh sách');
  const again = await start(client(), g.name, g.phone); assert.notEqual(again.body.token, g.token);
  const l = await client().get('/api/chat/messages', undefined, T(again.body.token)); assert.deepEqual(l.body.messages, []);
  assert.equal((await db.query('SELECT count(*)::int n FROM chat_messages WHERE session_id=$1', [id])).rows[0].n, 0, 'tin nhắn cũ đã xóa (cascade)');
});
test('giới hạn 500 tin/phiên; giới hạn tốc độ gửi theo IP', async () => {
  const g = await guest(); const id = await sid(g.token);
  await db.query(`INSERT INTO chat_messages (session_id,sender,body) SELECT $1,'guest','spam' FROM generate_series(1,500)`, [id]);
  const r = await g.send('tin thứ 501'); assert.equal(r.status, 400); assert.match(r.body.error, /giới hạn/);
  const g2 = await guest(); let last; for (let i = 0; i < 42; i++) last = await g2.send('nhanh ' + i);
  assert.equal(last.status, 429);
});
test('nhân viên và admin đều trả lời được; chuông báo tin chat mới tăng/giảm đúng', async () => {
  const g = await guest(); const id = await sid(g.token);
  const base = (await adm.get('/api/admin/notifications')).body.unreadChats;
  await g.send('hello'); assert.equal((await adm.get('/api/admin/notifications')).body.unreadChats, base + 1);
  await st.get(`/api/admin/chats/${id}/messages`); assert.equal((await adm.get('/api/admin/notifications')).body.unreadChats, base);
});
