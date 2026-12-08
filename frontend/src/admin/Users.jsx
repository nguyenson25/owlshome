import { useEffect, useState } from 'react';
import { aapi, fmtDateTime, ROLE } from './adminApi.js';
import { useAuth } from './auth.jsx';

export default function Users() {
  const { user: me } = useAuth();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [f, setF] = useState({ username: '', fullName: '', password: '', role: 'staff' });
  const [msg, setMsg] = useState('');
  const load = () => aapi.users().then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const run = async (fn, ok) => {
    setErr(''); setMsg('');
    try { await fn(); if (ok) setMsg(ok); await load(); } catch (e) { setErr(e.message); }
  };
  const create = (e) => {
    e.preventDefault();
    run(async () => { await aapi.createUser(f); setF({ username: '', fullName: '', password: '', role: 'staff' }); }, 'Đã tạo tài khoản.');
  };
  const resetPw = (u) => {
    const p = prompt(`Mật khẩu mới cho ${u.username} (tối thiểu 8 ký tự):`);
    if (p) run(() => aapi.updateUser(u.id, { password: p }), `Đã đặt lại mật khẩu cho ${u.username}.`);
  };
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <div className="admin-head"><h1>Tài khoản admin &amp; nhân viên</h1></div>
      <form className="card form-grid" onSubmit={create}>
        <h2 style={{ gridColumn: '1/-1', margin: 0 }}>Tạo tài khoản mới</h2>
        <label>Tên đăng nhập<input required value={f.username} onChange={up('username')} autoComplete="off" /></label>
        <label>Họ tên<input required value={f.fullName} onChange={up('fullName')} /></label>
        <label>Mật khẩu<input type="password" required minLength={8} value={f.password} onChange={up('password')} autoComplete="new-password" /></label>
        <label>Vai trò
          <select value={f.role} onChange={up('role')}>
            <option value="staff">Nhân viên (xem, xác nhận, hủy đặt phòng)</option>
            <option value="admin">Admin (toàn quyền)</option>
          </select>
        </label>
        <div style={{ gridColumn: '1/-1' }}><button className="ui-button ui-button--primary">Tạo tài khoản</button></div>
      </form>
      {err && <p className="notice notice--danger" style={{ marginTop: 16 }}>{err}</p>}
      {msg && <p className="notice notice--ok" style={{ marginTop: 16 }}>{msg}</p>}
      <div className="table-wrap" style={{ marginTop: 24 }}>
        <table className="table">
          <thead><tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th><th>Trạng thái</th><th>Ngày tạo</th><th>Thao tác</th></tr></thead>
          <tbody>
            {!rows && <tr><td colSpan="6" className="muted">Đang tải…</td></tr>}
            {rows?.map((u) => {
              const self = u.id === me.id;
              return (
                <tr key={u.id}>
                  <td><strong>{u.username}</strong>{self && <span className="muted small"> (bạn)</span>}</td>
                  <td>{u.fullName}</td>
                  <td>
                    <select value={u.role} disabled={self}
                      onChange={(e) => run(() => aapi.updateUser(u.id, { role: e.target.value }))}>
                      {Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </td>
                  <td><span className={'badge ' + (u.active ? 'badge--confirmed' : 'badge--cancelled')}>{u.active ? 'Đang hoạt động' : 'Đã khóa'}</span></td>
                  <td className="small">{fmtDateTime(u.createdAt)}</td>
                  <td>
                    <div className="row">
                      <button className="ui-button ui-button--secondary btn-sm" onClick={() => resetPw(u)}>Đặt lại MK</button>
                      {!self && <button className="ui-button ui-button--secondary btn-sm"
                        onClick={() => run(() => aapi.updateUser(u.id, { active: !u.active }))}>{u.active ? 'Khóa' : 'Mở khóa'}</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
