import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, todayStr } from '../api.js';

const pad = (n) => String(n).padStart(2, '0');
const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const short = (k) => `${+k.slice(8)} thg ${+k.slice(5, 7)}`;
const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function Month({ y, m, checkIn, checkOut, today, onPick }) {
  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // tuần bắt đầu từ thứ 2
  const total = new Date(y, m + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  return (
    <div className="cal__month">
      <h4>Tháng {m + 1} năm {y}</h4>
      <div className="cal__grid">
        {DOW.map((d) => <span key={d} className="cal__dow">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={'e' + i} />;
          const k = key(y, m, d);
          const past = k < today;
          const start = k === checkIn, end = k === checkOut;
          const mid = checkIn && checkOut && k > checkIn && k < checkOut;
          const cls = 'cal__cell' + (mid ? ' in-range' : '') + (start && checkOut ? ' band-start' : '') + (end ? ' band-end' : '');
          return (
            <span key={k} className={cls}>
              <button type="button" disabled={past} onClick={() => onPick(k)}
                className={'cal__day' + (start || end ? ' is-edge' : '') + (k === today ? ' is-today' : '')}>{d}</button>
            </span>
          );
        })}
      </div>
    </div>
  );
}

// mode 'bar': thanh mở sẵn ở đầu trang · mode 'pill': viên thuốc thu gọn, bấm để mở toàn màn hình
export default function HeaderSearch({ mode = 'pill' }) {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const urlKey = sp.toString();
  const [open, setOpen] = useState(null); // null | 'where' | 'when' | 'who'
  const [loc, setLoc] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [guests, setGuests] = useState(0);
  const [locations, setLocations] = useState([]);
  const today = todayStr();
  const [base, setBase] = useState({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 });

  useEffect(() => { api.meta().then((m) => setLocations(m.locations || [])).catch(() => {}); }, []);
  // đồng bộ với URL để thanh tìm kiếm phản ánh kết quả đang xem
  useEffect(() => {
    setLoc(sp.get('location') || ''); setCheckIn(sp.get('checkIn') || '');
    setCheckOut(sp.get('checkOut') || ''); setGuests(Number(sp.get('guests')) || 0);
  }, [urlKey]);
  useEffect(() => {
    if (!open) return;
    const esc = (e) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', esc);
    if (mode !== 'bar') document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [open]);

  const pick = (k) => {
    if (!checkIn || (checkIn && checkOut) || k <= checkIn) { setCheckIn(k); setCheckOut(''); }
    else { setCheckOut(k); setOpen('who'); }
  };
  const shift = (n) => setBase(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const isCurMonth = base.y === +today.slice(0, 4) && base.m === +today.slice(5, 7) - 1;
  const next = new Date(base.y, base.m + 1, 1);

  const submit = (e) => {
    e?.preventDefault();
    const p = new URLSearchParams();
    if (loc.trim()) p.set('location', loc.trim());
    if (checkIn && checkOut) { p.set('checkIn', checkIn); p.set('checkOut', checkOut); }
    if (guests) p.set('guests', guests);
    setOpen(null);
    nav('/stays' + (p.toString() ? '?' + p : ''));
  };

  const dateText = checkIn && checkOut ? `${short(checkIn)} - ${short(checkOut)}` : checkIn ? `${short(checkIn)} - …` : '';
  const SearchIcon = ({ s = 14 }) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
  );

  const bar = (
      <form className={'hs-bar' + (open ? ' has-open' : '') + (mode === 'bar' ? ' hs-bar--inline' : '')} onSubmit={submit}>
        <div className={'hs-seg' + (open === 'where' ? ' is-open' : '')} onClick={() => setOpen('where')}>
          <label>Địa điểm</label>
          <input placeholder="Tìm điểm đến" value={loc} onChange={(e) => setLoc(e.target.value)} onFocus={() => setOpen('where')} />
        </div>
        <div className={'hs-seg' + (open === 'when' ? ' is-open' : '')} onClick={() => setOpen('when')} tabIndex={0} role="button" onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen('when'); } }}>
          <label>Thời gian</label>
          <span className={dateText ? '' : 'ph'}>{dateText || 'Thêm ngày'}</span>
          {dateText && <button type="button" className="hs-x" aria-label="Xóa ngày" onClick={(e) => { e.stopPropagation(); setCheckIn(''); setCheckOut(''); }}>✕</button>}
        </div>
        <div className={'hs-seg' + (open === 'who' ? ' is-open' : '')} onClick={() => setOpen('who')} tabIndex={0} role="button" onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen('who'); } }}>
          <label>Khách</label>
          <span className={guests ? '' : 'ph'}>{guests ? `${guests} khách` : 'Thêm khách'}</span>
        </div>
        <button className="hs-go" aria-label="Tìm kiếm"><SearchIcon s={18} /><em>Tìm kiếm</em></button>
      </form>
  );
  const pops = (
    <>
            {open === 'where' && (
              <div className="hs-pop hs-pop--where">
                <p className="hs-pop__title">Điểm đến gợi ý</p>
                {locations.length === 0 && <p className="muted small" style={{ padding: '8px 12px' }}>Chưa có gợi ý.</p>}
                {locations.filter((l) => !loc || l.toLowerCase().includes(loc.toLowerCase())).map((l) => (
                  <button type="button" key={l} className="hs-loc" onClick={() => { setLoc(l); setOpen('when'); }}>
                    <span className="hs-loc__icon">📍</span>{l}
                  </button>
                ))}
              </div>
            )}

            {open === 'when' && (
              <div className="hs-pop hs-pop--when">
                <div className="cal">
                  <button type="button" className="cal__nav cal__nav--prev" disabled={isCurMonth} onClick={() => shift(-1)} aria-label="Tháng trước">‹</button>
                  <button type="button" className="cal__nav cal__nav--next" onClick={() => shift(1)} aria-label="Tháng sau">›</button>
                  <Month y={base.y} m={base.m} {...{ checkIn, checkOut, today }} onPick={pick} />
                  <Month y={next.getFullYear()} m={next.getMonth()} {...{ checkIn, checkOut, today }} onPick={pick} />
                </div>
                <p className="muted small center" style={{ margin: '8px 0 0' }}>Nhận phòng 14:00 · Trả phòng 12:00 · Chỉ lưu trú qua đêm</p>
              </div>
            )}

            {open === 'who' && (
              <div className="hs-pop hs-pop--who">
                <div className="hs-guests">
                  <div><strong>Khách</strong><div className="muted small">Tổng số người lưu trú</div></div>
                  <div className="stepper">
                    <button type="button" disabled={guests <= 0} onClick={() => setGuests(Math.max(0, guests - 1))} aria-label="Giảm">−</button>
                    <span>{guests}</span>
                    <button type="button" disabled={guests >= 20} onClick={() => setGuests(Math.min(20, guests + 1))} aria-label="Tăng">+</button>
                  </div>
                </div>
              </div>
            )}
    </>
  );

  if (mode === 'bar') {
    return (
      <div className="hs-wrap hs-wrap--inline">
        {open && createPortal(<div className="hs-backdrop hs-backdrop--bar" onClick={() => setOpen(null)} />, document.body)}
        {bar}
        {pops}
      </div>
    );
  }

  return (
    <>
      <button type="button" className="header-pill" onClick={() => setOpen('where')} aria-label="Tìm kiếm chỗ nghỉ">
        <span>{loc || 'Chỗ nghỉ bất kỳ'}</span><i />
        <span>{dateText || 'Ngày bất kỳ'}</span><i />
        <span className={guests ? '' : 'muted'}>{guests ? `${guests} khách` : 'Thêm khách'}</span>
        <b><SearchIcon /></b>
      </button>
      {open && (
        <div className="hs-layer">
          <div className="hs-backdrop" onClick={() => setOpen(null)} />
          <div className="hs-band"><Link to="/" onClick={() => setOpen(null)}><img src="/images/logo.png" alt="Owl’s Night" /></Link></div>
          <div className="hs-wrap">
            {bar}
            {pops}
          </div>
        </div>
      )}
    </>
  );
}
