// Giá theo ngày: room_days.price ghi đè giá mặc định; room_days.blocked = đã khóa lịch.
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDay = (s, n) => ymd(new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400000));
// các đêm của kỳ lưu trú: [checkIn, checkOut)
export function nightsOf(checkIn, checkOut) {
  const out = [];
  for (let d = checkIn; d < checkOut; d = addDay(d, 1)) out.push(d);
  return out;
}

// báo giá một kỳ lưu trú: tổng tiền + danh sách đêm đã khóa
export async function quote(db, room, checkIn, checkOut) {
  const { rows } = await db.query(
    'SELECT day, price, blocked FROM room_days WHERE room_id=$1 AND day >= $2::date AND day < $3::date', [room.id, checkIn, checkOut]);
  const by = new Map(rows.map((r) => [r.day, r]));
  let total = 0; const blocked = []; const nights = nightsOf(checkIn, checkOut);
  for (const d of nights) {
    const r = by.get(d);
    total += r?.price ?? room.price_per_night;
    if (r?.blocked) blocked.push(d);
  }
  return { total, blocked, nights: nights.length };
}
