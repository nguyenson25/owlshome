// Đơn chờ xác nhận quá hạn sẽ tự hủy để nhả phòng (đơn đã thu tiền thì không hủy).
import { pool } from './db.js';

export const HOLD_HOURS = Math.max(0, Number(process.env.PENDING_EXPIRE_HOURS ?? 24) || 0); // 0 = tắt

// mốc tính hạn: lần tạo đơn, hoặc lần gần nhất nhân viên chuyển đơn về "chờ" (khôi phục)
export async function expirePending() {
  if (!HOLD_HOURS) return 0;
  const { rowCount } = await pool.query(
    `UPDATE bookings SET status='cancelled', cancel_reason='expired', cancelled_at=now(), seen_at=COALESCE(seen_at, now())
     WHERE status='pending' AND paid_at IS NULL
       AND GREATEST(created_at, COALESCE(handled_at, created_at)) < now() - make_interval(hours => $1::int)`,
    [HOLD_HOURS]);
  return rowCount;
}

export function startExpiry() {
  const run = () => expirePending().then((n) => { if (n) console.log(`Đã tự hủy ${n} đơn quá hạn xác nhận`); })
    .catch((e) => console.error('expire:', e.message));
  run();
  setInterval(run, 5 * 60 * 1000).unref();
}
