import { useEffect, useRef, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { aapi, fmtDateTime, STATUS, SOURCE } from './adminApi.js';
import ManualBooking from './ManualBooking.jsx';
import Receipt from '../components/Receipt.jsx';
import { fmtDate, vnd } from '../api.js';
import { useAuth } from './auth.jsx';
import Pager from './Pager.jsx';
import RefundModal from './RefundModal.jsx';
import { Link } from 'react-router-dom';

const CANCEL_BY = { guest: 'Khách tự hủy', staff: 'Nhân viên hủy', expired: 'Tự hủy do quá hạn xác nhận' };
const TABS = [['', 'Tất cả'], ['pending', 'Chờ xác nhận'], ['confirmed', 'Đã xác nhận'], ['cancelled', 'Đã hủy']];

export default function Bookings() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '';
  const [text, setText] = useState(q);
  const [tab, setTab] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [refundFor, setRefundFor] = useState(null);
  const [adding, setAdding] = useState(false);
  const [receipt, setReceipt] = useState(null);

  const seq = useRef(0);
  const load = useCallback(() => {
    const my = ++seq.current; // bỏ qua phản hồi cũ đến muộn
    return aapi.bookings({ q, status: tab, page }).then((d) => {
      if (my !== seq.current) return;
      if (d.items.length === 0 && d.page > 1) return setPage(d.page - 1);
      setData(d); setErr('');
    }).catch((e) => my === seq.current && setErr(e.message));
  }, [q, tab, page]);
  useEffect(() => { setPage(1); }, [q, tab]);
  useEffect(() => { setText(q); load(); }, [load]);
  useEffect(() => {
    const t = setInterval(load, 30000);
    window.addEventListener('bookings-changed', load);
    return () => { clearInterval(t); window.removeEventListener('bookings-changed', load); };
  }, [load]);

  const act = async (b, status, ask) => {
    if (ask && !confirm(ask)) return;
    setBusyId(b.id); setErr('');
    try { await aapi.setStatus(b.id, status); await load(); }
    catch (e) { setErr(e.message); } finally { setBusyId(null); }
  };

  const pay = async (b, paid, ask) => {
    if (ask && !confirm(ask)) return;
    setBusyId(b.id); setErr('');
    try { await aapi.setPaid(b.id, paid); await load(); }
    catch (e) { setErr(e.message); } finally { setBusyId(null); }
  };

  const count = (s) => data ? data.counts[s || 'all'] : 0;
  const shown = data?.items;

  return (
    <>
      <div className="admin-head">
        <h1>Quản lý đặt phòng</h1>
        <button className="ui-button ui-button--primary" onClick={() => setAdding(true)}>+ Thêm đặt phòng</button>
        <form className="admin-search" onSubmit={(e) => { e.preventDefault(); setSp(text ? { q: text } : {}); }}>
          <input placeholder="Tìm theo mã, tên, số điện thoại…" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="ui-button ui-button--secondary">Tìm</button>
        </form>
      </div>
      <div className="tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'is-active' : ''} onClick={() => setTab(k)}>{l} <span>{count(k)}</span></button>
        ))}
      </div>
      {err && <p className="notice notice--danger">{err}</p>}
      {!data && !err && <p className="muted">Đang tải…</p>}
      {shown && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Mã</th><th>Phòng</th><th>Khách</th><th>Lưu trú</th><th>Tổng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan="7" className="muted center">Không có đặt phòng nào.</td></tr>}
              {shown.map((b) => (
                <tr key={b.id} className={b.seen ? '' : 'is-new'}>
                  <td><strong>{b.code}</strong><div className="muted small">{fmtDateTime(b.createdAt)}</div></td>
                  <td>{b.roomName}{b.source !== 'web' && <div><span className="badge badge--source">{SOURCE[b.source]}</span></div>}</td>
                  <td>{b.guestName}<div className="muted small">{b.phone}{b.email ? ' · ' + b.email : ''}</div>
                    <div className="muted small">{b.guests} khách{b.note ? ` · “${b.note}”` : ''}</div></td>
                  <td>{fmtDate(b.checkIn)} → {fmtDate(b.checkOut)}<div className="muted small">{b.nights} đêm</div></td>
                  <td>{vnd(b.totalPrice)}</td>
                  <td><span className={'badge badge--' + b.status}>{STATUS[b.status]}</span>
                    {b.status === 'cancelled' && b.cancelReason && <div className="muted small">{CANCEL_BY[b.cancelReason]}</div>}
                    {b.status !== 'cancelled' && <div style={{ marginTop: 6 }}><span className={'badge ' + (b.paid ? 'badge--occ-paid' : 'badge--occ-booked')}>{b.paid ? 'Đã thanh toán' : 'Chưa thanh toán'}</span></div>}
                    {b.paid && b.paidBy && <div className="muted small">thu bởi {b.paidBy}</div>}
                    {b.handledBy && <div className="muted small">bởi {b.handledBy}</div>}
                    {b.refund?.status === 'requested' && <div style={{ marginTop: 6 }}><span className="badge badge--refund-requested">Chờ duyệt hoàn tiền</span></div>}
                    {b.refund?.status === 'approved' && <div className="muted small">Đã hoàn {vnd(b.refund.amount)}{b.refund.note ? ` · ${b.refund.note}` : ''}</div>}
                    {b.refund?.status === 'rejected' && b.status !== 'cancelled' && <div className="muted small">Hoàn tiền bị từ chối: {b.refund.note}</div>}</td>
                  <td>
                    <div className="row">
                      {b.status !== 'cancelled' && <button className="ui-button ui-button--ghost btn-sm" onClick={() => setReceipt(b)}>Biên nhận</button>}
                      {b.status === 'pending' && <button className="ui-button ui-button--primary btn-sm" disabled={busyId === b.id} onClick={() => act(b, 'confirmed')}>Xác nhận</button>}
                      {b.status !== 'cancelled' && !b.paid && <button className="ui-button ui-button--secondary btn-sm" disabled={busyId === b.id} onClick={() => pay(b, true, `Xác nhận đã thu tiền đơn ${b.code} (${vnd(b.totalPrice)})?`)}>Đã thanh toán</button>}
                      {isAdmin && b.paid && b.status !== 'cancelled' && <button className="ui-button ui-button--ghost btn-sm" disabled={busyId === b.id} onClick={() => pay(b, false, `Bỏ đánh dấu thanh toán đơn ${b.code}?`)}>Bỏ thanh toán</button>}
                      {b.status !== 'cancelled' && b.refund?.status === 'requested' && (isAdmin
                        ? <Link className="ui-button ui-button--primary btn-sm" to="/admin/refunds">Duyệt hoàn tiền</Link>
                        : <span className="muted small">Đã gửi yêu cầu hoàn tiền, chờ admin</span>)}
                      {b.status !== 'cancelled' && b.refund?.status !== 'requested' && (b.paid
                        ? <button className="ui-button ui-button--secondary btn-sm" disabled={busyId === b.id} onClick={() => setRefundFor(b)}>Hủy & hoàn tiền</button>
                        : <button className="ui-button ui-button--secondary btn-sm" disabled={busyId === b.id} onClick={() => act(b, 'cancelled', `Hủy đặt phòng ${b.code}?`)}>Hủy</button>)}
                      {isAdmin && b.status === 'cancelled' && <button className="ui-button ui-button--secondary btn-sm" disabled={busyId === b.id} onClick={() => act(b, 'pending', `Khôi phục ${b.code} về “Chờ xác nhận”?`)}>Khôi phục</button>}
                      {isAdmin && b.status === 'confirmed' && <button className="ui-button ui-button--ghost btn-sm" disabled={busyId === b.id} onClick={() => act(b, 'pending')}>Về chờ</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {receipt && <Receipt booking={receipt} onClose={() => setReceipt(null)} />}
      {adding && <ManualBooking onClose={() => setAdding(false)} onSaved={load} />}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      {refundFor && <RefundModal mode="request" isAdmin={isAdmin} total={refundFor.totalPrice}
        title={`Hủy & hoàn tiền ${refundFor.code}`}
        onSubmit={async ({ reason, amount, note }) => { await aapi.requestRefund(refundFor.id, isAdmin ? { reason, amount, note: note || undefined } : { reason }); await load(); }}
        onClose={() => setRefundFor(null)} />}
      {!isAdmin && <p className="muted small">Nhân viên có thể xác nhận và hủy đặt phòng. Các thay đổi khác cần quyền admin.</p>}
    </>
  );
}
