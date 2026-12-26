import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { aapi, SOURCE } from './adminApi.js';
import { useAuth } from './auth.jsx';
import { fmtDate, vnd } from '../api.js';
import { addDays } from './dates.js';
import ManualBooking from './ManualBooking.jsx';

const Stat = ({ n, label, to, tone }) => {
  const body = <><strong>{n}</strong><span>{label}</span></>;
  return to ? <Link to={to} className={'tstat' + (tone ? ' tstat--' + tone : '')}>{body}</Link> : <div className={'tstat' + (tone ? ' tstat--' + tone : '')}>{body}</div>;
};

function GuestRow({ b, onClean, hint }) {
  return (
    <li className="tlist__row">
      <div className="tlist__main">
        <strong>{b.guestName}</strong> · {b.roomName}
        <div className="muted small">
          {b.guests} khách · {fmtDate(b.checkIn)} → {fmtDate(b.checkOut)} ({b.nights} đêm)
          {b.phone ? ` · ${b.phone}` : ''}{b.source !== 'web' ? ` · ${SOURCE[b.source]}` : ''}
        </div>
        {b.note && <div className="muted small">“{b.note}”</div>}
      </div>
      <div className="tlist__side">
        <span className={'badge ' + (b.paid ? 'badge--occ-paid' : 'badge--occ-booked')}>{b.paid ? 'Đã thanh toán' : `Chưa thu ${vnd(b.totalPrice)}`}</span>
        {b.status === 'pending' && <span className="badge badge--pending">Chờ xác nhận</span>}
        {hint}
        {onClean && <button className="ui-button ui-button--secondary btn-sm" onClick={() => onClean(b)}>Đặt dọn phòng</button>}
        <Link className="linkbtn small" to={'/admin/bookings?q=' + b.code}>{b.code}</Link>
      </div>
    </li>
  );
}

function Section({ title, count, children, empty }) {
  return (
    <section className="card tsec">
      <h2>{title}{count != null && <span className="tsec__n">{count}</span>}</h2>
      {count === 0 ? <p className="muted">{empty}</p> : children}
    </section>
  );
}

