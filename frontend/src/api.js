async function req(path, opts) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch('/api' + path, { headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal, ...opts });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Máy chủ không phản hồi, vui lòng thử lại sau.' : 'Không kết nối được máy chủ.');
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Đã có lỗi xảy ra');
  return data;
}
const qs = (o) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => v && p.set(k, v));
  return p.toString();
};
export const api = {
  rooms: (f = {}) => req('/rooms?' + qs(f)),
  meta: () => req('/rooms/meta'),
  room: (slug) => req('/rooms/' + slug),
  book: (body) => req('/bookings', { method: 'POST', body: JSON.stringify(body) }),
  lookup: (body) => req('/bookings/lookup', { method: 'POST', body: JSON.stringify(body) }),
  cancel: (body) => req('/bookings/cancel', { method: 'POST', body: JSON.stringify(body) }),
};
export const vnd = (n) => new Intl.NumberFormat('vi-VN').format(n) + '₫';
export const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('vi-VN') : '';
export const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
export const todayStr = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return iso(d); };
export const shopApi = {
  menu: () => req('/menu'),
  order: (body) => req('/orders', { method: 'POST', body: JSON.stringify(body) }),
};
