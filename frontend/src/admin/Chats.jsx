import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { aapi, fmtDateTime } from './adminApi.js';

const hm = (s) => new Date(s).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const ini = (n) => (n || '?').trim().charAt(0).toUpperCase();
const day = (s) => new Date(s).toLocaleDateString('vi-VN');

export default function Chats() {
  const [list, setList] = useState(null);
  const [sel, setSel] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [info, setInfo] = useState(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const last = useRef(0);
  const box = useRef(null);
  const selRef = useRef(null);
  selRef.current = sel;

  const loadList = useCallback(() => aapi.chats().then((d) => {
    setList(d.items);
    window.dispatchEvent(new CustomEvent('chat-unread', { detail: d.unreadSessions }));
  }).catch((e) => setErr(e.message)), []);

  const loadMsgs = useCallback(async (id, reset) => {
    try {
      const d = await aapi.chatMessages(id, reset ? 0 : last.current);
      if (selRef.current !== id) return;
      setInfo(d.session);
      if (reset) { setMsgs(d.messages); } else if (d.messages.length) setMsgs((m) => [...m, ...d.messages.filter((x) => !m.some((y) => y.id === x.id))]);
      if (d.messages.length) { last.current = d.messages[d.messages.length - 1].id; loadList(); }
      setErr('');
    } catch (e) {
      if (selRef.current !== id) return;
      setErr(e.message); setSel(null); setInfo(null); loadList();
    }
  }, [loadList]);

  useEffect(() => { loadList(); const t = setInterval(loadList, 5000); return () => clearInterval(t); }, [loadList]);
  useEffect(() => {
    if (!sel) return;
    last.current = 0; setMsgs([]); setInfo(null);
    loadMsgs(sel, true);
    const t = setInterval(() => loadMsgs(sel, false), 3000);
    return () => clearInterval(t);
  }, [sel, loadMsgs]);
  useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs.length, sel]);

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy || !sel) return;
    setBusy(true);
    try {
      const m = await aapi.sendChat(sel, body);
      setText(''); setErr('');
      last.current = Math.max(last.current, m.id);
      setMsgs((x) => x.some((y) => y.id === m.id) ? x : [...x, m]);
      loadList();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <div className="chatp">
      <h1 className="chatp__title">Tin nhắn khách hàng</h1>
      <div className="chatp__grid">
        <aside className="chatp__side" aria-label="Danh sách chat">
          {list === null && <p className="muted small" style={{ padding: 16 }}>Đang tải…</p>}
          {list?.length === 0 && <p className="muted small" style={{ padding: 16 }}>Chưa có cuộc trò chuyện nào (phiên chat được giữ 48 giờ).</p>}
          {list?.map((s) => (
            <button key={s.id} className={'chatp__item' + (sel === s.id ? ' is-active' : '') + (s.unread ? ' is-unread' : '')} onClick={() => setSel(s.id)}>
              <span className="chatp__av">{ini(s.name)}</span>
              <span className="chatp__txt">
                <span className="chatp__row"><strong>{s.name}</strong><time>{hm(s.lastMessageAt)}</time></span>
                <span className="chatp__phone">{s.phone}</span>
                <span className="chatp__row"><span className="chatp__last">{s.lastSender === 'admin' ? 'Bạn: ' : ''}{s.lastBody || 'Chưa có tin nhắn'}</span>{s.unread > 0 && <em>{s.unread}</em>}</span>
              </span>
            </button>
          ))}
        </aside>
        <section className="chatp__main">
          {!sel ? <div className="chatp__ph"><span>💬</span><p>Chọn một cuộc trò chuyện ở bên trái</p></div> : (
            <>
              <div className="chatp__head">
                <span className="chatp__av chatp__av--lg">{ini(info?.name)}</span>
                <div><strong>{info?.name}</strong>
                  <span className="chatp__sub">{info?.phone}{info && <> · Phiên hết hạn {fmtDateTime(info.expiresAt)}</>}</span></div>
              </div>
              <div className="chatp__msgs" ref={box}>
                {msgs.length === 0 && <p className="muted small">Chưa có tin nhắn.</p>}
                {msgs.map((m, i) => (
                  <Fragment key={m.id}>
                    {(i === 0 || day(msgs[i - 1].createdAt) !== day(m.createdAt)) && <div className="chatp__day">{day(m.createdAt)}</div>}
                    <div className={'chatp__msg chatp__msg--' + m.sender}>
                      <div>{m.body}</div>
                      <span>{m.sender === 'admin' && m.staff ? m.staff + ' · ' : ''}{hm(m.createdAt)}</span>
                    </div>
                  </Fragment>
                ))}
              </div>
              {err && <p className="chatp__err" role="alert">{err}</p>}
              <form className="chatp__send" onSubmit={send}>
                <input value={text} maxLength={1000} placeholder="Nhập phản hồi…" aria-label="Phản hồi" onChange={(e) => setText(e.target.value)} />
                <button className="chatp__go" disabled={busy || !text.trim()} aria-label="Gửi">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-11 11M22 2l-7 20-4-9-9-4 20-7Z" /></svg>
                </button>
              </form>
            </>
          )}
          {!sel && err && <p className="chatp__err" role="alert">{err}</p>}
        </section>
      </div>
    </div>
  );
}