export default function Today() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => aapi.today().then((x) => { setD(x); setErr(''); setDue((v) => v || x.date); }).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const run = async (fn) => { try { await fn(); await load(); } catch (e) { setErr(e.message); } };
  const addTask = (e) => { e.preventDefault(); run(async () => { await aapi.createTask({ title, dueDate: due || d.date }); setTitle(''); }); };
  const addClean = (b) => run(() => aapi.createTask({ title: `Dọn phòng ${b.roomName} cho khách ${b.guestName}`, dueDate: d.date, bookingId: b.id }));
  const confirm_ = (b) => run(() => aapi.setStatus(b.id, 'confirmed'));

  if (!d) return <>{err ? <p className="notice notice--danger">{err}</p> : <p className="muted">Đang tải…</p>}</>;
  const todo = d.tasks.length + d.openRefunds;
  const dateLabel = new Date(d.date + 'T00:00:00').toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <>
      <div className="admin-head">
        <div><h1>Hôm nay</h1><p className="muted" style={{ margin: '4px 0 0' }}>{dateLabel}</p></div>
        <button className="ui-button ui-button--primary" onClick={() => setAdding(true)}>+ Thêm đặt phòng</button>
      </div>
      {err && <p className="notice notice--danger">{err}</p>}

      <div className="tstats">
        <Stat n={d.newBookings.length} label="Đặt mới" tone={d.newBookings.length ? 'hot' : ''} to="/admin/bookings" />
        <Stat n={d.arrivals.length} label="Khách đến hôm nay" />
        <Stat n={d.departures.length} label="Khách trả phòng" />
        <Stat n={d.inHouse} label="Phòng đang có khách" />
        <Stat n={todo} label="Việc cần làm" tone={todo ? 'hot' : ''} />
      </div>

      <div className="tgrid">
        <div className="tcol">
          <Section title="Lượt đặt mới" count={d.newBookings.length} empty="Chưa có lượt đặt mới nào.">
            <ul className="tlist">
              {d.newBookings.map((b) => (
                <GuestRow key={b.id} b={b} hint={!b.seen && <span className="badge badge--new">Mới</span>} />
              ))}
            </ul>
            {d.pendingCount > 0 && <p className="small" style={{ margin: '10px 0 0' }}><Link className="linkbtn" to="/admin/bookings">{d.pendingCount} đơn đang chờ xác nhận →</Link></p>}
          </Section>

          <Section title="Khách đến hôm nay" count={d.arrivals.length} empty="Hôm nay không có khách nhận phòng.">
            <ul className="tlist">
              {d.arrivals.map((b) => (
                <GuestRow key={b.id} b={b} onClean={addClean}
                  hint={b.status === 'pending' ? <button className="ui-button ui-button--primary btn-sm" onClick={() => confirm_(b)}>Xác nhận</button> : <span className="muted small">Nhận phòng từ 14:00</span>} />
              ))}
            </ul>
          </Section>

          <Section title="Khách trả phòng hôm nay" count={d.departures.length} empty="Hôm nay không có khách trả phòng.">
            <ul className="tlist">
              {d.departures.map((b) => <GuestRow key={b.id} b={b} hint={<span className="muted small">Trả phòng trước 12:00</span>} />)}
            </ul>
          </Section>
        </div>

        <div className="tcol">
          <section className="card tsec">
            <h2>Việc cần làm<span className="tsec__n">{d.tasks.length}</span></h2>
            {(d.newOrders > 0 || d.openRefunds > 0) && (
              <div className="talerts">
                {d.newOrders > 0 && <Link to="/admin/orders" className="talert">🥤 {d.newOrders} đơn đồ uống mới cần xử lý</Link>}
                {isAdmin && d.openRefunds > 0 && <Link to="/admin/refunds" className="talert">💸 {d.openRefunds} yêu cầu hoàn tiền chờ duyệt</Link>}
              </div>
            )}
            {d.tasks.length === 0 && <p className="muted">Không còn việc nào cho hôm nay 🎉</p>}
            <ul className="ttasks">
              {d.tasks.map((t) => <TaskRow key={t.id} t={t} today={d.date} run={run} />)}
            </ul>
            <form className="tadd" onSubmit={addTask}>
              <input required minLength={2} maxLength={200} placeholder="Thêm việc (vd: Đặt dọn phòng cho đơn OWL…)" value={title} onChange={(e) => setTitle(e.target.value)} />
              <input type="date" aria-label="Hạn" value={due} onChange={(e) => setDue(e.target.value)} />
              <button className="ui-button ui-button--primary btn-sm">Thêm</button>
            </form>
          </section>

          {d.upcomingTasks.length > 0 && (
            <section className="card tsec">
              <h2>Sắp tới (7 ngày)<span className="tsec__n">{d.upcomingTasks.length}</span></h2>
              <ul className="ttasks">{d.upcomingTasks.map((t) => <TaskRow key={t.id} t={t} today={d.date} run={run} />)}</ul>
            </section>
          )}
          {d.doneTasks.length > 0 && (
            <section className="card tsec">
              <h2>Đã hoàn thành hôm nay<span className="tsec__n">{d.doneTasks.length}</span></h2>
              <ul className="ttasks">{d.doneTasks.map((t) => <TaskRow key={t.id} t={t} today={d.date} run={run} />)}</ul>
            </section>
          )}
        </div>
      </div>
      {adding && <ManualBooking checkIn={d.date} checkOut={addDays(d.date, 1)} onClose={() => setAdding(false)} onSaved={load} />}
    </>
  );
}

function TaskRow({ t, today, run }) {
  const late = !t.done && t.dueDate < today;
  return (
    <li className={'ttask' + (t.done ? ' is-done' : '')}>
      <label>
        <input type="checkbox" checked={t.done} onChange={() => run(() => aapi.setTask(t.id, !t.done))} />
        <span>
          {t.title}
          <span className="muted small ttask__meta">
            {t.bookingCode && <> · {t.bookingCode}</>}
            {late && <b className="ttask__late"> · Quá hạn từ {fmtDate(t.dueDate)}</b>}
            {!t.done && t.dueDate > today && <> · {fmtDate(t.dueDate)}</>}
            {t.done && t.doneBy && <> · {t.doneBy}</>}
          </span>
        </span>
      </label>
      {t.kind === 'custom' && !t.done && <button className="linkbtn small" onClick={() => confirm('Xóa việc này?') && run(() => aapi.deleteTask(t.id))}>Xóa</button>}
    </li>
  );
}
