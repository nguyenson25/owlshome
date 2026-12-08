import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,   // không treo vô hạn khi DB không kết nối được
  query_timeout: 20000,
  idleTimeoutMillis: 30000,
});
pool.on('error', (e) => console.error('Lỗi kết nối DB:', e.message));
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../db');

export async function migrate() {
  for (let i = 0; i < 20; i++) {
    try { await pool.query('SELECT 1'); break; }
    catch { await new Promise((r) => setTimeout(r, 1500)); }
  }
  for (const f of ['schema.sql', 'seed.sql']) {
    await pool.query(await readFile(path.join(dir, f), 'utf8'));
  }
}
