import { useEffect, useState } from 'react';
import { aapi, SOURCE } from './adminApi.js';
import { addDays, diffDays, todayVN } from './dates.js';

// Nhập đơn đặt phòng không qua website (gọi điện, Airbnb, Booking.com, khách trực tiếp…)
export default function ManualBooking({ roomId, checkIn, checkOut, onClose, onSaved }) {
  const t = todayVN();
  const [rooms, setRooms] = useState(null);
  const [f, setF] = useState({
    roomId: roomId || '', checkIn: checkIn || t, checkOut: checkOut || addDays(t, 1), guests: 2, guestName: '', phone: '', email: '',
    note: '', source: 'direct', status: 'confirmed', totalPrice: '', paid: false,
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { aapi.roomOptions().then((r) => { setRooms(r); setF((x) => ({ ...x, roomId: x.roomId || r.find((y) => y.active)?.id || r[0]?.id || '' })); }).catch((e) => setErr(e.message)); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const n = diffDays(f.checkIn, f.checkOut);

  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (!(n >= 1)) return setErr('Ngày trả phòng phải sau ngày nhận phòng');
    setBusy(true);
    try {
      const b = await aapi.createBooking({
        roomId: Number(f.roomId), checkIn: f.checkIn, checkOut: f.checkOut, guests: Number(f.guests), guestName: f.guestName,
        phone: f.phone || undefined, email: f.email || undefined, note: f.note || undefined, source: f.source, status: f.status,
        totalPrice: f.totalPrice === '' ? undefined : Number(f.totalPrice), paid: f.paid,
      });
      onSaved?.(b); onClose();
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="card modal__box modal__box--wide form-grid" onSubmit={submit}>
        <h2 style={{ gridColumn: '1/-1', margin: 0 }}>Thêm đặt phòng</h2>
        <p className="muted small" style={{ gridColumn: '1/-1', margin: 0 }}>Dùng cho khách đặt ngoài website. Đơn sẽ chiếm lịch phòng và được tính vào báo cáo.</p>
        <label>Phòng
          <select required value={f.roomId} onChange={set('roomId')}>
            {!rooms && <option>Đang tải…</option>}
            {rooms?.map((r) => <option key={r.id} value={r.id}>{r.name}{r.active ? '' : ' (đang ẩn)'}</option>)}
          </select>
        </label>
        <label>Nguồn đặt
          <select value={f.source} onChange={set('source')}>{Object.entries(SOURCE).filter(([k]) => k !== 'web').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label>Nhận phòng<input type="date" required value={f.checkIn} onChange={set('checkIn')} /></label>
        <label>Trả phòng<input type="date" required min={addDays(f.checkIn, 1)} value={f.checkOut} onChange={set('checkOut')} /></label>
        <label>Tên khách<input required minLength={2} value={f.guestName} onChange={set('guestName')} /></label>
        <label>Số khách<input type="number" min="1" required value={f.guests} onChange={set('guests')} /></label>
        <label>Số điện thoại <span className="muted small">(không bắt buộc)</span><input inputMode="tel" value={f.phone} onChange={set('phone')} /></label>
        <label>Email <span className="muted small">(không bắt buộc)</span><input type="email" value={f.email} onChange={set('email')} /></label>
        <label>Tổng tiền (₫)<input type="number" min="0" placeholder="Để trống: tự tính theo giá từng đêm" value={f.totalPrice} onChange={set('totalPrice')} /></label>
        <label>Trạng thái
          <select value={f.status} onChange={set('status')}><option value="confirmed">Đã xác nhận</option><option value="pending">Chờ xác nhận</option></select>
        </label>
        <label style={{ gridColumn: '1/-1' }}>Ghi chú<textarea rows="2" maxLength="500" value={f.note} onChange={set('note')} /></label>
        <label className="check" style={{ gridColumn: '1/-1' }}><input type="checkbox" checked={f.paid} onChange={set('paid')} /> Đã thu tiền</label>
        {n >= 1 && <p className="muted small" style={{ gridColumn: '1/-1', margin: 0 }}>{n} đêm</p>}
        {err && <p className="notice notice--danger" style={{ gridColumn: '1/-1' }}>{err}</p>}
        <div className="row" style={{ gridColumn: '1/-1' }}>
          <button className="ui-button ui-button--primary" disabled={busy || !rooms}>{busy ? 'Đang lưu…' : 'Lưu đặt phòng'}</button>
          <button type="button" className="ui-button ui-button--secondary" onClick={onClose}>Hủy</button>
        </div>
      </form>
    </div>
  );
}
