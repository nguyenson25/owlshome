import { useRef, useState } from 'react';
import { uploadImage } from './adminApi.js';

// Chọn ảnh từ máy tính, tải lên server và trả về đường dẫn qua onChange
export default function ImageField({ value, onChange, label = 'Ảnh' }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr(''); setBusy(true);
    try { onChange(await uploadImage(file)); }
    catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return (
    <div className="imgfield">
      <span className="imgfield__label">{label}</span>
      <div className="imgfield__row">
        {value ? <img src={value} alt="Xem trước" /> : <div className="imgfield__empty">Chưa có ảnh</div>}
        <div>
          <button type="button" className="ui-button ui-button--secondary btn-sm" onClick={() => input.current.click()} disabled={busy}>
            {busy ? 'Đang tải lên…' : value ? 'Đổi ảnh' : 'Chọn ảnh từ máy tính'}
          </button>
          <p className="muted small" style={{ margin: '6px 0 0' }}>JPG, PNG hoặc WebP, tối đa 5MB.</p>
          {err && <p className="notice notice--danger" style={{ marginTop: 6 }}>{err}</p>}
        </div>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pick} />
    </div>
  );
}

// Nhiều ảnh phụ: chọn nhiều file một lần, xóa, đổi thứ tự (ảnh đầu hiện ngay sau ảnh bìa)
export function GalleryField({ value, onChange, max = 10, label = 'Ảnh phụ' }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const add = async (e) => {
    const files = [...(e.target.files || [])].slice(0, max - value.length);
    e.target.value = '';
    if (!files.length) return;
    setErr(''); setBusy(true);
    const urls = [];
    try { for (const f of files) urls.push(await uploadImage(f)); }
    catch (ex) { setErr(ex.message); } finally { setBusy(false); if (urls.length) onChange([...value, ...urls]); }
  };
  const move = (i, d) => { const a = [...value]; [a[i], a[i + d]] = [a[i + d], a[i]]; onChange(a); };
  return (
    <div className="gal">
      <span className="imgfield__label">{label} ({value.length}/{max})</span>
      {value.length > 0 && (
        <div className="gal__grid">
          {value.map((u, i) => (
            <div className="gal__item" key={u + i}>
              <img src={u} alt={`Ảnh ${i + 1}`} />
              <button type="button" className="gal__x" aria-label={`Xóa ảnh ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
              <div className="gal__mv">
                {i > 0 && <button type="button" aria-label="Chuyển lên trước" onClick={() => move(i, -1)}>‹</button>}
                {i < value.length - 1 && <button type="button" aria-label="Chuyển ra sau" onClick={() => move(i, 1)}>›</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      <div>
        <button type="button" className="ui-button ui-button--secondary btn-sm" onClick={() => input.current.click()} disabled={busy || value.length >= max}>
          {busy ? 'Đang tải lên…' : 'Thêm ảnh từ máy tính'}
        </button>
        <p className="muted small" style={{ margin: '6px 0 0' }}>Chọn được nhiều ảnh cùng lúc. JPG, PNG hoặc WebP, tối đa 5MB mỗi ảnh.</p>
        {err && <p className="notice notice--danger" style={{ marginTop: 6 }}>{err}</p>}
      </div>
      <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp" hidden onChange={add} />
    </div>
  );
}
