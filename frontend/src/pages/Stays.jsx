import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import RoomCard from '../components/RoomCard.jsx';
import { TYPE_ICON } from '../components/typeIcons.js';

export default function Stays() {
  const [sp, setSp] = useSearchParams();
  const f = Object.fromEntries(sp);
  const [meta, setMeta] = useState({ types: [], amenities: [] });
  const [rooms, setRooms] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.meta().then(setMeta).catch(() => {}); }, []);
  useEffect(() => {
    setRooms(null); setErr('');
    api.rooms(f).then(setRooms).catch((e) => setErr(e.message));
  }, [sp]);

  const set = (patch) => {
    const n = { ...f, ...patch };
    setSp(Object.fromEntries(Object.entries(n).filter(([, v]) => v)));
  };
  const am = (f.amenities || '').split(',').filter(Boolean);
  const toggle = (a) => set({ amenities: (am.includes(a) ? am.filter((x) => x !== a) : [...am, a]).join(',') });
  const carry = ['checkIn', 'checkOut', 'guests'].filter((k) => f[k]).map((k) => `${k}=${f[k]}`).join('&');

  return (
    <div className="container page">
      <h1>Nơi lưu trú</h1>
      <p className="muted">
        {[f.location, f.checkIn && f.checkOut ? `${f.checkIn} → ${f.checkOut}` : '', f.guests ? `${f.guests} khách` : ''].filter(Boolean).join(' · ')
          || 'Dùng thanh tìm kiếm phía trên để chọn điểm đến, ngày và số khách.'}
      </p>

      <div className="chips-bar chips-bar--inline">
        <div className="chips">
          <button className={!f.type ? 'is-active' : ''} onClick={() => set({ type: '' })}><span>✨</span>Tất cả</button>
          {meta.types.map((t) => (
            <button key={t} className={f.type === t ? 'is-active' : ''} onClick={() => set({ type: t })}><span>{TYPE_ICON[t] || '🏡'}</span>{t}</button>
          ))}
        </div>
      </div>

      <div className="filter-bar">
        <select value={f.maxPrice || ''} onChange={(e) => set({ maxPrice: e.target.value })} aria-label="Giá tối đa">
          <option value="">Giá tối đa / đêm</option>
          {[800000, 1000000, 1500000, 2000000].map((p) => <option key={p} value={p}>≤ {p.toLocaleString('vi-VN')}₫</option>)}
        </select>
        <select value={f.sort || ''} onChange={(e) => set({ sort: e.target.value })} aria-label="Sắp xếp">
          <option value="">Sắp xếp</option>
          <option value="price_asc">Giá thấp → cao</option>
          <option value="price_desc">Giá cao → thấp</option>
          <option value="capacity">Sức chứa lớn nhất</option>
        </select>
        {meta.amenities.map((a) => (
          <button key={a} type="button" className={'pill' + (am.includes(a) ? ' is-active' : '')} onClick={() => toggle(a)}>{a}</button>
        ))}
        <button type="button" className="linkbtn" onClick={() => setSp({})}>Xóa lọc</button>
      </div>

      <div>
        <div>
          {err && <p className="notice notice--danger">{err}</p>}
          {!rooms && !err && <p className="muted">Đang tải…</p>}
          {rooms?.length === 0 && (
            <div className="empty"><h3>Chưa có căn phù hợp</h3><p className="muted">Hãy đổi ngày, số khách hoặc điều chỉnh bộ lọc.</p></div>
          )}
          <div className="room-grid">
            {rooms?.map((r) => <RoomCard key={r.id} room={r} query={carry ? '?' + carry : ''} />)}
          </div>
        </div>
      </div>
    </div>
  );
}
