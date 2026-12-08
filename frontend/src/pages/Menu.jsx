import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { shopApi, vnd } from '../api.js';

const EMOJI = { 'Cà phê': '☕', 'Trà sữa': '🧋', 'Matcha': '🍵', 'Trà trái cây': '🍑' };

export default function Menu() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [cat, setCat] = useState('');
  const [cart, setCart] = useState({}); // { [id]: qty }
  const [form, setForm] = useState({ code: '', phone: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => { shopApi.menu().then(setItems).catch((e) => setErr(e.message)); }, []);
  const cats = useMemo(() => [...new Set((items || []).map((i) => i.category))], [items]);
  const byId = useMemo(() => Object.fromEntries((items || []).map((i) => [i.id, i])), [items]);
  const lines = Object.entries(cart).filter(([id]) => byId[id]).map(([id, qty]) => ({ ...byId[id], qty }));
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);

  const change = (id, d) => setCart((c) => {
    const q = Math.max(0, Math.min(20, (c[id] || 0) + d));
    const n = { ...c }; if (q) n[id] = q; else delete n[id]; return n;
  });
  const up = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setFormErr(''); setBusy(true);
    try {
      const r = await shopApi.order({ ...form, items: lines.map((l) => ({ id: l.id, qty: l.qty })) });
      setDone(r); setCart({});
    } catch (ex) { setFormErr(ex.message); } finally { setBusy(false); }
  };

  if (done) return (
    <div className="container page narrow">
      <div className="card center">
        <div className="success-icon">✓</div>
        <h1>Đã nhận đơn đồ uống</h1>
        <p className="muted">Nhân viên sẽ mang đồ uống đến phòng <strong>{done.roomName}</strong> của bạn.</p>
        <p className="code">{done.code}</p>
        <dl className="summary">
          {done.items.map((i) => <div key={i.name}><dt>{i.name} × {i.qty}</dt><dd>{vnd(i.price * i.qty)}</dd></div>)}
          <div><dt>Tổng cộng</dt><dd>{vnd(done.totalPrice)}</dd></div>
        </dl>
        <p className="muted small">Thanh toán cùng hóa đơn lưu trú khi trả phòng.</p>
        <button className="ui-button ui-button--primary" onClick={() => setDone(null)}>Đặt thêm</button>
      </div>
    </div>
  );

  const shown = (items || []).filter((i) => !cat || i.category === cat);
  const groups = [...new Set(shown.map((i) => i.category))];

  return (
    <div className="container page">
      <Link to="/services" className="muted small">← Dịch vụ</Link>
      <h1 style={{ marginTop: 8 }}>Đồ uống tại phòng</h1>
      <p className="muted">Cà phê, trà sữa, matcha… pha tươi và mang đến tận phòng của bạn. Dành cho khách đã đặt phòng.</p>

      <div className="chips-bar chips-bar--inline">
        <div className="chips">
          <button className={!cat ? 'is-active' : ''} onClick={() => setCat('')}><span>✨</span>Tất cả</button>
          {cats.map((c) => <button key={c} className={cat === c ? 'is-active' : ''} onClick={() => setCat(c)}><span>{EMOJI[c] || '🥤'}</span>{c}</button>)}
        </div>
      </div>

      {err && <p className="notice notice--danger">{err}</p>}
      {!items && !err && <p className="muted">Đang tải…</p>}
      {items?.length === 0 && <div className="empty"><h3>Thực đơn đang được cập nhật</h3></div>}

      <div className="menu-layout">
        <div>
          {groups.map((g) => (
            <section key={g} className="menu-group">
              <h2>{g}</h2>
              <div className="menu-grid">
                {shown.filter((i) => i.category === g).map((i) => (
                  <article key={i.id} className="menu-card">
                    <img src={i.imageUrl} alt={i.name} loading="lazy" />
                    <div className="menu-card__body">
                      <h3>{i.name}</h3>
                      <p className="muted small">{i.description}</p>
                      <div className="menu-card__foot">
                        <strong>{vnd(i.price)}</strong>
                        {cart[i.id] ? (
                          <div className="stepper">
                            <button type="button" onClick={() => change(i.id, -1)} aria-label="Giảm">−</button>
                            <span>{cart[i.id]}</span>
                            <button type="button" onClick={() => change(i.id, 1)} aria-label="Tăng">+</button>
                          </div>
                        ) : (
                          <button type="button" className="ui-button ui-button--secondary btn-add" onClick={() => change(i.id, 1)}>Thêm</button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>

        <form className="card cart" onSubmit={submit}>
          <h2>Đơn của bạn {count > 0 && <span className="muted">({count} món)</span>}</h2>
          {lines.length === 0 && <p className="muted small">Chưa chọn món nào. Hãy bấm “Thêm” ở món bạn thích.</p>}
          {lines.map((l) => (
            <div key={l.id} className="cart__line">
              <div><strong>{l.name}</strong><div className="muted small">{vnd(l.price)} × {l.qty}</div></div>
              <div className="stepper">
                <button type="button" onClick={() => change(l.id, -1)} aria-label="Giảm">−</button>
                <span>{l.qty}</span>
                <button type="button" onClick={() => change(l.id, 1)} aria-label="Tăng">+</button>
              </div>
            </div>
          ))}
          {lines.length > 0 && (
            <>
              <div className="breakdown"><span>Tổng cộng</span><strong>{vnd(total)}</strong></div>
              <p className="muted small">Chỉ đặt được khi đặt phòng đã được xác nhận và từ ngày nhận phòng.</p>
              <label>Mã đặt phòng<input required placeholder="OWLXXXXXXXX" value={form.code} onChange={up('code')} /></label>
              <label>Số điện thoại đã đặt phòng<input required inputMode="tel" value={form.phone} onChange={up('phone')} /></label>
              <label><span>Ghi chú <span className="muted small">(ít đá, ít đường…)</span></span><textarea rows="2" maxLength="300" value={form.note} onChange={up('note')} /></label>
              {formErr && <p className="notice notice--danger">{formErr}</p>}
              <button className="ui-button ui-button--primary ui-button--lg" disabled={busy}>{busy ? 'Đang gửi…' : 'Đặt đồ uống'}</button>
              <p className="muted small">Chưa có đặt phòng? <Link to="/stays" style={{ textDecoration: 'underline' }}>Tìm chỗ nghỉ</Link>. Đồ uống được tính vào hóa đơn khi trả phòng.</p>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
