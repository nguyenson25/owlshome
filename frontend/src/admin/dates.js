// Tiện ích ngày (theo giờ Việt Nam, chuỗi YYYY-MM-DD)
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const todayVN = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const addDays = (s, n) => ymd(new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400000));
export const diffDays = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
export const monthStart = (s) => s.slice(0, 8) + '01';
export const monthEnd = (s) => ymd(new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0)));
export const shortDate = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
