import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) throw new Error('JWT_SECRET phải có tối thiểu 16 ký tự');

const COST = 11;
export const hashPassword = (p) => bcrypt.hash(p, COST);
export const checkPassword = (p, h) => bcrypt.compare(p, h);
// so sánh với hash giả khi không tìm thấy user để thời gian phản hồi không lộ username
export const DUMMY_HASH = bcrypt.hashSync('dummy-password', COST);

export const TOKEN_TTL = '4h';
export const sign = (u) => jwt.sign({ sub: u.id, tv: u.token_version }, SECRET, { expiresIn: TOKEN_TTL });

export async function requireAuth(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const payload = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', SECRET, { algorithms: ['HS256'] });
    // luôn đọc lại DB để khóa tài khoản / đổi quyền có hiệu lực ngay
    const { rows } = await pool.query('SELECT id, username, full_name, role, active, token_version FROM users WHERE id=$1', [payload.sub]);
    if (!rows[0]?.active || rows[0].token_version !== payload.tv) return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ' });
    req.user = rows[0];
    next();
  } catch {
    res.status(401).json({ error: 'Vui lòng đăng nhập' });
  }
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này' });

// Giới hạn đăng nhập sai: 10 lần / 15 phút / IP
const fails = new Map();
const WINDOW = 15 * 60 * 1000;
setInterval(() => { const now = Date.now(); for (const [k, v] of fails) if (v.reset <= now) fails.delete(k); }, 60000).unref();
export const loginGuard = {
  check(req, res, next) {
    const f = fails.get(req.ip);
    if (f && f.reset > Date.now() && f.n >= 10)
      return res.status(429).json({ error: 'Đăng nhập sai quá nhiều lần. Thử lại sau ít phút.' });
    next();
  },
  fail(req) {
    const f = fails.get(req.ip);
    if (!f || f.reset <= Date.now()) fails.set(req.ip, { n: 1, reset: Date.now() + WINDOW });
    else f.n++;
  },
  reset(req) { fails.delete(req.ip); },
};

export async function ensureAdmin() {
  const { rows } = await pool.query('SELECT 1 FROM users LIMIT 1');
  if (rows.length) return;
  const username = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!username || password.length < 8) {
    console.warn('Chưa có user nào. Đặt ADMIN_USERNAME và ADMIN_PASSWORD (>= 8 ký tự) trong .env để tạo admin đầu tiên.');
    return;
  }
  await pool.query(
    `INSERT INTO users (username,password_hash,full_name,role) VALUES ($1,$2,$3,'admin')`,
    [username, await hashPassword(password), 'Quản trị viên']);
  console.log(`Đã tạo admin đầu tiên: ${username}`);
}
