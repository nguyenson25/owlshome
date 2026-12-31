# Owl’s Night Homestay – hệ thống đặt phòng

```
owls-homestay/
├── docker-compose.yml   # traefik + frontend + backend + postgres
├── .env.example         # DOMAIN, HTTP_PORT, thông tin DB
├── frontend/            # React + Vite, phục vụ bằng nginx
└── backend/             # Node/Express REST API (+ db/schema.sql, seed.sql)
```

## Chạy

```bash
cp .env.example .env     # đổi POSTGRES_PASSWORD
docker compose up -d --build
```

- Website: http://localhost  (Traefik → frontend)
- API: http://localhost/api/health  (Traefik, `PathPrefix(/api)` → backend)
- Postgres chỉ nằm trong network `internal`, không public ra ngoài. Schema + dữ liệu mẫu tự chạy khi backend khởi động.

## HTTPS (Let's Encrypt)
Chạy thật với tên miền riêng: đặt `DOMAIN` (tên miền đã trỏ về máy chủ) và `ACME_EMAIL` trong `.env`, mở cổng 80 và 443, rồi chạy:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```
Traefik tự cấp và gia hạn chứng chỉ (lưu ở volume `letsencrypt`), tự chuyển HTTP sang HTTPS. Khi phát triển trên máy cá nhân vẫn dùng `docker compose up` như cũ.

## Trang quản trị
Vào http://localhost/admin. Tài khoản admin đầu tiên được tạo từ `ADMIN_USERNAME` / `ADMIN_PASSWORD` trong `.env` (chỉ khi bảng `users` còn trống); `JWT_SECRET` là bắt buộc (`openssl rand -hex 32`).

| Chức năng | Admin | Nhân viên |
|---|---|---|
| Xem đặt phòng + nhận thông báo (chuông) | ✅ | ✅ |
| Xác nhận / hủy đặt phòng, đánh dấu đã thanh toán | ✅ | ✅ |
| Bỏ đánh dấu thanh toán | ✅ | ❌ |
| Khôi phục đơn đã hủy, đưa về “chờ” | ✅ | ❌ |
| Trang **Hôm nay**: đặt mới, khách đến/đi, việc cần làm (tự có việc “dọn phòng” khi khách trả phòng) | ✅ | ✅ |
| Thêm đặt phòng ngoài web (gọi điện, Airbnb, Booking.com, trực tiếp) | ✅ | ✅ |
| Phòng → **Lịch**: đổi giá từng đêm, khóa/mở lịch theo ngày | ✅ | ❌ |
| Phòng → **Bài đăng**: thêm / sửa / ẩn bài đăng phòng | ✅ | ❌ |
| **Thu nhập**, **Hiệu suất** (công suất, ADR, RevPAR, tỷ lệ hủy), **Báo cáo** (xuất CSV) | ✅ | ❌ |
| Xem đơn đồ uống, nhận đơn, giao, hủy | ✅ | ✅ |
| Khôi phục đơn đồ uống | ✅ | ❌ |
| Thêm / sửa / ẩn phòng, upload ảnh phòng | ✅ | ❌ |
| Quản lý thực đơn đồ uống, upload ảnh món | ✅ | ❌ |
| Tạo, phân quyền, khóa, đặt lại mật khẩu user | ✅ | ❌ |

Mật khẩu lưu bằng bcrypt; token JWT 4 giờ (đổi mật khẩu hoặc “Đăng xuất mọi thiết bị” sẽ vô hiệu token cũ), tự đăng xuất sau 30 phút không thao tác; đăng nhập sai quá 10 lần / 15 phút / IP sẽ bị chặn tạm. Quyền được kiểm tra ở backend (không chỉ ẩn menu).

## Giá theo ngày, khóa lịch, báo cáo
- Bảng `room_days` lưu giá riêng và trạng thái khóa của từng ngày; không có dòng = dùng giá mặc định của phòng. Tổng tiền đơn đặt trên web được tính theo từng đêm; ngày bị khóa không nhận đặt online và không hiện là phòng trống. Admin vẫn tự nhập được đơn lên ngày đã khóa.
- Đơn nhập tay có cột `source` (`direct`, `airbnb`, `booking`, `other`; đặt trên web là `web`), không tạo thông báo chuông và không bị tự hủy do quá hạn xác nhận.
- Báo cáo chia đều tiền của mỗi đơn cho các đêm lưu trú, nên số liệu theo khoảng ngày luôn khớp với lịch. Công suất = đêm bán / đêm có thể bán (ngày khóa mà không có khách thì không tính).

## Đồ uống & upload ảnh
- Khách vào `/menu`, chọn món và đặt bằng **mã đặt phòng + số điện thoại**; đơn được gắn với phòng đã đặt (chưa hủy, chưa hết kỳ lưu trú). Tiền tính vào hóa đơn khi trả phòng.
- Admin thêm/sửa món ở **Thực đơn**, nhân viên xử lý đơn ở **Đồ uống**. Chuông thông báo gộp cả đặt phòng và đơn đồ uống.
- Ảnh tải lên được lưu trong volume Docker `uploads` (`/app/uploads`), phục vụ qua `/api/uploads/...`. Server kiểm tra định dạng bằng nội dung file (JPG/PNG/WebP, ≤ 5MB) và đặt tên ngẫu nhiên. Ảnh cũ không tự xóa khi thay ảnh.

## API
| Method | Path | Mô tả |
|---|---|---|
| GET | /api/rooms?checkIn&checkOut&guests&type&maxPrice&amenities&sort | Danh sách phòng còn trống |
| GET | /api/rooms/:slug | Chi tiết phòng + lịch đã đặt |
| POST | /api/bookings | Tạo đặt phòng, trả mã `OWL…` |
| POST | /api/bookings/lookup | Tra cứu bằng mã + SĐT |
| POST | /api/bookings/cancel | Hủy (còn > 24h trước 14:00 ngày nhận) |

API quản trị nằm dưới `/api/admin/*` (cần `Authorization: Bearer <token>`).

Chống trùng lịch bằng `EXCLUDE USING gist` trong Postgres.

## Kiểm thử
```sh
./scripts/test.sh                      # unit + integration (API) + unit giao diện React
TEST_ARGS="--test-name-pattern=chat" ./scripts/test.sh   # lọc theo tên
```
Chạy trên PostgreSQL tạm trong RAM (`docker-compose.test.yml`), **không động tới dữ liệu thật**.
- `backend/test/unit`: hàm thuần (chuẩn hóa SĐT, rate limit, JWT/bcrypt, nhận diện ảnh, cấu hình hết hạn, tiện ích frontend).
- `backend/test/it`: gọi API thật qua HTTP (đặt phòng, tra cứu/hủy, hết hạn giữ chỗ, đồ uống, phân quyền, hoàn tiền, phòng/upload, chat, bảo mật).
- `uitest/`: vitest + Testing Library cho ChatWidget, trang tra cứu, trang tin nhắn admin, phân trang.

## Dev không Docker
`cd backend && npm i && DATABASE_URL=... npm start`, `cd frontend && npm i && npm run dev` (proxy /api → :4000).
