import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, vnd, fmtDate, addDays, todayStr } from '../api.js';
import Receipt from '../components/Receipt.jsx';

// ảnh bìa + ảnh phụ: ảnh lớn, nút trước/sau và dải ảnh nhỏ
function Gallery({ room }) {
  const imgs = room.images?.length ? room.images : [room.imageUrl];
  const [i, setI] = useState(0);
  const go = (d) => setI((i + d + imgs.length) % imgs.length);
  return (
    <div className="gal" onKeyDown={(e) => imgs.length > 1 && (e.key === 'ArrowLeft' ? go(-1) : e.key === 'ArrowRight' && go(1))}>
      <img className="detail__img rd__img" src={imgs[i]} alt={`${room.name} – ảnh ${i + 1}`} />
      {imgs.length > 1 && (
        <>
          <button className="gal__nav gal__nav--prev" onClick={() => go(-1)} aria-label="Ảnh trước">‹</button>
          <button className="gal__nav gal__nav--next" onClick={() => go(1)} aria-label="Ảnh sau">›</button>
          <span className="gal__count">{i + 1} / {imgs.length}</span>
          <div className="gal__thumbs">
            {imgs.map((u, k) => <button key={u + k} className={k === i ? 'is-active' : ''} onClick={() => setI(k)} aria-label={`Xem ảnh ${k + 1}`}><img src={u} alt="" loading="lazy" /></button>)}
          </div>
        </>
      )}
    </div>
  );
}

