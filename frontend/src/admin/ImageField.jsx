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
