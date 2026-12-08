export default function Info({ kind }) {
  const about = kind === 'about';
  return (
    <div className="container page narrow">
      <p className="eyebrow">{about ? 'Thông tin dành cho khách' : 'Quyền riêng tư'}</p>
      <h1>{about ? 'Thông tin lưu trú' : 'Thông tin về quyền riêng tư'}</h1>
      {about ? (
        <>
          <h2>Ngày lưu trú và số khách</h2>
          <p className="muted">Nhận phòng dự kiến lúc 14:00, trả phòng lúc 12:00 theo giờ Việt Nam. Hiện chỉ hỗ trợ lưu trú qua đêm. Số khách không được vượt sức chứa tối đa của phòng.</p>
          <h2>Hủy đặt phòng</h2>
          <p className="muted">Yêu cầu hủy chỉ được nhận khi còn hơn 24 giờ trước giờ nhận phòng 14:00. Quá thời hạn này, vui lòng liên hệ nhân viên.</p>
        </>
      ) : (
        <>
          <h2>Thông tin được cung cấp</h2>
          <p className="muted">Chúng tôi lưu họ tên, số điện thoại, email (nếu có) và ghi chú bạn cung cấp khi đặt phòng.</p>
          <h2>Mục đích sử dụng</h2>
          <p className="muted">Thông tin được sử dụng để xử lý đặt phòng và liên hệ hỗ trợ.</p>
        </>
      )}
    </div>
  );
}
