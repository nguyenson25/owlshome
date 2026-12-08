// Chuẩn hóa SĐT Việt Nam: bỏ khoảng trắng/dấu, +84912… hoặc 84912… -> 0912…
export function normPhone(s) {
  let p = String(s).replace(/[^\d+]/g, '');
  if (/^\+84\d{9}$/.test(p)) p = '0' + p.slice(3);
  else if (/^84\d{9}$/.test(p)) p = '0' + p.slice(2);
  return p;
}
