import { Link } from 'react-router-dom';

// Danh sách dịch vụ — thêm dịch vụ mới bằng cách thêm một phần tử vào mảng này
const SERVICES = [
  {
    to: '/services/drinks', icon: '☕', title: 'Đồ uống tại phòng',
    desc: 'Cà phê, trà sữa, matcha… pha tươi và giao tận phòng cho khách đã đặt phòng.',
    tags: ['Cà phê', 'Trà sữa', 'Matcha'],
  },
];

export default function Services() {
  return (
    <div className="container page">
      <h1>Dịch vụ</h1>
      <p className="muted">Các tiện ích dành cho khách lưu trú tại Owl’s Night.</p>
      <div className="service-grid">
        {SERVICES.map((s) => (
          <Link key={s.to} to={s.to} className="service-card">
            <span className="service-card__icon" aria-hidden="true">{s.icon}</span>
            <h3>{s.title}</h3>
            <p className="muted">{s.desc}</p>
            <div className="room-card__tags">{s.tags.map((t) => <span key={t}>{t}</span>)}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
