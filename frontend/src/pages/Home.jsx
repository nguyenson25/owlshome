import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import RoomCard from '../components/RoomCard.jsx';

export default function Home() {
  const [rooms, setRooms] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.rooms().then(setRooms).catch((e) => setErr(e.message)); }, []);

  return (
    <>
      <section className="container section home-top">
        <div className="section-head">
          <div>
            <p className="eyebrow">Nơi lưu trú</p>
            <h2>Những ngôi nhà được yêu thích</h2>
          </div>
          <Link to="/stays" className="ui-button ui-button--ghost">Xem tất cả →</Link>
        </div>
        {err && <p className="notice notice--danger">Không tải được danh sách phòng. {err}</p>}
        {!rooms && !err && <p className="muted">Đang tải…</p>}
        <div className="room-grid">
          {rooms?.slice(0, 8).map((r) => <RoomCard key={r.id} room={r} />)}
        </div>
        <div className="center" style={{ marginTop: 40 }}>
          <Link to="/stays" className="ui-button ui-button--secondary">Khám phá tất cả nơi lưu trú</Link>
        </div>
      </section>

      <section className="container drinks-band">
        <div>
          <p className="eyebrow">Dịch vụ</p>
          <h2>Tiện ích tại phòng cho kỳ nghỉ trọn vẹn</h2>
          <p className="muted">Đặt đồ uống như cà phê, trà sữa, matcha ngay khi đang lưu trú, nhân viên giao tới cửa phòng.</p>
          <Link to="/services" className="ui-button ui-button--primary">Xem dịch vụ</Link>
        </div>
        <div className="drinks-band__icons" aria-hidden="true"><span>☕</span><span>🧋</span><span>🍵</span></div>
      </section>

      <section className="container about-band">
        <img src="/images/hero.png" alt="Phòng nhìn ra núi" />
        <div>
          <p className="eyebrow">Một nhịp nghỉ vừa đủ</p>
          <h2>Mỗi căn nhà được chọn vì cảm giác mà nó để lại.</h2>
          <p className="muted">Không gian gần gũi, thông tin rõ ràng và trải nghiệm lưu trú chậm rãi là cách Owl’s Night Homestay chào đón bạn.</p>
          <Link to="/stays" className="ui-button ui-button--primary">Khám phá chốn nghỉ</Link>
        </div>
      </section>
    </>
  );
}
