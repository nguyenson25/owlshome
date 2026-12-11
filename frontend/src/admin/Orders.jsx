import { useEffect, useRef, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { aapi, fmtDateTime, ORDER_STATUS } from './adminApi.js';
import { vnd } from '../api.js';
import { useAuth } from './auth.jsx';
import Pager from './Pager.jsx';

const TABS = [['', 'Tất cả'], ['new', 'Mới'], ['preparing', 'Đang pha chế'], ['delivered', 'Đã giao'], ['cancelled', 'Đã hủy']];

export default function Orders() {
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

  const seq = useRef(0);
  const load = useCallback(() => {
    const my = ++seq.current; // bỏ qua phản hồi cũ đến muộn
    return aapi.orders({ q, status: tab, page }).then((d) => {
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

  const act = async (o, status, ask) => {
    if (ask && !confirm(ask)) return;
    setBusyId(o.id); setErr('');
    try { await aapi.setOrderStatus(o.id, status); await load(); }
    catch (e) { setErr(e.message); } finally { setBusyId(null); }
  };
  const count = (s) => data ? data.counts[s || 'all'] : 0;
  const shown = data?.items;

  return (
    <>
      <div className="admin-head">
        <h1>Đơn đồ uống</h1>
        <form className="admin-search" onSubmit={(e) => { e.preventDefault(); setSp(text ? { q: text } : {}); }}>
          <input placeholder="Tìm theo mã đơn, phòng, khách…" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="ui-button ui-button--secondary">Tìm</button>
        </form>
      </div>
      <div className="tabs">
        {TABS.map(([k, l]) => <button key={k} className={tab === k ? 'is-active' : ''} onClick={() => setTab(k)}>{l} <span>{count(k)}</span></button>)}
      </div>
      {err && <p className="notice notice--danger">{err}</p>}
      {!data && !err && <p className="muted">Đang tải…</p>}
      {shown && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Đơn</th><th>Phòng / Khách</th><th>Món</th><th>Tổng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan="6" className="muted center">Không có đơn nào.</td></tr>}
              {shown.map((o) => (
                <tr key={o.id} className={o.seen ? '' : 'is-new'}>
                  <td><strong>{o.code}</strong><div className="muted small">{fmtDateTime(o.createdAt)}</div></td>
                  <td><strong>{o.roomName}</strong><div className="muted small">{o.guestName} · {o.phone}</div>
                    <div className="muted small">Đặt phòng {o.bookingCode}</div></td>
                  <td>
                    {o.items.map((i, k) => <div key={k}>{i.qty} × {i.name}</div>)}
                    {o.note && <div className="muted small">“{o.note}”</div>}
                  </td>
                  <td>{vnd(o.totalPrice)}</td>
                  <td><span className={'badge badge--' + o.status}>{ORDER_STATUS[o.status]}</span>
                    {o.handledBy && <div className="muted small">bởi {o.handledBy}</div>}</td>
                  <td>
                    <div className="row">
                      {o.status === 'new' && <button className="ui-button ui-button--primary btn-sm" disabled={busyId === o.id} onClick={() => act(o, 'preparing')}>Nhận đơn</button>}
                      {o.status === 'preparing' && <button className="ui-button ui-button--primary btn-sm" disabled={busyId === o.id} onClick={() => act(o, 'delivered')}>Đã giao</button>}
                      {(o.status === 'new' || o.status === 'preparing') && <button className="ui-button ui-button--secondary btn-sm" disabled={busyId === o.id} onClick={() => act(o, 'cancelled', `Hủy đơn ${o.code}?`)}>Hủy</button>}
                      {isAdmin && (o.status === 'cancelled' || o.status === 'delivered') && <button className="ui-button ui-button--secondary btn-sm" disabled={busyId === o.id} onClick={() => act(o, 'new', `Khôi phục đơn ${o.code} về “Mới”?`)}>Khôi phục</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </>
  );
}
