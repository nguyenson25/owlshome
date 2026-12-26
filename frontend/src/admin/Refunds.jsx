import { useEffect, useState, useCallback, useRef } from 'react';
import { aapi, fmtDateTime } from './adminApi.js';
import { fmtDate, vnd } from '../api.js';
import Pager from './Pager.jsx';
import RefundModal from './RefundModal.jsx';
import { Link } from 'react-router-dom';

const TABS = [['requested', 'Chờ duyệt'], ['approved', 'Đã hoàn tiền'], ['rejected', 'Đã từ chối'], ['', 'Tất cả']];
const LABEL = { requested: 'Chờ duyệt', approved: 'Đã hoàn tiền', rejected: 'Đã từ chối' };

export default function Refunds() {
  const [tab, setTab] = useState('requested');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [modal, setModal] = useState(null); // {mode, row}
  const seq = useRef(0);
  const load = useCallback(() => {
    const my = ++seq.current;
    return aapi.refunds({ status: tab, page }).then((d) => {
      if (my !== seq.current) return;
      if (d.items.length === 0 && d.page > 1) return setPage(d.page - 1);
      setData(d); setErr('');
    }).catch((e) => my === seq.current && setErr(e.message));
  }, [tab, page]);
  useEffect(() => { setPage(1); }, [tab]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { window.addEventListener('bookings-changed', load); return () => window.removeEventListener('bookings-changed', load); }, [load]);

  const decide = (row, mode) => async ({ amount, note }) => {
    await aapi.decideRefund(row.id, mode === 'approve' ? { decision: 'approve', amount, note: note || undefined } : { decision: 'reject', note });
    await load();
  };

  return (
    <>
      <div className="admin-head"><h1>Hoàn tiền</h1></div>
      <div className="tabs">
        {TABS.map(([k, l]) => <button key={k} className={tab === k ? 'is-active' : ''} onClick={() => setTab(k)}>{l} <span>{data ? data.counts[k || 'all'] : 0}</span></button>)}
      </div>
      {err && <p className="notice notice--danger">{err}</p>}
      {!data && !err && <p className="muted">Đang tải…</p>}
      {data && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Đơn</th><th>Khách</th><th>Lý do hủy</th><th>Số tiền</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {data.items.length === 0 && <tr><td colSpan="6" className="muted center">Không có yêu cầu nào.</td></tr>}
              {data.items.map((f) => (
                <tr key={f.id} className={f.seen ? '' : 'is-new'}>
                  <td><Link className="linkbtn" to={'/admin/bookings?q=' + f.bookingCode}><strong>{f.bookingCode}</strong></Link>
                    <div className="muted small">{f.roomName}</div>
                    <div className="muted small">{fmtDate(f.checkIn)} → {fmtDate(f.checkOut)}</div></td>
                  <td>{f.guestName}<div className="muted small">{f.phone}</div></td>
                  <td>{f.reason}<div className="muted small">Gửi bởi {f.requestedBy || '—'} · {fmtDateTime(f.createdAt)}</div></td>
                  <td><strong>{vnd(f.amount)}</strong><div className="muted small">Tổng đơn {vnd(f.totalPrice)}</div></td>
                  <td><span className={'badge badge--refund-' + f.status}>{LABEL[f.status]}</span>
                    {f.decidedBy && <div className="muted small">bởi {f.decidedBy} · {fmtDateTime(f.decidedAt)}</div>}
                    {f.note && <div className="muted small">“{f.note}”</div>}</td>
                  <td>{f.status === 'requested' && (
                    <div className="row">
                      <button className="ui-button ui-button--primary btn-sm" onClick={() => setModal({ mode: 'approve', row: f })}>Duyệt hoàn tiền</button>
                      <button className="ui-button ui-button--secondary btn-sm" onClick={() => setModal({ mode: 'reject', row: f })}>Từ chối</button>
                    </div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      {modal && <RefundModal mode={modal.mode} isAdmin total={modal.row.totalPrice} defaultAmount={modal.row.amount}
        title={(modal.mode === 'approve' ? 'Duyệt hoàn tiền ' : 'Từ chối hoàn tiền ') + modal.row.bookingCode}
        onSubmit={decide(modal.row, modal.mode)} onClose={() => setModal(null)} />}
    </>
  );
}
