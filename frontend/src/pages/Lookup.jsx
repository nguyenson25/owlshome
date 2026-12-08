import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, vnd, fmtDate } from '../api.js';

const STATUS = { pending: 'Đang giữ chỗ', confirmed: 'Đã xác nhận', cancelled: 'Đã hủy' };

export default function Lookup() {
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [b, setB] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const run = (fn, after) => async (e) => {
    e?.preventDefault?.(); setErr(''); setMsg(''); setBusy(true);
    try { const r = await fn({ code, phone }); setB(r); after?.(); }
    catch (ex) { setErr(ex.message); if (fn === api.lookup) setB(null); }
    finally { setBusy(false); }
  };
  const cancel = () => {
    if (!confirm('Bạn chắc chắn muốn hủy đặt phòng này?')) return;
    run(api.cancel, () => setMsg('Đã hủy đặt phòng.'))();
  };

  return (
    <div className="container page narrow">
      <p className="eyebrow">Chuyến đi của bạn</p>
      <h1>Tra cứu đặt phòng</h1>
      <p className="muted">Nhập mã đặt phòng được cấp và số điện thoại đã dùng khi đặt phòng.</p>
      <form className="card" onSubmit={run(api.lookup)}>
        <label>Mã đặt phòng<input required placeholder="OWLXXXXXXXX" value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <label>Số điện thoại<input required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        {err && <p className="notice notice--danger">{err}</p>}
        <button className="ui-button ui-button--primary" disabled={busy}>Tra cứu</button>
      </form>

      {b && (
        <div className="card result">
          <div className="result__head">
            <h2>{b.room.name}</h2>
            <span className={'badge badge--' + b.status}>{STATUS[b.status]}</span>
          </div>
          <dl className="summary">
            <div><dt>Mã</dt><dd>{b.code}</dd></div>
            <div><dt>Khách</dt><dd>{b.guestName} · {b.guests} người</dd></div>
            <div><dt>Nhận phòng</dt><dd>{fmtDate(b.checkIn)} · 14:00</dd></div>
            <div><dt>Trả phòng</dt><dd>{fmtDate(b.checkOut)} · 12:00</dd></div>
            <div><dt>Số đêm</dt><dd>{b.nights}</dd></div>
            <div><dt>Tổng dự kiến</dt><dd>{vnd(b.totalPrice)}</dd></div>
          </dl>
          {msg && <p className="notice notice--ok">{msg}</p>}
          {b.status === 'pending' && <p className="notice">Đang chờ nhân viên xác nhận.{b.holdUntil && <> Phòng được giữ đến <strong>{new Date(b.holdUntil).toLocaleString('vi-VN')}</strong>, quá hạn đơn sẽ tự hủy.</>}</p>}
          {b.status === 'cancelled' && b.cancelReason === 'expired' && <p className="notice notice--danger">Đơn đã tự hủy do quá hạn chờ xác nhận. Bạn có thể đặt lại hoặc liên hệ nhân viên.</p>}
          {b.canOrderDrinks && <Link to="/services/drinks" className="ui-button ui-button--secondary">☕ Đặt đồ uống cho phòng này</Link>}
          {b.status === 'confirmed' && !b.canOrderDrinks && <p className="muted small">Đồ uống đặt được từ ngày nhận phòng ({fmtDate(b.checkIn)}).</p>}
          {b.status !== 'cancelled' && b.paid && <p className="muted small">Đơn đã thanh toán, vui lòng liên hệ nhân viên nếu cần hủy hoặc hoàn tiền.</p>}
          {b.status !== 'cancelled' && !b.paid && (
            <>
              <p className="muted small">Yêu cầu hủy chỉ được nhận khi còn hơn 24 giờ trước giờ nhận phòng 14:00.</p>
              <button className="ui-button ui-button--secondary" onClick={cancel} disabled={busy}>Hủy đặt phòng</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
