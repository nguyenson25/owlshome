import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { aapi, fmtDateTime } from './adminApi.js';
import { fmtDate, vnd } from '../api.js';

export default function Bell() {
  const nav = useNavigate();
  const [data, setData] = useState({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState('');
  const prev = useRef(null);
  const prevChat = useRef(null);
  const box = useRef(null);

  const load = () => aapi.notifications().then((d) => {
    if (prev.current !== null && d.unread > prev.current) {
      setToast(`Có ${d.unread - prev.current} thông báo mới (đặt phòng / hủy / đồ uống / hoàn tiền)`);
      setTimeout(() => setToast(''), 6000);
      window.dispatchEvent(new Event('bookings-changed'));
    }
    if (prevChat.current !== null && d.unreadChats > prevChat.current) {
      setToast('Có tin nhắn mới từ khách hàng');
      setTimeout(() => setToast(''), 6000);
    }
    prevChat.current = d.unreadChats;
    window.dispatchEvent(new CustomEvent('chat-unread', { detail: d.unreadChats }));
    window.dispatchEvent(new CustomEvent('refunds-open', { detail: d.openRefunds || 0 }));
    prev.current = d.unread;
    setData(d);
    document.title = ((d.unread + d.unreadChats) ? `(${d.unread + d.unreadChats}) ` : '') + 'Quản trị · Owl’s Night';
  }).catch(() => {});

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const readAll = async () => { await aapi.readNotifications(); prev.current = 0; load(); };

  return (
    <div className="bell" ref={box}>
      <button className="bell__btn" onClick={() => setOpen(!open)} aria-label="Thông báo">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {data.unread > 0 && <span className="bell__count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="bell__panel">
          <div className="bell__head">
            <strong>Thông báo</strong>
            <button className="linkbtn" onClick={readAll} disabled={!data.unread}>Đánh dấu đã đọc</button>
          </div>
          {data.items.length === 0 && <p className="muted small" style={{ padding: 16 }}>Chưa có thông báo nào.</p>}
          {data.items.map((b) => b.kind === 'refund' ? (
            <button key={'r' + b.id} className={'bell__item' + (b.seen ? '' : ' is-unread')}
              onClick={() => { setOpen(false); nav('/admin/refunds'); }}>
              <span>💸 Yêu cầu hoàn tiền <strong>{b.bookingCode}</strong> · {vnd(b.amount)}</span>
              <span className="muted small">{b.guestName} · {b.requestedBy || ''} · {b.reason}</span>
              <span className="muted small">{fmtDateTime(b.createdAt)}</span>
            </button>
          ) : b.kind === 'order' ? (
            <button key={'o' + b.id} className={'bell__item' + (b.seen ? '' : ' is-unread')}
              onClick={() => { setOpen(false); nav('/admin/orders?q=' + b.code); }}>
              <span>☕ <strong>{b.roomName}</strong> đặt đồ uống · {b.items.reduce((s, i) => s + i.qty, 0)} món</span>
              <span className="muted small">{b.guestName} · {b.code}</span>
              <span className="muted small">{fmtDateTime(b.createdAt)}</span>
            </button>
          ) : b.status === 'cancelled' && b.cancelReason === 'guest' ? (
            <button key={'b' + b.id} className={'bell__item' + (b.seen ? '' : ' is-unread')}
              onClick={() => { setOpen(false); nav('/admin/bookings?q=' + b.code); }}>
              <span>❌ <strong>{b.guestName}</strong> đã hủy <strong>{b.roomName}</strong></span>
              <span className="muted small">{fmtDate(b.checkIn)} → {fmtDate(b.checkOut)} · {b.code}</span>
              <span className="muted small">{fmtDateTime(b.activityAt)}</span>
            </button>
          ) : (
            <button key={'b' + b.id} className={'bell__item' + (b.seen ? '' : ' is-unread')}
              onClick={() => { setOpen(false); nav('/admin/bookings?q=' + b.code); }}>
              <span>🛏️ <strong>{b.guestName}</strong> đặt <strong>{b.roomName}</strong></span>
              <span className="muted small">{fmtDate(b.checkIn)} → {fmtDate(b.checkOut)} · {b.code}</span>
              <span className="muted small">{fmtDateTime(b.createdAt)}</span>
            </button>
          ))}
        </div>
      )}
      {toast && <div className="toast" role="status">🔔 {toast}</div>}
    </div>
  );
}
