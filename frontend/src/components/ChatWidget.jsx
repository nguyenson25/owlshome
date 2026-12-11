import { useCallback, useEffect, useRef, useState } from 'react';

const KEY = 'owls_chat';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const fmtTime = (s) => new Date(s).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

async function creq(path, { token, ...opts } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch('/api/chat' + path, {
      ...opts, signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(token ? { 'x-chat-token': token } : {}) },
    });
  } catch (e) {
    throw Object.assign(new Error(e.name === 'AbortError' ? 'Máy chủ không phản hồi.' : 'Không kết nối được máy chủ.'), { status: 0 });
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Đã có lỗi xảy ra'), { status: res.status });
  return data;
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [sess, setSess] = useState(load); // { token, name }
  const [msgs, setMsgs] = useState([]);
  const [expiresAt, setExpiresAt] = useState(null);
  const [unread, setUnread] = useState(0);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [form, setForm] = useState({ name: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const last = useRef(0);
  const openRef = useRef(false);
  const list = useRef(null);
  openRef.current = open;

  const reset = useCallback((msg) => {
    localStorage.removeItem(KEY); setSess(null); setMsgs([]); last.current = 0; setUnread(0); setErr(msg || '');
  }, []);

  const poll = useCallback(async () => {
    if (!sess) return;
    try {
      const d = await creq('/messages?after=' + last.current, { token: sess.token });
      setExpiresAt(d.expiresAt);
      if (d.messages.length) {
        last.current = d.messages[d.messages.length - 1].id;
        setMsgs((m) => [...m, ...d.messages.filter((x) => !m.some((y) => y.id === x.id))]);
        if (!openRef.current) setUnread((n) => n + d.messages.filter((x) => x.sender === 'admin').length);
      }
      setErr('');
    } catch (e) { if (e.status === 410 || e.status === 401) reset(e.message); else setErr(e.message); }
  }, [sess, reset]);

  useEffect(() => {
    if (!sess) return;
    poll();
    const t = setInterval(poll, open ? 4000 : 20000);
    return () => clearInterval(t);
  }, [sess, open, poll]);
  useEffect(() => { if (open) setUnread(0); }, [open, msgs.length]);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs.length, open]);

  const start = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const d = await creq('/start', { method: 'POST', body: JSON.stringify(form) });
      const s = { token: d.token, name: d.name };
      localStorage.setItem(KEY, JSON.stringify(s));
      last.current = 0; setMsgs([]); setSess(s);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      const m = await creq('/messages', { method: 'POST', token: sess.token, body: JSON.stringify({ body }) });
      setText(''); setErr('');
      last.current = Math.max(last.current, m.id);
      setMsgs((x) => x.some((y) => y.id === m.id) ? x : [...x, m]);
    } catch (e2) { if (e2.status === 410) reset(e2.message); else setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <div className="chatw">
      {open && (
        <div className="chatw__panel" role="dialog" aria-label="Chat với Owl’s Night">
          <div className="chatw__head">
            <div><strong>Chat với Owl’s Night</strong>
              <span>{sess ? `Xin chào ${sess.name}` : 'Chúng tôi sẽ phản hồi sớm nhất có thể'}</span></div>
            <button onClick={() => setOpen(false)} aria-label="Đóng">✕</button>
          </div>
          {!sess ? (
            <form className="chatw__start" onSubmit={start}>
              <p>Nhập tên và số điện thoại để bắt đầu trò chuyện.</p>
              <label>Họ và tên
                <input value={form.name} maxLength={60} required autoFocus onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label>Số điện thoại
                <input value={form.phone} type="tel" inputMode="tel" required onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
              {err && <p className="chatw__err" role="alert">{err}</p>}
              <button className="chatw__btn" disabled={busy}>{busy ? 'Đang mở…' : 'Bắt đầu chat'}</button>
              <small>Cuộc trò chuyện được lưu 48 giờ kể từ tin nhắn cuối. Nhập lại đúng tên và số điện thoại này để xem lại.</small>
            </form>
          ) : (
            <>
              <div className="chatw__list" ref={list}>
                {msgs.length === 0 && <p className="chatw__empty">Hãy gửi tin nhắn đầu tiên cho chúng tôi 👋</p>}
                {msgs.map((m) => (
                  <div key={m.id} className={'chatw__msg chatw__msg--' + m.sender}>
                    <div>{m.body}</div>
                    <span>{m.sender === 'admin' ? (m.staff || 'Owl’s Night') + ' · ' : ''}{fmtTime(m.createdAt)}</span>
                  </div>
                ))}
              </div>
              {err && <p className="chatw__err" role="alert">{err}</p>}
              <form className="chatw__send" onSubmit={send}>
                <input value={text} maxLength={1000} placeholder="Nhập tin nhắn…" onChange={(e) => setText(e.target.value)} aria-label="Tin nhắn" />
                <button className="chatw__btn" disabled={busy || !text.trim()}>Gửi</button>
              </form>
              <div className="chatw__foot">
                {expiresAt && <>Lưu đến {new Date(expiresAt).toLocaleString('vi-VN')} · </>}
                <button type="button" onClick={() => confirm('Thoát khỏi cuộc trò chuyện trên thiết bị này?') && reset()}>Thoát chat</button>
              </div>
            </>
          )}
        </div>
      )}
      <button className="chatw__fab" onClick={() => setOpen(!open)} aria-label={open ? 'Đóng chat' : 'Mở chat'} aria-expanded={open}>
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>
        {unread > 0 && !open && <span className="chatw__dot">{unread > 9 ? '9+' : unread}</span>}
      </button>
    </div>
  );
}
