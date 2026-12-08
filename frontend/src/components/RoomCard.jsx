import { useState } from 'react';
import { Link } from 'react-router-dom';
import { vnd } from '../api.js';

const KEY = 'owls_fav';
const getFav = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };

export default function RoomCard({ room, query = '' }) {
  const [fav, setFav] = useState(() => getFav().includes(room.id));
  const toggle = (e) => {
    e.preventDefault(); e.stopPropagation();
    const cur = getFav();
    const next = cur.includes(room.id) ? cur.filter((x) => x !== room.id) : [...cur, room.id];
    localStorage.setItem(KEY, JSON.stringify(next));
    setFav(!fav);
  };
  const to = `/stays/${room.slug}${query}`;
  const place = room.location.split(',').slice(-2).join(',').trim();
  return (
    <article className="room-card">
      <Link to={to} className="room-card__img">
        <img src={room.imageUrl} alt={room.name} loading="lazy" />
        <span className="chip">{room.type}</span>
        <button className="heart" onClick={toggle} aria-label={fav ? 'Bỏ yêu thích' : 'Yêu thích'} aria-pressed={fav}>
          <svg width="24" height="24" viewBox="0 0 32 32" fill={fav ? '#ff385c' : 'rgba(0,0,0,.5)'} stroke="#fff" strokeWidth="2.4"><path d="M16 28c7-4.7 14-10.3 14-18 0-4.4-3.4-8-7.6-8-2.7 0-5 1.4-6.4 3.6C14.6 3.4 12.3 2 9.6 2 5.4 2 2 5.6 2 10c0 7.700 7 13.300 14 18z" /></svg>
        </button>
      </Link>
      <Link to={to} className="room-card__body">
        <strong>{place}</strong>
        <span className="muted">{room.name}</span>
        <span className="muted">Tối đa {room.maxGuests} khách · {room.beds} giường</span>
        <span className="price-line"><strong>{vnd(room.pricePerNight)}</strong> / đêm</span>
      </Link>
    </article>
  );
}
