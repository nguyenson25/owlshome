import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth, popFlash } from './auth.jsx';

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [flash] = useState(popFlash);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/admin" replace />;

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await login(username, password); nav('/admin'); }
    catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return (
    <div className="admin-login">
      <form className="card" onSubmit={submit}>
        <img src="/images/logo.png" alt="Owl’s Night" className="admin-login__logo" />
        <h1 style={{ fontSize: 28 }}>Đăng nhập quản trị</h1>
        <label>Tên đăng nhập<input autoFocus required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <label>Mật khẩu<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {flash && <p className="notice notice--warn">{flash}</p>}
        {err && <p className="notice notice--danger">{err}</p>}
        <button className="ui-button ui-button--primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
      </form>
    </div>
  );
}
