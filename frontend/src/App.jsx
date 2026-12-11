import { Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import Home from './pages/Home.jsx';
import Stays from './pages/Stays.jsx';
import RoomDetail from './pages/RoomDetail.jsx';
import Lookup from './pages/Lookup.jsx';
import Info from './pages/Info.jsx';
import Menu from './pages/Menu.jsx';
import Services from './pages/Services.jsx';
import AdminApp from './admin/AdminApp.jsx';
import ChatWidget from './components/ChatWidget.jsx';
import HeaderSearch from './components/HeaderSearch.jsx';

const TABS = [
  { to: '/', icon: '🌍', label: 'Tất cả', active: (p) => p === '/' },
  { to: '/stays', icon: '🏡', label: 'Nơi lưu trú', active: (p) => p.startsWith('/stays') },
  { to: '/services', icon: '🛎️', label: 'Dịch vụ', active: (p) => p.startsWith('/services') },
];

function useCompact() {
  const [scrolled, setScrolled] = useState(false);
  const [small, setSmall] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    const mq = window.matchMedia('(max-width: 760px)');
    const onMq = () => setSmall(mq.matches);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    mq.addEventListener('change', onMq);
    return () => { window.removeEventListener('scroll', onScroll); mq.removeEventListener('change', onMq); };
  }, []);
  return scrolled || small;
}

function UserMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="hdr-menu-wrap" ref={ref}>
      <button className="hdr-circle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
      </button>
      {open && (
        <div className="hdr-menu">
          <Link to="/booking/lookup"><strong>Tra cứu đặt phòng</strong></Link>
          <Link to="/services/drinks">Đặt đồ uống</Link>
          <hr />
          <Link to="/about">Về chúng tôi</Link>
          <Link to="/privacy">Quyền riêng tư</Link>
          <hr />
          <Link to="/admin">Đăng nhập quản trị</Link>
        </div>
      )}
    </div>
  );
}

function Header() {
  const { pathname } = useLocation();
  const compact = useCompact();
  return (
    <div className="site-header-wrap">
      <header className={'site-header' + (compact ? ' is-compact' : '')}>
        <div className="site-header--inner">
          <Link to="/" className="brand"><img src="/images/logo.png" alt="Owl’s Night" /></Link>
          {compact ? <HeaderSearch mode="pill" /> : (
            <nav className="hdr-tabs">
              {TABS.map((t) => (
                <Link key={t.to} to={t.to} className={'hdr-tab' + (t.active(pathname) ? ' is-active' : '')}>
                  <span className="ico" aria-hidden="true">{t.icon}</span>{t.label}
                </Link>
              ))}
            </nav>
          )}
          <div className="hdr-right">
            <Link to="/booking/lookup" className="hdr-link">Tra cứu đặt phòng</Link>
            <Link to="/booking/lookup" className="hdr-circle hdr-profile" aria-label="Đặt phòng của tôi">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>
            </Link>
            <UserMenu />
          </div>
        </div>
        {!compact && <div className="hdr-search"><HeaderSearch mode="bar" /></div>}
      </header>
    </div>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <h4>Owl’s Night</h4>
          <Link to="/about">Về chúng tôi</Link>
          <Link to="/stays">Tất cả chỗ nghỉ</Link>
          <Link to="/services">Dịch vụ</Link>
          <Link to="/services/drinks">Đặt đồ uống</Link>
        </div>
        <div>
          <h4>Hỗ trợ</h4>
          <Link to="/booking/lookup">Tra cứu đặt phòng</Link>
          <Link to="/about">Thông tin lưu trú</Link>
        </div>
        <div>
          <h4>Pháp lý</h4>
          <Link to="/privacy">Quyền riêng tư</Link>
        </div>
      </div>
      <div className="container footer-copy">© {new Date().getFullYear()} Owl’s Night Homestay · Nhận phòng 14:00 · Trả phòng 12:00</div>
    </footer>
  );
}

export default function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => {
    const base = 'Owl’s Night Homestay';
    const t = { '/stays': 'Nơi lưu trú', '/services': 'Dịch vụ', '/services/drinks': 'Đặt đồ uống', '/booking/lookup': 'Tra cứu đặt phòng', '/about': 'Về chúng tôi', '/privacy': 'Quyền riêng tư' }[pathname];
    if (!pathname.startsWith('/admin') && !pathname.startsWith('/stays/')) document.title = t ? `${t} · ${base}` : base;
  }, [pathname]);
  if (pathname.startsWith('/admin')) return <AdminApp />;
  return (
    <div className="pub">
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/stays" element={<Stays />} />
          <Route path="/stays/:slug" element={<RoomDetail />} />
          <Route path="/services" element={<Services />} />
          <Route path="/services/drinks" element={<Menu />} />
          <Route path="/menu" element={<Navigate to="/services/drinks" replace />} />
          <Route path="/booking/lookup" element={<Lookup />} />
          <Route path="/about" element={<Info kind="about" />} />
          <Route path="/privacy" element={<Info kind="privacy" />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
      <ChatWidget />
    </div>
  );
}

function NotFound() {
  return (
    <div className="container page narrow center">
      <p className="eyebrow">404 · Không tìm thấy trang</p>
      <h1>Có vẻ bạn đi lạc một chút.</h1>
      <p className="muted">Đường dẫn này không tồn tại hoặc đã được thay đổi.</p>
      <Link to="/" className="ui-button ui-button--primary">Về trang chủ</Link>
    </div>
  );
}
