import { useEffect, useMemo, useState } from 'react';
import { aapi, SOURCE } from './adminApi.js';
import { vnd } from '../api.js';
import { addDays, diffDays, monthEnd, monthStart, shortDate, todayVN } from './dates.js';

const pct = (x) => `${Math.round(x * 1000) / 10}%`;
const compact = (n) => n >= 1e9 ? `${+(n / 1e9).toFixed(1)} tỷ` : n >= 1e6 ? `${+(n / 1e6).toFixed(1)} tr` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n));

function presets() {
  const t = todayVN(); const ms = monthStart(t);
  const lastMonthEnd = addDays(ms, -1);
  return [
    ['Tháng này', ms, monthEnd(t)],
    ['Tháng trước', monthStart(lastMonthEnd), lastMonthEnd],
    ['30 ngày qua', addDays(t, -29), t],
    ['30 ngày tới', t, addDays(t, 29)],
    ['Năm nay', `${t.slice(0, 4)}-01-01`, `${t.slice(0, 4)}-12-31`],
  ];
}

// dùng chung cho ba trang: chọn kỳ + tải báo cáo
function useReport() {
  const [range, setRange] = useState(() => { const p = presets()[0]; return { from: p[1], to: p[2] }; });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true; setErr('');
    if (!range.from || !range.to || range.to < range.from) { setErr('Khoảng ngày không hợp lệ'); return; }
    if (diffDays(range.from, range.to) >= 366) { setErr('Chọn tối đa 366 ngày'); return; }
    aapi.report(range.from, range.to).then((d) => live && setData(d)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [range.from, range.to]);
  return { range, setRange, data, err };
}

function Period({ range, setRange }) {
  const ps = presets();
  return (
    <div className="period">
      <div className="tabs" style={{ margin: 0 }}>
        {ps.map(([l, f, t]) => <button key={l} className={range.from === f && range.to === t ? 'is-active' : ''} onClick={() => setRange({ from: f, to: t })}>{l}</button>)}
      </div>
      <div className="period__custom">
        <input type="date" aria-label="Từ ngày" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        <span className="muted">→</span>
        <input type="date" aria-label="Đến ngày" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
      </div>
    </div>
  );
}

// gom theo ngày (kỳ ngắn) hoặc theo tháng (kỳ dài)
function bucket(series) {
  const byMonth = series.length > 62;
  const map = new Map();
  for (const s of series) {
    const k = byMonth ? s.day.slice(0, 7) : s.day;
    const b = map.get(k) || { key: k, label: byMonth ? `T${+k.slice(5)}/${k.slice(2, 4)}` : shortDate(s.day), revenue: 0, paid: 0, nights: 0, available: 0 };
    b.revenue += s.revenue; b.paid += s.paid; b.nights += s.nights; b.available += s.available; map.set(k, b);
  }
  return { rows: [...map.values()], byMonth };
}

