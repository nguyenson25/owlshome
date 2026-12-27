const KEY = 'owls_admin_token';
export const token = {
  get: () => localStorage.getItem(KEY),
  set: (t) => localStorage.setItem(KEY, t),
  clear: () => localStorage.removeItem(KEY),
};

async function areq(path, opts = {}) {
  const t = token.get();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch('/api/admin' + path, {
      ...opts, signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) },
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Máy chủ không phản hồi, vui lòng thử lại sau.' : 'Không kết nối được máy chủ.');
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') {
    token.clear();
    window.dispatchEvent(new Event('admin-logout'));
  }
  if (!res.ok) throw new Error(data.error || 'Đã có lỗi xảy ra');
  return data;
}
const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const aapi = {
  login: (b) => areq('/login', json('POST', b)),
  me: () => areq('/me'),
  changePassword: (b) => areq('/change-password', json('POST', b)),
  logoutAll: () => areq('/logout-all', { method: 'POST' }),
  notifications: () => areq('/notifications'),
  readNotifications: () => areq('/notifications/read', { method: 'POST' }),
  bookings: (q = {}) => areq('/bookings?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v))),
  setStatus: (id, status) => areq(`/bookings/${id}/status`, json('PATCH', { status })),
  setPaid: (id, paid) => areq(`/bookings/${id}/payment`, json('PATCH', { paid })),
  requestRefund: (id, b) => areq(`/bookings/${id}/refund`, json('POST', b)),
  refunds: (q = {}) => areq('/refunds?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v))),
  decideRefund: (id, b) => areq('/refunds/' + id, json('PATCH', b)),
  chats: () => areq('/chats'),
  chatMessages: (id, after = 0) => areq(`/chats/${id}/messages?after=${after}`),
  sendChat: (id, body) => areq(`/chats/${id}/messages`, json('POST', { body })),
  createBooking: (b) => areq('/bookings', json('POST', b)),
  roomOptions: () => areq('/room-options'),
  roomDays: (id, from, to) => areq(`/rooms/${id}/days?from=${from}&to=${to}`),
  setRoomDays: (id, b) => areq(`/rooms/${id}/days`, json('PUT', b)),
  today: () => areq('/today'),
  createTask: (b) => areq('/tasks', json('POST', b)),
  setTask: (id, done) => areq('/tasks/' + id, json('PATCH', { done })),
  deleteTask: (id) => areq('/tasks/' + id, { method: 'DELETE' }),
  report: (from, to) => areq(`/reports?from=${from}&to=${to}`),
  rooms: () => areq('/rooms'),
  roomBookings: (id, from, to) => areq(`/rooms/${id}/bookings?from=${from}&to=${to}`),
  createRoom: (b) => areq('/rooms', json('POST', b)),
  updateRoom: (id, b) => areq('/rooms/' + id, json('PATCH', b)),
  deleteRoom: (id) => areq('/rooms/' + id, { method: 'DELETE' }),
  orders: (q = {}) => areq('/orders?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v))),
  setOrderStatus: (id, status) => areq(`/orders/${id}/status`, json('PATCH', { status })),
  menu: () => areq('/menu'),
  createMenu: (b) => areq('/menu', json('POST', b)),
  updateMenu: (id, b) => areq('/menu/' + id, json('PATCH', b)),
  users: () => areq('/users'),
  createUser: (b) => areq('/users', json('POST', b)),
  updateUser: (id, b) => areq('/users/' + id, json('PATCH', b)),
};
// Upload ảnh từ máy tính: gửi file nhị phân trực tiếp (không cần multipart)
export async function uploadImage(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Chỉ nhận ảnh JPG, PNG hoặc WebP');
  if (file.size > 5 * 1024 * 1024) throw new Error('Ảnh quá lớn (tối đa 5MB)');
  const res = await fetch('/api/admin/uploads', {
    method: 'POST',
    headers: { 'Content-Type': file.type, Authorization: 'Bearer ' + token.get() },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { token.clear(); window.dispatchEvent(new Event('admin-logout')); }
  if (!res.ok) throw new Error(data.error || 'Tải ảnh thất bại');
  return data.url;
}
export const ORDER_STATUS = { new: 'Mới', preparing: 'Đang pha chế', delivered: 'Đã giao', cancelled: 'Đã hủy' };
export const fmtDateTime = (s) => s ? new Date(s).toLocaleString('vi-VN') : '';
export const OCCUPANCY = { free: 'Trống', booked: 'Đã đặt', paid: 'Đã thanh toán' };
export const ROLE = { admin: 'Admin', staff: 'Nhân viên' };
export const STATUS = { pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', cancelled: 'Đã hủy' };
export const SOURCE = { web: 'Website', direct: 'Trực tiếp', airbnb: 'Airbnb', booking: 'Booking.com', other: 'Khác' };
