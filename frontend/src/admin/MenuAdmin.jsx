import { useEffect, useState } from 'react';
import { aapi } from './adminApi.js';
import { vnd } from '../api.js';
import ImageField from './ImageField.jsx';

const EMPTY = { name: '', category: 'Cà phê', description: '', price: 35000, imageUrl: '/images/drink-placeholder.svg', available: true, sortOrder: 100 };
const SUGGEST = ['Cà phê', 'Trà sữa', 'Matcha', 'Trà trái cây', 'Sinh tố', 'Nước ép'];

export default function MenuAdmin() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(null);
  const load = () => aapi.menu().then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async (e) => {
    e.preventDefault(); setErr('');
    const b = { name: edit.name, category: edit.category, description: edit.description,
      price: Number(edit.price), imageUrl: edit.imageUrl, available: edit.available, sortOrder: Number(edit.sortOrder) };
    try { edit.id ? await aapi.updateMenu(edit.id, b) : await aapi.createMenu(b); setEdit(null); load(); }
    catch (ex) { setErr(ex.message); }
  };
  const toggle = async (m) => { try { await aapi.updateMenu(m.id, { available: !m.available }); load(); } catch (ex) { setErr(ex.message); } };

  return (
    <>
      <div className="admin-head">
        <h1>Thực đơn đồ uống</h1>
        <button className="ui-button ui-button--primary" onClick={() => { setErr(''); setEdit(EMPTY); }}>+ Thêm món</button>
      </div>
      {err && !edit && <p className="notice notice--danger">{err}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Món</th><th>Nhóm</th><th>Giá</th><th>Thứ tự</th><th>Trạng thái</th><th></th></tr></thead>
          <tbody>
            {!rows && <tr><td colSpan="6" className="muted">Đang tải…</td></tr>}
            {rows?.map((m) => (
              <tr key={m.id}>
                <td><div className="row" style={{ flexWrap: 'nowrap' }}><img className="thumb" src={m.imageUrl} alt="" />
                  <div><strong>{m.name}</strong><div className="muted small">{m.description}</div></div></div></td>
                <td>{m.category}</td><td>{vnd(m.price)}</td><td>{m.sortOrder}</td>
                <td><span className={'badge ' + (m.available ? 'badge--confirmed' : 'badge--cancelled')}>{m.available ? 'Đang bán' : 'Tạm hết'}</span></td>
                <td><div className="row">
                  <button className="ui-button ui-button--secondary btn-sm" onClick={() => { setErr(''); setEdit({ ...m }); }}>Sửa</button>
                  <button className="ui-button ui-button--secondary btn-sm" onClick={() => toggle(m)}>{m.available ? 'Tạm hết' : 'Mở bán'}</button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit && (
        <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && setEdit(null)}>
          <form className="card modal__box modal__box--wide form-grid" onSubmit={save}>
            <h2 style={{ gridColumn: '1/-1', margin: 0 }}>{edit.id ? 'Sửa món' : 'Thêm món'}</h2>
            <label>Tên món<input required value={edit.name} onChange={set('name')} /></label>
            <label>Nhóm<input required list="menu-cats" value={edit.category} onChange={set('category')} />
              <datalist id="menu-cats">{SUGGEST.map((s) => <option key={s} value={s} />)}</datalist></label>
            <label style={{ gridColumn: '1/-1' }}>Mô tả<textarea rows="2" maxLength="500" value={edit.description} onChange={set('description')} /></label>
            <label>Giá (₫)<input type="number" min="0" step="1000" required value={edit.price} onChange={set('price')} /></label>
            <label>Thứ tự hiển thị<input type="number" min="0" required value={edit.sortOrder} onChange={set('sortOrder')} /></label>
            <div style={{ gridColumn: '1/-1' }}><ImageField value={edit.imageUrl} onChange={(url) => setEdit({ ...edit, imageUrl: url })} label="Ảnh món" /></div>
            <label className="check" style={{ gridColumn: '1/-1' }}><input type="checkbox" checked={edit.available} onChange={set('available')} /> Đang bán (hiển thị cho khách)</label>
            {err && <p className="notice notice--danger" style={{ gridColumn: '1/-1' }}>{err}</p>}
            <div className="row" style={{ gridColumn: '1/-1' }}>
              <button className="ui-button ui-button--primary">Lưu</button>
              <button type="button" className="ui-button ui-button--secondary" onClick={() => setEdit(null)}>Hủy</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
