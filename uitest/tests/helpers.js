import { vi } from 'vitest';
// fetch giả: routes = { 'METHOD /path': (body, headers) => [status, json] } (khớp theo tiền tố, bỏ query)
export function mockFetch(routes) {
  const calls = [];
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase(); const path = String(url).split('?')[0];
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, url: String(url), body, headers: opts.headers });
    const h = routes[`${method} ${path}`] || Object.entries(routes).find(([k]) => k === `${method} ${path}`)?.[1];
    if (!h) return new Response(JSON.stringify({ error: 'no route ' + method + ' ' + path }), { status: 500 });
    const [status, json] = typeof h === 'function' ? await h(body, opts.headers, String(url)) : h;
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}
