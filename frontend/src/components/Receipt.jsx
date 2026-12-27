import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { vnd, fmtDate } from '../api.js';

// chuẩn hóa dữ liệu đặt phòng từ API khách (room lồng nhau) và API quản trị (roomName...)
const norm = (b) => ({
  code: b.code, status: b.status, paid: !!b.paid, checkIn: b.checkIn, checkOut: b.checkOut, nights: b.nights, guests: b.guests,
  guestName: b.guestName, total: b.totalPrice, createdAt: b.createdAt,
  roomName: b.room?.name ?? b.roomName, image: b.room?.imageUrl ?? b.roomImage, location: b.room?.location ?? b.roomLocation ?? '',
});
const weekday = (d) => new Date(d + 'T00:00:00').toLocaleDateString('vi-VN', { weekday: 'long' });

const HEAD = {
  confirmed: ['Đặt phòng của bạn đã được xác nhận', (c) => c ? `Bạn sẽ đến ${c}.` : 'Hẹn gặp bạn tại Owl’s Night.'],
  pending: ['Chúng tôi đã nhận yêu cầu đặt phòng', () => 'Đang chờ nhân viên xác nhận. Biên nhận này sẽ cập nhật khi đơn được xác nhận.'],
  cancelled: ['Đặt phòng đã được hủy', () => 'Biên nhận này chỉ để lưu thông tin.'],
};

export default function Receipt({ booking, onClose }) {
  const r = norm(booking);
  const city = r.location.split(',').slice(-1)[0].trim();
  const [title, sub] = HEAD[r.status] || HEAD.pending;
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    document.body.classList.add('receipt-open');
    return () => { document.removeEventListener('keydown', esc); document.body.classList.remove('receipt-open'); };
  }, [onClose]);

  return createPortal(
    <div className="receipt-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="receipt" role="dialog" aria-label="Biên nhận đặt phòng">
        <img className="receipt__logo" src="/images/logo.png" alt="Owl’s Night" />
        <h2 className="receipt__title">{title}</h2>
        <p className="receipt__sub">{sub(city)}</p>
        {r.image && <img className="receipt__hero" src={r.image} alt={r.roomName} />}
        <div className="receipt__room">
          <strong>{r.roomName}</strong>
          <span className="receipt__small">Chủ nhà: Owl’s Night Homestay · Khách: {r.guestName}</span>
        </div>
        <div className="receipt__dates">
          <div><span className="receipt__day">{weekday(r.checkIn)},</span><span className="receipt__date">{fmtDate(r.checkIn)}</span><span className="receipt__small">Nhận phòng từ 14:00</span></div>
          <div className="receipt__end"><span className="receipt__day">{weekday(r.checkOut)},</span><span className="receipt__date">{fmtDate(r.checkOut)}</span><span className="receipt__small">Trả phòng trước 12:00</span></div>
        </div>
        <div className="receipt__row">
          <div><span className="receipt__k">Địa chỉ</span><span className="receipt__small">{r.location}</span></div>
          {r.location && <a className="receipt__link" target="_blank" rel="noreferrer" href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(r.location)}>Chỉ đường</a>}
        </div>
        <div className="receipt__row"><div><span className="receipt__k">Khách</span><span className="receipt__small">{r.guests} khách · {r.nights} đêm</span></div></div>
        <div className="receipt__row">
          <div><span className="receipt__k">Số tiền</span><span className="receipt__small">{vnd(r.total)}</span></div>
          <span className={'receipt__pay' + (r.paid ? ' is-paid' : '')}>{r.status === 'cancelled' ? '' : r.paid ? 'Đã thanh toán' : 'Chưa thanh toán'}</span>
        </div>
        <div className="receipt__row receipt__row--code"><span className="receipt__k">Mã đặt phòng</span><span className="receipt__code">{r.code}</span></div>
        {r.createdAt && <p className="receipt__small receipt__foot">Đặt lúc {new Date(r.createdAt).toLocaleString('vi-VN')}. Thanh toán khi nhận phòng nếu chưa thanh toán trước.</p>}
        <div className="receipt__actions">
          <button className="ui-button ui-button--primary" onClick={() => window.print()}>In / Lưu PDF</button>
          <button className="ui-button ui-button--secondary" onClick={onClose}>Đóng</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
