// Khởi động API thật (child process) trên DB test rồi chạy toàn bộ test bằng node:test
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';

const PORT = process.env.PORT || '4100';
const server = spawn('node', ['src/server.js'], { stdio: ['ignore', 'inherit', 'inherit'], env: process.env });
let up = false;
for (let i = 0; i < 80 && !up; i++) {
  try { up = (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok; } catch { /* chờ */ }
  if (!up) await new Promise((r) => setTimeout(r, 500));
}
if (!up) { console.error('API không khởi động được'); server.kill(); process.exit(2); }

const files = ['unit', 'it'].flatMap((d) => readdirSync(`test/${d}`).filter((f) => f.endsWith('.test.js')).map((f) => `test/${d}/${f}`));
const filter = (process.env.TEST_ARGS || '').split(' ').filter(Boolean);
const t = spawn('node', ['--test', '--test-reporter=spec', '--test-concurrency=1', ...filter, ...files],
  { stdio: 'inherit', env: { ...process.env, API_URL: `http://127.0.0.1:${PORT}` } });
t.on('exit', (code) => { server.kill(); process.exit(code ?? 1); });
