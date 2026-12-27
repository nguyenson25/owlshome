import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { aapi, OCCUPANCY, STATUS } from './adminApi.js';
import ImageField, { GalleryField } from './ImageField.jsx';
import ManualBooking from './ManualBooking.jsx';
import { addDays } from './dates.js';
import { vnd, fmtDate } from '../api.js';

const EMPTY = { name: '', type: 'Nguyên căn', location: '', description: '', pricePerNight: 1000000, maxGuests: 2, beds: 1, areaM2: '', amenities: '', imageUrl: '/images/placeholder.svg', images: [], active: true };


const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const todayVN = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const WEEK = ['Th 2', 'Th 3', 'Th 4', 'Th 5', 'Th 6', 'Th 7', 'CN'];
const monthLabel = (y, m, nowY) => `Tháng ${m + 1}${y !== nowY ? ' năm ' + y : ''}`;
const kind = (b) => b.paid ? 'paid' : b.status === 'confirmed' ? 'confirmed' : 'pending';
const Chev = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>;

function RoomCalendar({ room, onEdit, onToggle }) {
  const t = todayVN(); const nowY = +t.slice(0, 4), nowM = +t.slice(5, 7) - 1;
  const nowIdx = nowY * 12 + nowM, MIN_IDX = nowIdx - 24, MAX_IDX = nowIdx + 24; // chọn được ±2 năm quanh hiện tại
  const [startIdx, setStartIdx] = useState(nowIdx); // tháng đầu tiên đang hiển thị
  const [count, setCount] = useState(6);
  const [picker, setPicker] = useState(false);
  const [pickYear, setPickYear] = useState(nowY);
  const pickBox = useRef(null);
  const [bookings, setBookings] = useState(null);
  const [pick, setPick] = useState(null);
  const [cur, setCur] = useState(`${nowY}-${nowM}`);
  const [dayInfo, setDayInfo] = useState({});      // giá riêng / khóa theo ngày
  const [range, setRange] = useState(null);  // ngày đang chọn {a, b} (b >= a)
  const [price, setPrice] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [ver, setVer] = useState(0);
  const scroller = useRef(null);
  const months = useMemo(() => Array.from({ length: count }, (_, i) => { const x = startIdx + i; return { y: Math.floor(x / 12), m: x % 12 }; }), [startIdx, count]);
  const from = ymd(new Date(Date.UTC(Math.floor(startIdx / 12), startIdx % 12, 1))), to = ymd(new Date(Date.UTC(Math.floor(startIdx / 12), (startIdx % 12) + count, 1)));
  useEffect(() => {
    if (!picker) return;
    const close = (e) => { if (pickBox.current && !pickBox.current.contains(e.target)) setPicker(false); };
    const esc = (e) => e.key === 'Escape' && setPicker(false);
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [picker]);
  // chuyển tới một tháng: dựng lại cửa sổ 6 tháng bắt đầu từ tháng đó
  const goMonth = (idx) => {
    idx = Math.min(Math.max(idx, MIN_IDX), MAX_IDX);
    setStartIdx(idx); setCount(Math.min(6, MAX_IDX - idx + 1)); setCur(`${Math.floor(idx / 12)}-${idx % 12}`); setPicker(false);
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: 0 }));
  };
  const earlier = () => { const k = Math.min(6, startIdx - MIN_IDX); if (k > 0) { setStartIdx(startIdx - k); setCount(count + k); } };

  useEffect(() => {
    let live = true;
    aapi.roomBookings(room.id, from, to).then((b) => live && setBookings(b)).catch(() => live && setBookings([]));
    aapi.roomDays(room.id, from, to).then((r) => live && setDayInfo(Object.fromEntries(r.map((x) => [x.day, x])))).catch(() => {});
    return () => { live = false; };
  }, [room.id, from, to, ver]);

  // chọn ngày: bấm một ngày, bấm tiếp ngày thứ hai để chọn cả khoảng; bấm lại ngày đã chọn để bỏ
  const clickDay = (date) => {
    setMsg(null); setPick(null);
    if (!range || range.a !== range.b) return setRange({ a: date, b: date });
    if (date === range.a) return setRange(null);
    setRange(date < range.a ? { a: date, b: range.a } : { a: range.a, b: date });
  };
  const inRange = (date) => range && date >= range.a && date <= range.b;
  const selDays = useMemo(() => { const o = []; if (range) for (let d = range.a; d <= range.b; d = addDays(d, 1)) o.push(d); return o; }, [range]);
  const allBlocked = selDays.length > 0 && selDays.every((d) => dayInfo[d]?.blocked);
  const apply = async (body, ok) => {
    setBusy(true); setMsg(null);
    try {
      const r = await aapi.setRoomDays(room.id, { from: range.a, to: range.b, ...body });
      setMsg({ ok: true, t: ok + (r.skipped ? ` (bỏ qua ${r.skipped} ngày đã có khách)` : '') }); setVer((v) => v + 1);
    } catch (ex) { setMsg({ ok: false, t: ex.message }); } finally { setBusy(false); }
  };

  const byDay = useMemo(() => {
    const m = {};
    for (const b of bookings || []) // đêm cuối là ngày trước ngày trả phòng
      for (let d = new Date(b.checkIn + 'T00:00:00Z'); ymd(d) < b.checkOut; d = new Date(d.getTime() + 86400000)) m[ymd(d)] = b;
    return m;
  }, [bookings]);

  const jump = (v) => {
    const el = scroller.current?.querySelector(`[data-month="${v}"]`);
    if (el) scroller.current.scrollTo({ top: el.offsetTop - 56, behavior: 'smooth' });
  };
  const sel = pick && bookings?.find((b) => b.code === pick);
  const upcoming = (bookings || []).filter((b) => b.checkOut > t);

  return (
    <div className="rcal__body">
      <section className="rcal__cal">
        <div className="rcal__top">
          <div className="rcal__title-wrap" ref={pickBox}>
            <button type="button" className="rcal__title" aria-haspopup="dialog" aria-expanded={picker} aria-label="Chọn tháng"
              onClick={() => { setPickYear(+cur.split('-')[0]); setPicker(!picker); }}>
              <span className="rcal__title-text">{(([y, m]) => monthLabel(+y, +m, nowY))(cur.split('-'))}</span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {picker && (
              <div className="mpick" role="dialog" aria-label="Chọn tháng">
                <div className="mpick__head">
                  <button type="button" aria-label="Năm trước" disabled={(pickYear - 1) * 12 + 11 < MIN_IDX} onClick={() => setPickYear(pickYear - 1)}>‹</button>
                  <strong>{pickYear}</strong>
                  <button type="button" aria-label="Năm sau" disabled={(pickYear + 1) * 12 > MAX_IDX} onClick={() => setPickYear(pickYear + 1)}>›</button>
                </div>
                <div className="mpick__grid">
                  {Array.from({ length: 12 }, (_, m) => {
                    const idx = pickYear * 12 + m;
                    return (
                      <button key={m} type="button" disabled={idx < MIN_IDX || idx > MAX_IDX}
                        className={(idx === nowIdx ? 'is-now ' : '') + (cur === `${pickYear}-${m}` ? 'is-cur' : '')} onClick={() => goMonth(idx)}>
                        Tháng {m + 1}
                      </button>
                    );
                  })}
                </div>
                <button type="button" className="mpick__today" onClick={() => goMonth(nowIdx)}>Về tháng hiện tại</button>
                <p className="muted small mpick__note">Xem được từ {monthLabel(Math.floor(MIN_IDX / 12), MIN_IDX % 12, 0)} đến {monthLabel(Math.floor(MAX_IDX / 12), MAX_IDX % 12, 0)}.</p>
              </div>
            )}
          </div>
          <div className="rcal__legend">
            <span><i className="dot dot--pending" /> Chờ xác nhận</span>
            <span><i className="dot dot--confirmed" /> Đã xác nhận</span>
            <span><i className="dot dot--paid" /> Đã thanh toán</span>
            <span><i className="dot dot--blocked" /> Đã khóa</span>
          </div>
        </div>
        <div className="rcal__wds">{WEEK.map((w) => <div key={w}>{w}</div>)}</div>
        <div className="rcal__scroll" ref={scroller}>
          {startIdx > MIN_IDX && <button className="ui-button ui-button--secondary" style={{ margin: '4px 0 12px' }} onClick={earlier}>↑ Xem các tháng trước</button>}
          {months.map(({ y, m }) => {
            const first = new Date(Date.UTC(y, m, 1));
            const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
            const lead = (first.getUTCDay() + 6) % 7;
            const mFirst = ymd(first), mLast = ymd(new Date(Date.UTC(y, m, days)));
            const dayOf = (d) => +d.slice(8, 10);
            const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, k) => k + 1)];
            const weeks = [];
            for (let k = 0; k < cells.length; k += 7) weeks.push(cells.slice(k, k + 7));
            // mỗi đơn là một thanh liền: từ giữa ô nhận phòng đến giữa ô trả phòng, cắt theo từng hàng tuần
            const segs = (bookings || []).filter((b) => b.checkOut >= mFirst && b.checkIn <= mLast).flatMap((b) => {
              const st = b.checkIn >= mFirst ? { p: lead + dayOf(b.checkIn) - 1, f: 0.5 } : { p: lead, f: 0 };
              const en = b.checkOut <= mLast ? { p: lead + dayOf(b.checkOut) - 1, f: 0.5 } : { p: lead + days - 1, f: 1 };
              const out = [];
              for (let r = Math.floor(st.p / 7); r <= Math.floor(en.p / 7); r++) {
                const a = r === Math.floor(st.p / 7) ? { c: st.p % 7, f: st.f } : { c: 0, f: 0 };
                const z = r === Math.floor(en.p / 7) ? { c: en.p % 7, f: en.f } : { c: 6, f: 1 };
                out.push({ b, r, a, z, head: b.checkIn >= mFirst && r === Math.floor(st.p / 7), tail: b.checkOut <= mLast && r === Math.floor(en.p / 7) });
              }
              return out;
            });
            return (
              <div key={y + '-' + m} data-month={`${y}-${m}`} className="rcal__month">
                <h3>{monthLabel(y, m, nowY)}</h3>
                {weeks.map((w, r) => (
                  <div key={r} className="rcal__week" aria-busy={!bookings}>
                    {w.map((d, c) => {
                      if (!d) return <div key={'e' + c} />;
                      const date = ymd(new Date(Date.UTC(y, m, d)));
                      const past = date < t;
                      const dd = dayInfo[date]; const blocked = !!dd?.blocked && !byDay[date];
                      return (
                        <div key={date} role="button" tabIndex={0} aria-label={`Ngày ${fmtDate(date)}${blocked ? ', đã khóa' : ''}`}
                          onClick={() => clickDay(date)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), clickDay(date))}
                          className={'rcal__day' + (past ? ' is-past' : '') + ' is-pick' + (date === t ? ' is-today' : '') + (blocked ? ' is-blocked' : '') + (inRange(date) ? ' is-selected' : '')}>
                          <span className="rcal__n">{past ? <s>{d}</s> : d}</span>
                          {!byDay[date] && (blocked
                            ? <span className="rcal__price rcal__lock">🔒 Đã khóa</span>
                            : <span className={'rcal__price' + (dd?.price ? ' is-custom' : '')}>{vnd(dd?.price ?? room.pricePerNight)}</span>)}
                        </div>
                      );
                    })}
                    {segs.filter((sg) => sg.r === r).map((sg) => {
                      const ax = sg.a.c + sg.a.f, zx = sg.z.c + sg.z.f;
                      return (
                        <button key={sg.b.code + '-' + r} onClick={() => setPick(sg.b.code)}
                          className={'rcal__bar is-' + kind(sg.b) + (sg.head ? ' is-head' : '') + (sg.tail ? ' is-tail' : '') + (pick === sg.b.code ? ' is-picked' : '')}
                          style={{ left: `calc((100% - 42px) / 7 * ${ax} + ${sg.a.c * 7}px)`, width: `calc((100% - 42px) / 7 * ${zx - ax} + ${(sg.z.c - sg.a.c) * 7}px)` }}
                          title={`${sg.b.guestName} · ${fmtDate(sg.b.checkIn)} → ${fmtDate(sg.b.checkOut)}`}
                          aria-label={`${sg.b.guestName}, ${fmtDate(sg.b.checkIn)} đến ${fmtDate(sg.b.checkOut)}`}>
                          {sg.head && <span className="rcal__av">{sg.b.guestName.trim().charAt(0).toUpperCase()}</span>}
                          <i className={'dot dot--' + kind(sg.b)} style={{ margin: 0, boxShadow: '0 0 0 2px #fff' }} title={STATUS[sg.b.status] + (sg.b.paid ? ' · Đã thanh toán' : '')} />
                          <span className="rcal__bar-t">{sg.b.guestName} · {sg.b.guests} khách</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            );
          })}
          {startIdx + count - 1 < MAX_IDX && <button className="ui-button ui-button--secondary" style={{ margin: '8px 0 24px' }} onClick={() => setCount(Math.min(MAX_IDX - startIdx + 1, count + 6))}>Xem thêm tháng</button>}
        </div>
      </section>

      <aside className="rcal__side">
        <div className="rcal__side-name"><strong>{room.name}</strong><span className="muted small">{room.location}</span></div>
        <div className="rcal__side-top">
          <button className="ui-button ui-button--secondary btn-sm" onClick={onEdit}>Sửa phòng</button>
          <button className="ui-button ui-button--secondary btn-sm" onClick={onToggle}>{room.active ? 'Ẩn phòng' : 'Hiện phòng'}</button>
        </div>
        {range && !sel && (
          <div className="rcal__sec rcal__sel">
            <div className="result__head"><h3 style={{ margin: 0 }}>{range.a === range.b ? fmtDate(range.a) : `${fmtDate(range.a)} → ${fmtDate(range.b)}`}</h3>
              <button className="linkbtn small" onClick={() => { setRange(null); setMsg(null); }}>Bỏ chọn</button></div>
            <p className="muted small" style={{ margin: '4px 0 12px' }}>{selDays.length} đêm đã chọn{allBlocked ? ' · đang khóa' : ''}</p>
            <label className="small">Giá mỗi đêm (₫)
              <input type="number" min="1000" step="1000" placeholder={`Mặc định ${vnd(room.pricePerNight)}`} value={price} onChange={(e) => setPrice(e.target.value)} />
            </label>
            <div className="row" style={{ margin: '10px 0' }}>
              <button className="ui-button ui-button--primary btn-sm" disabled={busy || !(Number(price) >= 1000)} onClick={() => apply({ price: Number(price) }, 'Đã cập nhật giá')}>Áp dụng giá</button>
              <button className="ui-button ui-button--secondary btn-sm" disabled={busy} onClick={() => { setPrice(''); apply({ price: null }, 'Đã về giá mặc định'); }}>Về giá mặc định</button>
            </div>
            <div className="row">
              {allBlocked
                ? <button className="ui-button ui-button--secondary btn-sm" disabled={busy} onClick={() => apply({ blocked: false }, 'Đã mở lại lịch')}>Mở lại lịch</button>
                : <button className="ui-button ui-button--secondary btn-sm" disabled={busy} onClick={() => apply({ blocked: true }, 'Đã khóa lịch')}>Khóa lịch</button>}
              <button className="ui-button ui-button--secondary btn-sm" onClick={() => setAdding(true)}>+ Thêm đặt phòng</button>
            </div>
            <p className="muted small" style={{ margin: '10px 0 0' }}>Ngày khóa sẽ không nhận khách đặt trên website và không hiện là phòng trống.</p>
            {msg && <p className={'notice ' + (msg.ok ? 'notice--ok' : 'notice--danger')} style={{ marginTop: 10 }}>{msg.t}</p>}
          </div>
        )}
        {sel ? (
          <div className="rcal__sec">
            <button className="linkbtn" onClick={() => setPick(null)}>← Quay lại</button>
            <div className="result__head" style={{ marginTop: 10 }}>
              <h3 style={{ margin: 0 }}>{sel.guestName}</h3>
              <span className={'badge badge--' + sel.status}>{STATUS[sel.status]}</span>
            </div>
            <p className="muted small" style={{ margin: '4px 0 10px' }}>{sel.code}</p>
            <p style={{ margin: '4px 0' }}>{fmtDate(sel.checkIn)} → {fmtDate(sel.checkOut)}</p>
            <p className="muted" style={{ margin: '4px 0' }}>{sel.nights} đêm · {sel.guests} khách · {vnd(sel.totalPrice)}</p>
            <p className="muted" style={{ margin: '4px 0' }}>{sel.paid ? 'Đã thanh toán' : 'Chưa thanh toán'}</p>
            <p className="muted" style={{ margin: '4px 0' }}>{sel.phone}{sel.email ? ' · ' + sel.email : ''}</p>
            {sel.note && <p className="muted small">“{sel.note}”</p>}
            <p><Link className="linkbtn" to={'/admin/bookings?q=' + sel.code}>Mở trong Quản lý đặt phòng →</Link></p>
          </div>
        ) : (
          <>
            {!range && <div className="rcal__sec"><p className="muted small" style={{ margin: 0 }}>💡 Bấm vào một ngày (hoặc hai ngày để chọn cả khoảng) để đổi giá, khóa lịch hoặc thêm đặt phòng.</p>{msg && <p className="notice notice--ok" style={{ marginTop: 8 }}>{msg.t}</p>}</div>}
            <div className="rcal__sec">
              <h4>Mức giá</h4>
              <p className="muted">{vnd(room.pricePerNight)} / đêm</p>
              <p className="muted">{room.maxGuests} khách tối đa · {room.beds} giường{room.areaM2 ? ` · ${room.areaM2} m²` : ''}</p>
            </div>
            <div className="rcal__sec">
              <h4>Khách sắp tới {bookings && `(${upcoming.length})`}</h4>
              {!bookings && <p className="muted small">Đang tải…</p>}
              {bookings && upcoming.length === 0 && <p className="muted">Chưa có khách đặt.</p>}
              {upcoming.map((b) => (
                <button key={b.code} className="rcal__item" onClick={() => setPick(b.code)}>
                  <i className={'dot dot--' + kind(b)} />
                  <span><strong>{b.guestName}</strong><br /><span className="muted small">{fmtDate(b.checkIn)} → {fmtDate(b.checkOut)}</span></span>
                  <Chev />
                </button>
              ))}
            </div>
            <div className="rcal__sec">
              <h4>Lịch nhận khách</h4>
              <p className="muted">Nhận phòng 14:00 · Trả phòng 12:00</p>
              <p className="muted">Lưu trú tối đa 30 đêm · đặt trước tối đa 12 tháng</p>
            </div>
            <div className="rcal__sec">
              <h4>Hủy</h4>
              <p className="muted">Khách tự hủy online khi còn hơn 24 giờ trước giờ nhận phòng; đơn đã thanh toán cần nhân viên xử lý.</p>
              <p className="muted">Đơn chờ xác nhận tự hủy sau 24 giờ.</p>
            </div>
          </>
        )}
      </aside>
      {adding && range && <ManualBooking roomId={room.id} checkIn={range.a} checkOut={addDays(range.b, 1)} onClose={() => setAdding(false)}
        onSaved={() => { setRange(null); setVer((v) => v + 1); setMsg({ ok: true, t: 'Đã thêm đặt phòng' }); }} />}
    </div>
  );
}

export default function Rooms({ view = 'calendar' }) {
  const nav = useNavigate();
  const loc = useLocation();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(loc.state?.roomId ?? null);
  const [edit, setEdit] = useState(null); // null | {id?, ...form}
  const tab = view;
  const load = () => aapi.rooms().then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const toForm = (r) => ({ ...r, areaM2: r.areaM2 ?? '', amenities: r.amenities.join(', '), images: r.images || [] });
  const save = async (e) => {
    e.preventDefault(); setErr('');
    const b = {
      name: edit.name, type: edit.type, location: edit.location, description: edit.description,
      pricePerNight: Number(edit.pricePerNight), maxGuests: Number(edit.maxGuests), beds: Number(edit.beds),
      areaM2: edit.areaM2 === '' ? null : Number(edit.areaM2),
      amenities: edit.amenities.split(',').map((s) => s.trim()).filter(Boolean),
      imageUrl: edit.imageUrl, images: edit.images || [], active: edit.active,
    };
    try { edit.id ? await aapi.updateRoom(edit.id, b) : await aapi.createRoom(b); setEdit(null); load(); }
    catch (ex) { setErr(ex.message); }
  };
  const remove = async (r) => {
    if (!confirm(`Xóa vĩnh viễn bài đăng “${r.name}”? Không thể hoàn tác.`)) return;
    setErr('');
    try { await aapi.deleteRoom(r.id); load(); } catch (ex) { setErr(ex.message); }
  };
  const toggle = async (r) => { try { await aapi.updateRoom(r.id, { active: !r.active }); load(); } catch (ex) { setErr(ex.message); } };
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const room = rows?.find((r) => r.id === sel) || rows?.[0];
  useEffect(() => { if (rows && !rows.some((r) => r.id === sel)) setSel(rows[0]?.id ?? null); }, [rows]);

  return (
    <>
      <h1 className="sr-only">{view === 'listings' ? 'Bài đăng' : 'Lịch phòng'}</h1>
      {err && !edit && <p className="notice notice--danger">{err}</p>}
      {!rows && !err && <p className="muted">Đang tải…</p>}
      {rows && tab === 'listings' && (
        <>
          <div className="admin-head" style={{ marginBottom: 12 }}>
            <p className="muted" style={{ margin: 0 }}>{rows.length} bài đăng · {rows.filter((r) => r.active).length} đang hiển thị trên website</p>
            <button className="ui-button ui-button--primary" onClick={() => { setErr(''); setEdit(EMPTY); }}>+ Thêm bài đăng</button>
          </div>
          <div className="listings">
            {rows.map((r) => (
              <article key={r.id} className={'listing' + (r.active ? '' : ' is-off')}>
                <img src={r.imageUrl} alt="" loading="lazy" />
                {r.images?.length > 0 && <span className="listing__n">{r.images.length + 1} ảnh</span>}
                <div className="listing__body">
                  <div className="result__head">
                    <h3 style={{ margin: 0 }}>{r.name}</h3>
                    <span className={'badge ' + (r.active ? 'badge--confirmed' : 'badge--cancelled')}>{r.active ? 'Đang hiển thị' : 'Đang ẩn'}</span>
                  </div>
                  <p className="muted small" style={{ margin: '2px 0 8px' }}>{r.type} · {r.location}</p>
                  <p style={{ margin: '0 0 4px' }}><strong>{vnd(r.pricePerNight)}</strong> <span className="muted">/ đêm</span></p>
                  <p className="muted small" style={{ margin: 0 }}>{r.maxGuests} khách · {r.beds} giường{r.areaM2 ? ` · ${r.areaM2} m²` : ''}</p>
                  <p className="muted small" style={{ margin: '4px 0 0' }}>{OCCUPANCY[r.occupancy.state]}{r.occupancy.state !== 'free' ? ` · ${r.occupancy.guestName}` : ''}</p>
                  <div className="row" style={{ marginTop: 12 }}>
                    <button className="ui-button ui-button--secondary btn-sm" onClick={() => { setErr(''); setEdit(toForm(r)); }}>Sửa bài đăng</button>
                    <button className="ui-button ui-button--secondary btn-sm" onClick={() => toggle(r)}>{r.active ? 'Ẩn' : 'Hiện'}</button>
                    <button className="ui-button ui-button--ghost btn-sm" onClick={() => nav('/admin/rooms', { state: { roomId: r.id } })}>Xem lịch</button>
                    <button className="ui-button ui-button--ghost btn-sm" style={{ color: '#c13515' }} onClick={() => remove(r)}>Xóa</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {rows && tab === 'calendar' && (
        <div className="rcal">
          <nav className="rcal__rail" aria-label="Danh sách phòng">
            {rows.map((r) => (
              <button key={r.id} className={'rcal__thumb' + (room?.id === r.id ? ' is-active' : '') + (r.active ? '' : ' is-off')}
                onClick={() => setSel(r.id)} title={`${r.name} · ${r.location}${r.active ? '' : ' (đang ẩn)'}`} aria-label={r.name} aria-pressed={room?.id === r.id}>
                <img src={r.imageUrl} alt="" loading="lazy" />
                {r.occupancy.state !== 'free' && <i className={'rcal__badge dot dot--' + (r.occupancy.state === 'paid' ? 'paid' : 'pending')} />}
              </button>
            ))}
          </nav>
          {room && <RoomCalendar key={room.id} room={room}
            onEdit={() => { setErr(''); setEdit(toForm(room)); }} onToggle={() => toggle(room)} />}
        </div>
      )}

      {edit && (
        <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && setEdit(null)}>
          <form className="card modal__box modal__box--wide form-grid" onSubmit={save}>
            <h2 style={{ gridColumn: '1/-1', margin: 0 }}>{edit.id ? 'Sửa phòng' : 'Thêm phòng'}</h2>
            <label>Tên phòng<input required value={edit.name} onChange={set('name')} /></label>
            <label>Loại<input required value={edit.type} onChange={set('type')} /></label>
            <label style={{ gridColumn: '1/-1' }}>Địa chỉ<input required value={edit.location} onChange={set('location')} /></label>
            <label style={{ gridColumn: '1/-1' }}>Mô tả<textarea required rows="3" value={edit.description} onChange={set('description')} /></label>
            <label>Giá / đêm (₫)<input type="number" min="1000" required value={edit.pricePerNight} onChange={set('pricePerNight')} /></label>
            <label>Số khách tối đa<input type="number" min="1" required value={edit.maxGuests} onChange={set('maxGuests')} /></label>
            <label>Số giường<input type="number" min="1" required value={edit.beds} onChange={set('beds')} /></label>
            <label>Diện tích m² (tùy chọn)<input type="number" min="1" value={edit.areaM2} onChange={set('areaM2')} /></label>
            <label style={{ gridColumn: '1/-1' }}>Tiện ích (cách nhau bằng dấu phẩy)<input value={edit.amenities} onChange={set('amenities')} /></label>
            <div style={{ gridColumn: '1/-1' }}><ImageField value={edit.imageUrl} onChange={(url) => setEdit({ ...edit, imageUrl: url })} label="Ảnh bìa" /></div>
            <div style={{ gridColumn: '1/-1' }}><GalleryField value={edit.images || []} onChange={(images) => setEdit({ ...edit, images })} /></div>
            <label className="check" style={{ gridColumn: '1/-1' }}><input type="checkbox" checked={edit.active} onChange={set('active')} /> Hiển thị trên website</label>
            {err && <p className="notice notice--danger" style={{ gridColumn: '1/-1' }}>{err}</p>}
            <div className="row" style={{ gridColumn: '1/-1' }}>
              <button className="ui-button ui-button--primary">Lưu</button>
              <button type="button" className="ui-button ui-button--secondary" onClick={() => setEdit(null)}>Hủy</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
