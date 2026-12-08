import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { aapi, token } from './adminApi.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

const IDLE_MS = 30 * 60 * 1000;           // tự đăng xuất sau 30 phút không thao tác
const LAST = 'owls_admin_last';
const MSG = 'owls_admin_msg';
const lastActive = () => Number(localStorage.getItem(LAST) || 0);
const touch = () => localStorage.setItem(LAST, String(Date.now()));
export const popFlash = () => { const m = sessionStorage.getItem(MSG); sessionStorage.removeItem(MSG); return m; };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!token.get());
  const throttle = useRef(0);

  useEffect(() => {
    if (token.get() && Date.now() - lastActive() > IDLE_MS) {
      token.clear(); sessionStorage.setItem(MSG, 'Phiên đăng nhập đã hết hạn do không thao tác.'); setLoading(false);
    } else if (token.get()) {
      aapi.me().then((u) => { touch(); setUser(u); }).catch(() => token.clear()).finally(() => setLoading(false));
    }
    const out = () => setUser(null);
    window.addEventListener('admin-logout', out);
    return () => window.removeEventListener('admin-logout', out);
  }, []);

  // theo dõi thao tác (dùng chung giữa các tab qua localStorage)
  useEffect(() => {
    if (!user) return;
    const act = () => { if (Date.now() - throttle.current > 10000) { throttle.current = Date.now(); touch(); } };
    const evs = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, act, { passive: true }));
    const timer = setInterval(() => {
      if (Date.now() - lastActive() > IDLE_MS) {
        sessionStorage.setItem(MSG, 'Bạn đã bị đăng xuất do không thao tác 30 phút.');
        token.clear(); setUser(null);
      }
    }, 30000);
    return () => { evs.forEach((e) => window.removeEventListener(e, act)); clearInterval(timer); };
  }, [user]);

  const login = async (username, password) => {
    const r = await aapi.login({ username, password });
    token.set(r.token); touch(); setUser(r.user);
  };
  const logout = () => { token.clear(); setUser(null); };
  const logoutAll = async () => { try { await aapi.logoutAll(); } finally { logout(); } };
  return <Ctx.Provider value={{ user, loading, login, logout, logoutAll }}>{children}</Ctx.Provider>;
}
