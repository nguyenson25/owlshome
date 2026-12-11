import { useState } from 'react';
import { vnd } from '../api.js';

// mode: 'request' (hủy đơn đã thanh toán) | 'approve' | 'reject'
export default function RefundModal({ mode, isAdmin, title, total, defaultAmount, onSubmit, onClose }) {
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(defaultAmount ?? total);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const showAmount = mode === 'approve' || (mode === 'request' && isAdmin);
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (showAmount && (!(Number(amount) >= 0) || Number(amount) > total)) return setErr(`Số tiền hoàn phải từ 0 đến ${vnd(total)}`);
    setBusy(true);
    try { await onSubmit({ reason, amount: Number(amount), note }); onClose(); }
    catch (ex) { setErr(ex.message); setBusy(false); }
  };
  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="card modal__box" onSubmit={submit}>
        <h2>{title}</h2>
        {mode === 'request' && <label>Lý do hủy<textarea required minLength={3} maxLength={300} rows="2" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
        {showAmount && <label>Số tiền hoàn (₫) — tối đa {vnd(total)}<input type="number" min="0" max={total} required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>}
        {(mode === 'approve' || mode === 'reject' || (mode === 'request' && isAdmin)) &&
          <label>{mode === 'reject' ? 'Lý do từ chối' : 'Ghi chú hoàn tiền (chuyển khoản, mã giao dịch…)'}
            <textarea required={mode === 'reject'} minLength={mode === 'reject' ? 3 : undefined} maxLength={300} rows="2" value={note} onChange={(e) => setNote(e.target.value)} /></label>}
        {mode === 'request' && !isAdmin && <p className="muted small">Yêu cầu sẽ gửi tới admin. Đơn chỉ bị hủy sau khi admin xác nhận hoàn tiền.</p>}
        {mode === 'request' && isAdmin && <p className="muted small">Đơn sẽ bị hủy ngay và ghi nhận khoản hoàn tiền này. Hãy chuyển tiền cho khách trước khi xác nhận.</p>}
        {err && <p className="notice notice--danger">{err}</p>}
        <div className="row">
          <button className="ui-button ui-button--primary" disabled={busy}>{mode === 'reject' ? 'Từ chối yêu cầu' : mode === 'approve' ? 'Xác nhận đã hoàn tiền' : isAdmin ? 'Hủy & xác nhận hoàn tiền' : 'Gửi yêu cầu'}</button>
          <button type="button" className="ui-button ui-button--secondary" onClick={onClose}>Đóng</button>
        </div>
      </form>
    </div>
  );
}
