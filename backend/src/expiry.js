// Đơn chờ xác nhận quá hạn sẽ tự hủy để nhả phòng (đơn đã thu tiền thì không hủy).
import { pool } from './db.js';
import { purgeChats } from './chat.js';

export const HOLD_HOURS = Math.max(0, Math.floor(Number(process.env.PENDING_EXPIRE_HOURS ?? 24)) || 0); // 0 = tắt

// mốc tính hạn: lần tạo đơn, hoặc lần gần nhất nhân viên chuyển đơn về "chờ" (khôi phục)
let last = 0;
export async function expirePending(force = false) {
  if (!HOLD_HOURS) return 0;
  if (!force && Date.now() - last < 15000) return 0;
  last = Date.now();
  const { rowCount } = await pool.query(
    `UPDATE bookings SET status='cancelled', cancel_reason='expired', cancelled_at=now(), seen_at=COALESCE(seen_at, now())
     WHERE status='pending' AND paid_at IS NULL AND source='web'
       AND GREATEST(created_at, COALESCE(handled_at, created_at)) < now() - make_interval(hours => $1::int)`,
    [HOLD_HOURS]);
  return rowCount;
}

export function startExpiry() {
  const run = () => expirePending(true).then((n) => { if (n) console.log(`Đã tự hủy ${n} đơn quá hạn xác nhận`); })
    .catch((e) => console.error('expire:', e.message));
  run();
  const sweepChats = () => purgeChats().catch((e) => console.error('chat purge:', e.message));
  sweepChats(); setInterval(sweepChats, 10 * 60 * 1000).unref();
  setInterval(run, 5 * 60 * 1000).unref();
}
