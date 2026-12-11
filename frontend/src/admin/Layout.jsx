import { useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Outlet, Link } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { aapi, ROLE, token } from './adminApi.js';
import Bell from './Bell.jsx';

export default function Layout() {
  const { user, loading, logout, logoutAll } = useAuth();
  const [pw, setPw] = useState(false);
  const [chatN, setChatN] = useState(0);
  useEffect(() => {
    const f = (e) => setChatN(e.detail || 0);
    window.addEventListener('chat-unread', f);
    return () => window.removeEventListener('chat-unread', f);
  }, []);
  if (loading) return <div className="container page"><p className="muted">Đang tải…</p></div>;
  if (!user) return <Navigate to="/admin/login" replace />;

  return (
    <div className="admin">
      <header className="admin-bar">
        <Link to="/admin" className="brand"><img src="/images/logo.png" alt="Owl’s Night" /></Link>
        <nav className="admin-nav">
          <NavLink to="/admin" end>Đặt phòng</NavLink>
          <NavLink to="/admin/orders">Đồ uống</NavLink>
          <NavLink to="/admin/chats">Tin nhắn{chatN > 0 && <span className="navdot">{chatN}</span>}</NavLink>
          {user.role === 'admin' && <NavLink to="/admin/refunds">Hoàn tiền</NavLink>}
          {user.role === 'admin' && <NavLink to="/admin/rooms">Phòng</NavLink>}
          {user.role === 'admin' && <NavLink to="/admin/menu">Thực đơn</NavLink>}
          {user.role === 'admin' && <NavLink to="/admin/users">Nhân viên</NavLink>}
        </nav>
        <div className="admin-user">
          <Bell />
          <AccountMenu user={user} onPassword={() => setPw(true)} logout={logout} logoutAll={logoutAll} />
        </div>
      </header>
      <div className="admin-main"><Outlet /></div>
      {pw && <ChangePassword onClose={() => setPw(false)} />}
    </div>
  );
}

function AccountMenu({ user, onPassword, logout, logoutAll }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);
  const run = (fn) => () => { setOpen(false); fn(); };
  return (
    <div className="acct" ref={box}>
      <button className="acct__btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <span className="acct__av">{(user.fullName || user.username || '?').trim().charAt(0).toUpperCase()}</span>
        <span className="acct__name">{user.fullName}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="acct__menu" role="menu">
          <div className="acct__who"><strong>{user.fullName}</strong><span className={'badge badge--role-' + user.role}>{ROLE[user.role]}</span></div>
          <button role="menuitem" onClick={run(onPassword)}>Đổi mật khẩu</button>
          <button role="menuitem" title="Vô hiệu hóa mọi phiên đăng nhập của tài khoản này"
            onClick={run(() => confirm('Đăng xuất khỏi tất cả thiết bị?') && logoutAll())}>Đăng xuất mọi thiết bị</button>
          <hr />
          <button role="menuitem" onClick={run(logout)}>Đăng xuất</button>
        </div>
      )}
    </div>
  );
}

function ChangePassword({ onClose }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try { const r = await aapi.changePassword({ current, next }); token.set(r.token); setMsg({ ok: true, t: 'Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.' }); setCurrent(''); setNext(''); }
    catch (ex) { setMsg({ ok: false, t: ex.message }); }
  };
  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="card modal__box" onSubmit={submit}>
        <h2>Đổi mật khẩu</h2>
        <label>Mật khẩu hiện tại<input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
        <label>Mật khẩu mới (tối thiểu 8 ký tự)<input type="password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} /></label>
        {msg && <p className={'notice ' + (msg.ok ? 'notice--ok' : 'notice--danger')}>{msg.t}</p>}
        <div className="row">
          <button className="ui-button ui-button--primary">Lưu</button>
          <button type="button" className="ui-button ui-button--secondary" onClick={onClose}>Đóng</button>
        </div>
      </form>
    </div>
  );
}