function BarChart({ rows, series, fmt, max: fixedMax, label }) {
  const W = 880, H = 280, L = 56, B = 28, T = 12, R = 8;
  const totals = rows.map((r) => series.reduce((s, x) => s + x.get(r), 0));
  const max = fixedMax || Math.max(1, ...totals) * 1.08;
  const bw = (W - L - R) / Math.max(rows.length, 1);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const step = Math.ceil(rows.length / 12);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, 0.25, 0.5, 0.75, 1].map((p) => (
        <g key={p}><line x1={L} x2={W - R} y1={y(max * p)} y2={y(max * p)} stroke="#ebebeb" /><text x={L - 8} y={y(max * p) + 4} textAnchor="end" className="chart__t">{fmt(max * p)}</text></g>
      ))}
      {rows.map((r, i) => {
        let acc = 0;
        return (
          <g key={r.key}>
            <title>{`${r.label}: ${series.map((s) => `${s.name} ${s.fmt ? s.fmt(s.get(r)) : fmt(s.get(r))}`).join(' · ')}`}</title>
            {series.map((s) => {
              const v = s.get(r); const h = (H - T - B) * (v / max); const rect = <rect key={s.name} x={L + i * bw + bw * 0.14} width={bw * 0.72} y={y(acc + v)} height={Math.max(h, 0)} fill={s.color} rx="2" />;
              acc += v; return rect;
            })}
            {i % step === 0 && <text x={L + i * bw + bw / 2} y={H - 8} textAnchor="middle" className="chart__t">{r.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

const Tile = ({ label, value, sub, tone }) => (
  <div className={'tile' + (tone ? ' tile--' + tone : '')}><span className="tile__l">{label}</span><strong className="tile__v">{value}</strong>{sub && <span className="tile__s">{sub}</span>}</div>
);
const Legend = ({ items }) => <div className="legend">{items.map(([c, l]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>;

function Shell({ title, hint, rep, children, extra }) {
  const { range, setRange, data, err } = rep;
  return (
    <>
      <div className="admin-head"><div><h1>{title}</h1><p className="muted" style={{ margin: '4px 0 0' }}>{hint}</p></div>{extra}</div>
      <Period range={range} setRange={setRange} />
      {err && <p className="notice notice--danger">{err}</p>}
      {!data && !err && <p className="muted">Đang tải…</p>}
      {data && children(data)}
    </>
  );
}

const C = { paid: '#15803d', unpaid: '#1d6fb8', occ: '#e0245e' };

export function Earnings() {
  const rep = useReport();
  return (
    <Shell title="Thu nhập" hint="Doanh thu của đơn đã xác nhận, chia đều theo từng đêm lưu trú trong kỳ." rep={rep}>
      {(d) => {
        const { rows, byMonth } = bucket(d.series); const s = d.summary;
        return (
          <>
            <div className="tiles">
              <Tile label="Doanh thu" value={vnd(s.revenue)} sub={`${s.nights} đêm đã bán`} />
              <Tile label="Đã thu tiền" value={vnd(s.paid)} tone="ok" />
              <Tile label="Chưa thu" value={vnd(s.unpaid)} tone={s.unpaid ? 'warn' : ''} />
              <Tile label="Chờ xác nhận (dự kiến)" value={vnd(s.pending)} />
              <Tile label="Đồ uống đã giao" value={vnd(s.drinks)} />
              <Tile label="Đã hoàn tiền" value={vnd(s.refunded)} />
            </div>
            <section className="card tsec">
              <h2>Doanh thu theo {byMonth ? 'tháng' : 'ngày'}</h2>
              <Legend items={[[C.paid, 'Đã thu'], [C.unpaid, 'Chưa thu']]} />
              <BarChart rows={rows} fmt={compact} label="Biểu đồ doanh thu"
                series={[{ name: 'Đã thu', color: C.paid, get: (r) => r.paid, fmt: vnd }, { name: 'Chưa thu', color: C.unpaid, get: (r) => r.revenue - r.paid, fmt: vnd }]} />
            </section>
            <div className="tgrid">
              <section className="card tsec">
                <h2>Theo nguồn đặt</h2>
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>Nguồn</th><th>Số đêm</th><th>Doanh thu</th><th>Tỷ trọng</th></tr></thead>
                  <tbody>
                    {d.sources.length === 0 && <tr><td colSpan="4" className="muted center">Chưa có dữ liệu trong kỳ.</td></tr>}
                    {d.sources.map((x) => <tr key={x.source}><td>{SOURCE[x.source]}</td><td>{x.nights}</td><td>{vnd(x.revenue)}</td><td>{s.revenue ? pct(x.revenue / s.revenue) : '—'}</td></tr>)}
                  </tbody>
                </table></div>
              </section>
              <section className="card tsec">
                <h2>Theo phòng</h2>
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>Phòng</th><th>Doanh thu</th><th>Đã thu</th></tr></thead>
                  <tbody>
                    {d.rooms.map((x) => <tr key={x.id}><td>{x.name}</td><td>{vnd(x.revenue)}</td><td>{vnd(x.paid)}</td></tr>)}
                  </tbody>
                </table></div>
              </section>
            </div>
          </>
        );
      }}
    </Shell>
  );
}

export function Performance() {
  const rep = useReport();
  return (
    <Shell title="Hiệu suất" hint="Công suất phòng và giá bán trung bình. Ngày chủ nhà khóa lịch không tính là phòng có thể bán." rep={rep}>
      {(d) => {
        const { rows, byMonth } = bucket(d.series); const s = d.summary;
        const occ = rows.map((r) => ({ ...r, occ: r.available ? r.nights / r.available : 0 }));
        return (
          <>
            <div className="tiles">
              <Tile label="Công suất phòng" value={pct(s.occupancy)} sub={`${s.nights}/${s.available} đêm`} />
              <Tile label="Giá trung bình / đêm (ADR)" value={vnd(s.adr)} />
              <Tile label="Doanh thu / đêm khả dụng (RevPAR)" value={vnd(s.revpar)} />
              <Tile label="Số đơn (nhận phòng trong kỳ)" value={s.bookings} sub={`${s.confirmed} xác nhận · ${s.pendingBookings} chờ`} />
              <Tile label="Thời gian ở trung bình" value={`${s.avgNights ? s.avgNights.toFixed(1) : 0} đêm`} sub={`${s.avgGuests ? s.avgGuests.toFixed(1) : 0} khách / đơn`} />
              <Tile label="Tỷ lệ hủy" value={pct(s.cancelRate)} sub={`${s.cancelled} đơn hủy`} tone={s.cancelRate > 0.2 ? 'warn' : ''} />
            </div>
            <section className="card tsec">
              <h2>Công suất theo {byMonth ? 'tháng' : 'ngày'}</h2>
              <BarChart rows={occ} max={1} fmt={(v) => pct(v)} label="Biểu đồ công suất"
                series={[{ name: 'Công suất', color: C.occ, get: (r) => r.occ, fmt: pct }]} />
            </section>
            <section className="card tsec">
              <h2>Công suất từng phòng</h2>
              {d.rooms.map((r) => (
                <div key={r.id} className="hbar">
                  <span className="hbar__n">{r.name}</span>
                  <div className="hbar__t"><div className="hbar__f" style={{ width: pct(Math.min(r.occupancy, 1)) }} /></div>
                  <span className="hbar__v">{pct(r.occupancy)} · {r.nights}/{r.available} đêm · ADR {vnd(r.adr)}</span>
                </div>
              ))}
            </section>
          </>
        );
      }}
    </Shell>
  );
}

const csv = (rows) => '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function Reports() {
  const rep = useReport();
  const d = rep.data;
  const exportCsv = () => {
    const s = d.summary;
    download(`bao-cao-${d.from}_${d.to}.csv`, csv([
      ['Báo cáo', d.from, d.to], [],
      ['Chỉ số', 'Giá trị'],
      ['Doanh thu', s.revenue], ['Đã thu', s.paid], ['Chưa thu', s.unpaid], ['Chờ xác nhận (dự kiến)', s.pending], ['Đồ uống đã giao', s.drinks], ['Đã hoàn tiền', s.refunded],
      ['Đêm đã bán', s.nights], ['Đêm khả dụng', s.available], ['Công suất', pct(s.occupancy)], ['ADR', s.adr], ['RevPAR', s.revpar], [],
      ['Phòng', 'Đêm đã bán', 'Đêm khả dụng', 'Công suất', 'ADR', 'Doanh thu', 'Đã thu'],
      ...d.rooms.map((r) => [r.name, r.nights, r.available, pct(r.occupancy), r.adr, r.revenue, r.paid]), [],
      ['Ngày', 'Doanh thu', 'Đã thu', 'Đêm đã bán', 'Đêm khả dụng'],
      ...d.series.map((x) => [x.day, x.revenue, x.paid, x.nights, x.available]),
    ]));
  };
  return (
    <Shell title="Tổng hợp" hint="Bảng tổng hợp theo phòng và theo tháng, tải về dạng CSV (mở bằng Excel)." rep={rep}
      extra={d && <button className="ui-button ui-button--secondary" onClick={exportCsv}>Tải CSV</button>}>
      {(d) => {
        const months = Object.values(d.series.reduce((m, x) => {
          const k = x.day.slice(0, 7); const b = m[k] || (m[k] = { k, revenue: 0, paid: 0, nights: 0, available: 0 });
          b.revenue += x.revenue; b.paid += x.paid; b.nights += x.nights; b.available += x.available; return m;
        }, {}));
        const s = d.summary;
        return (
          <>
            <section className="card tsec">
              <h2>Theo tháng</h2>
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Tháng</th><th>Đêm bán / khả dụng</th><th>Công suất</th><th>ADR</th><th>Doanh thu</th><th>Đã thu</th></tr></thead>
                <tbody>
                  {months.map((m) => (
                    <tr key={m.k}><td>{m.k.slice(5)}/{m.k.slice(0, 4)}</td><td>{m.nights} / {m.available}</td><td>{m.available ? pct(m.nights / m.available) : '—'}</td>
                      <td>{m.nights ? vnd(Math.round(m.revenue / m.nights)) : '—'}</td><td>{vnd(m.revenue)}</td><td>{vnd(m.paid)}</td></tr>
                  ))}
                  <tr className="tr-total"><td>Tổng</td><td>{s.nights} / {s.available}</td><td>{pct(s.occupancy)}</td><td>{vnd(s.adr)}</td><td>{vnd(s.revenue)}</td><td>{vnd(s.paid)}</td></tr>
                </tbody>
              </table></div>
            </section>
            <section className="card tsec">
              <h2>Theo phòng</h2>
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Phòng</th><th>Đêm bán / khả dụng</th><th>Công suất</th><th>ADR</th><th>Doanh thu</th><th>Đã thu</th></tr></thead>
                <tbody>
                  {d.rooms.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.nights} / {r.available}</td><td>{pct(r.occupancy)}</td><td>{r.nights ? vnd(r.adr) : '—'}</td><td>{vnd(r.revenue)}</td><td>{vnd(r.paid)}</td></tr>)}
                </tbody>
              </table></div>
            </section>
            <section className="card tsec">
              <h2>Đơn đặt trong kỳ</h2>
              <p className="muted" style={{ margin: 0 }}>
                {s.bookings} đơn nhận phòng trong kỳ: {s.confirmed} đã xác nhận, {s.pendingBookings} chờ xác nhận, {s.cancelled} đã hủy ({pct(s.cancelRate)}).
                Ở trung bình {s.avgNights ? s.avgNights.toFixed(1) : 0} đêm, {s.avgGuests ? s.avgGuests.toFixed(1) : 0} khách / đơn.
              </p>
            </section>
          </>
        );
      }}
    </Shell>
  );
}