export default function RoomDetail() {
  const { slug } = useParams();
  const [sp] = useSearchParams();
  const [room, setRoom] = useState(null);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({
    checkIn: sp.get('checkIn') || '', checkOut: sp.get('checkOut') || '',
    guests: sp.get('guests') || '2', guestName: '', phone: '', email: '', note: '',
  });
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [done, setDone] = useState(null);
  const [showReceipt, setShowReceipt] = useState(false);

  useEffect(() => {
    api.room(slug).then((r) => { setRoom(r); setForm((f) => ({ ...f, guests: String(Math.min(Math.max(Number(f.guests) || 1, 1), r.maxGuests)) })); document.title = `${r.name} · Owl’s Night Homestay`; }).catch((e) => setErr(e.message));
  }, [slug]);
  const up = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  if (err) return (
    <div className="container page narrow center">
      <h1>Chưa tìm thấy căn này</h1>
      <Link to="/" className="ui-button ui-button--primary">Quay lại trang chủ</Link>
    </div>
  );
  if (!room) return <div className="container page"><p className="muted">Đang tải…</p></div>;

  const n = form.checkIn && form.checkOut ? Math.round((new Date(form.checkOut) - new Date(form.checkIn)) / 86400000) : 0;
  // giá từng đêm: giá riêng của ngày (nếu có) hoặc giá mặc định
  let total = 0, custom = false;
  for (let i = 0; i < n; i++) {
    const day = new Date(new Date(form.checkIn + 'T00:00:00Z').getTime() + i * 86400000).toISOString().slice(0, 10);
    const pr = room.prices?.[day]; if (pr && pr !== room.pricePerNight) custom = true;
    total += pr || room.pricePerNight;
  }

  const submit = async (e) => {
    e.preventDefault(); setFormErr('');
    if (n < 1) return setFormErr('Vui lòng chọn ngày nhận và trả phòng hợp lệ.');
    setBusy(true);
    try {
      const b = await api.book({ ...form, roomId: room.id, guests: Number(form.guests) });
      setDone(b);
    } catch (ex) { setFormErr(ex.message); } finally { setBusy(false); }
  };

  if (done) return (
    <div className="container page narrow">
      <div className="card center">
        <div className="success-icon">✓</div>
        <h1>Đã giữ chỗ thành công</h1>
        <p className="muted">Hãy lưu mã đặt phòng và số điện thoại để tra cứu hoặc gửi yêu cầu hủy.</p>
        <p className="code">{done.code}</p>
        <dl className="summary">
          <div><dt>Phòng</dt><dd>{done.room.name}</dd></div>
          <div><dt>Nhận phòng</dt><dd>{fmtDate(done.checkIn)} · 14:00</dd></div>
          <div><dt>Trả phòng</dt><dd>{fmtDate(done.checkOut)} · 12:00</dd></div>
          <div><dt>Tổng dự kiến</dt><dd>{vnd(done.totalPrice)}</dd></div>
          <div><dt>Trạng thái</dt><dd>Chờ xác nhận{done.holdUntil && <> · giữ đến {new Date(done.holdUntil).toLocaleString('vi-VN')}</>}</dd></div>
        </dl>
        <button className="ui-button ui-button--secondary" onClick={() => setShowReceipt(true)}>Xem biên nhận</button>
        <Link to="/booking/lookup" className="ui-button ui-button--primary">Tra cứu đặt phòng</Link>
        {showReceipt && <Receipt booking={done} onClose={() => setShowReceipt(false)} />}
      </div>
    </div>
  );

  const city = room.location.split(',').slice(-1)[0].trim();
  const nightsLabel = n > 0 ? `cho ${n} đêm` : '/ đêm';
  const Ico = ({ d }) => <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;

  return (
    <div className="container page rd">
      <Link to="/stays" className="muted small">← Quay lại danh sách</Link>
      <Gallery room={room} />
      <div className="detail">
        <div>
          <h1 className="rd__title">{room.name}</h1>
          <p className="rd__sub">{room.type} tại {city} · Tối đa {room.maxGuests} khách · {room.beds} giường{room.areaM2 ? ` · ${room.areaM2}m²` : ''}</p>
          <p className="rd__loc">{room.location}</p>

          <div className="rd__host">
            <img src="/images/logo.png" alt="" />
            <div><strong>Chủ nhà: Owl’s Night Homestay</strong><div className="muted">Nhân viên xác nhận đơn và hỗ trợ bạn trong suốt kỳ lưu trú</div></div>
          </div>
          <hr />
          <ul className="rd__feats">
            <li><Ico d={<><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>} />
              <div><strong>Vị trí thuận tiện</strong><div className="muted">{room.location}</div></div></li>
            <li><Ico d={<><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z" /><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17" /><path d="M8 3v3M12 3v3" /></>} />
              <div><strong>Đồ uống tận phòng</strong><div className="muted">Đặt cà phê, trà sữa, matcha giao đến phòng từ ngày nhận phòng.</div></div></li>
            <li><Ico d={<><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M8 3v4M16 3v4M3.5 10h17M9 15l2 2 4-4" /></>} />
              <div><strong>Hủy linh hoạt</strong><div className="muted">Hủy online miễn phí khi còn hơn 24 giờ trước 14:00 ngày nhận phòng.</div></div></li>
          </ul>
          <hr />
          <p className="lead">{room.description}</p>
          <hr />
          <h2>Nơi này có những gì cho bạn</h2>
          <ul className="amenities">{room.amenities.map((a) => <li key={a}>{a}</li>)}</ul>
          {room.booked.length > 0 && (
            <>
              <hr />
              <h2>Ngày đã có khách</h2>
              <ul className="muted">{room.booked.map((b, i) => <li key={i}>{fmtDate(b.checkIn)} → {fmtDate(b.checkOut)}</li>)}</ul>
            </>
          )}
        </div>

        <div className="rd__side">
          <div className="rd__fee"><svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12.5V4h8.5L21 13.5 13.5 21 3 12.5Z" fill="#e61e4d" /><circle cx="7.5" cy="8.5" r="1.5" fill="#fff" /></svg> Giá đã bao gồm mọi khoản phí</div>
          <form className="card booking-card rd__card" onSubmit={submit}>
            <p className="rd__price"><strong>{vnd(n > 0 ? total : room.pricePerNight)}</strong> <span>{nightsLabel}</span></p>
            <div className="rd__box">
              <div className="rd__row2">
                <label><span>Nhận phòng</span><input type="date" required min={todayStr()} value={form.checkIn}
                  onChange={(e) => setForm({ ...form, checkIn: e.target.value, checkOut: !form.checkOut || form.checkOut <= e.target.value ? addDays(e.target.value, 1) : form.checkOut })} /></label>
                <label><span>Trả phòng</span><input type="date" required min={form.checkIn ? addDays(form.checkIn, 1) : todayStr()} value={form.checkOut} onChange={up('checkOut')} /></label>
              </div>
              <label className="rd__guests"><span>Khách</span>
                <select required value={form.guests} onChange={up('guests')}>
                  {Array.from({ length: room.maxGuests }, (_, k) => k + 1).map((g) => <option key={g} value={g}>{g} khách</option>)}
                </select></label>
            </div>
            <div className="rd__fields">
              <label><span>Họ và tên</span><input required value={form.guestName} onChange={up('guestName')} /></label>
              <label><span>Số điện thoại</span><input required inputMode="tel" value={form.phone} onChange={up('phone')} /></label>
              <label><span>Email <span className="muted small">(không bắt buộc)</span></span><input type="email" value={form.email} onChange={up('email')} /></label>
              <label><span>Ghi chú <span className="muted small">(không bắt buộc)</span></span><textarea rows="2" maxLength="500" value={form.note} onChange={up('note')} /></label>
            </div>
            {formErr && <p className="notice notice--danger">{formErr}</p>}
            <button className="rd__btn" disabled={busy}>{busy ? 'Đang gửi…' : 'Đặt phòng'}</button>
            <p className="center rd__nocharge">Bạn vẫn chưa bị trừ tiền</p>
            {n > 0 && (
              <div className="rd__break">
                <div><span className="rd__u">{custom ? `${n} đêm (giá theo ngày, TB ${vnd(Math.round(total / n))})` : `${vnd(room.pricePerNight)} × ${n} đêm`}</span><span>{vnd(total)}</span></div>
                <div className="rd__total"><span>Tổng</span><span>{vnd(total)}</span></div>
              </div>
            )}
            <p className="muted small">Nhận phòng dự kiến lúc 14:00, trả phòng lúc 12:00. Chỉ hỗ trợ lưu trú qua đêm.</p>
          </form>
        </div>
      </div>
    </div>
  );
}
