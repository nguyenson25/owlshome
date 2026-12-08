// Giới hạn số request theo IP (bộ nhớ trong tiến trình; đủ cho một instance backend)
export function rateLimit({ max, windowMs, message = 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.' }) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset <= now) hits.delete(k); }, 60000).unref();
  return (req, res, next) => {
    const now = Date.now(); const h = hits.get(req.ip);
    if (!h || h.reset <= now) hits.set(req.ip, { n: 1, reset: now + windowMs });
    else if (++h.n > max) return res.status(429).json({ error: message });
    next();
  };
}
