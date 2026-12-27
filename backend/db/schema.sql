CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS unaccent;   -- tìm kiếm không dấu

CREATE TABLE IF NOT EXISTS rooms (
  id            SERIAL PRIMARY KEY,
  slug          TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL,
  location      TEXT NOT NULL,
  description   TEXT NOT NULL,
  price_per_night INTEGER NOT NULL CHECK (price_per_night > 0),
  max_guests    INTEGER NOT NULL CHECK (max_guests > 0),
  beds          INTEGER NOT NULL DEFAULT 1,
  area_m2       INTEGER,
  amenities     TEXT[] NOT NULL DEFAULT '{}',
  image_url     TEXT NOT NULL,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookings (
  id          SERIAL PRIMARY KEY,
  code        TEXT UNIQUE NOT NULL,
  room_id     INTEGER NOT NULL REFERENCES rooms(id),
  check_in    DATE NOT NULL,
  check_out   DATE NOT NULL,
  guests      INTEGER NOT NULL CHECK (guests > 0),
  guest_name  TEXT NOT NULL,
  phone       TEXT NOT NULL,
  email       TEXT,
  note        TEXT,
  total_price INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (check_out > check_in),
  -- chặn trùng lịch ở tầng DB, kể cả khi có request đồng thời
  CONSTRAINT no_overlap EXCLUDE USING gist (
    room_id WITH =,
    daterange(check_in, check_out) WITH &&
  ) WHERE (status <> 'cancelled')
);
CREATE INDEX IF NOT EXISTS bookings_phone_idx ON bookings(phone);

-- ===== Admin / nhân viên =====
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name     TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','staff')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS seen_at    TIMESTAMPTZ;           -- NULL = chưa đọc thông báo
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS handled_by INTEGER REFERENCES users(id);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS handled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS bookings_created_idx ON bookings(created_at DESC);

-- tăng khi đổi mật khẩu / đăng xuất mọi thiết bị để vô hiệu hóa token cũ
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;

-- thanh toán: NULL = chưa thanh toán
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paid_by INTEGER REFERENCES users(id);

-- ===== Dịch vụ đồ uống =====
CREATE TABLE IF NOT EXISTS menu_items (
  id          SERIAL PRIMARY KEY,
  name        TEXT UNIQUE NOT NULL,
  category    TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price       INTEGER NOT NULL CHECK (price >= 0),
  image_url   TEXT NOT NULL,
  available   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS drink_orders (
  id          SERIAL PRIMARY KEY,
  code        TEXT UNIQUE NOT NULL,
  booking_id  INTEGER NOT NULL REFERENCES bookings(id),
  note        TEXT,
  total_price INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','preparing','delivered','cancelled')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at     TIMESTAMPTZ,
  handled_by  INTEGER REFERENCES users(id),
  handled_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS drink_orders_created_idx ON drink_orders(created_at DESC);
CREATE TABLE IF NOT EXISTS drink_order_items (
  id       SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES drink_orders(id) ON DELETE CASCADE,
  item_id  INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
  name     TEXT NOT NULL,   -- lưu lại tên/giá tại thời điểm đặt
  price    INTEGER NOT NULL,
  qty      INTEGER NOT NULL CHECK (qty > 0)
);

-- chuẩn hóa SĐT đã lưu (chạy lại an toàn): bỏ ký tự lạ, +84... thành 0...
UPDATE bookings SET phone = regexp_replace(phone, '[^0-9+]', '', 'g') WHERE phone ~ '[^0-9+]';
UPDATE bookings SET phone = '0' || substr(phone, 4) WHERE phone ~ '^\+84[0-9]{9}$';

-- hủy: ai hủy (guest = khách tự hủy online, staff = nhân viên, expired = quá hạn xác nhận)
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancel_reason TEXT CHECK (cancel_reason IN ('guest','staff','expired'));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_at  TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS bookings_status_created_idx ON bookings(status, created_at DESC);
CREATE INDEX IF NOT EXISTS drink_orders_status_created_idx ON drink_orders(status, created_at DESC);

-- ===== Hoàn tiền khi hủy đơn đã thanh toán (cần admin xác nhận) =====
CREATE TABLE IF NOT EXISTS refunds (
  id            SERIAL PRIMARY KEY,
  booking_id    INTEGER NOT NULL REFERENCES bookings(id),
  amount        INTEGER NOT NULL CHECK (amount >= 0),
  reason        TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected')),
  requested_by  INTEGER REFERENCES users(id),          -- NULL nếu do khách yêu cầu
  by_guest      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by    INTEGER REFERENCES users(id),
  decided_at    TIMESTAMPTZ,
  decision_note TEXT,
  seen_at       TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS refunds_one_open ON refunds(booking_id) WHERE status = 'requested';
CREATE INDEX IF NOT EXISTS refunds_status_idx ON refunds(status, created_at DESC);

-- ===== Chat khách <-> admin (mỗi cặp tên + SĐT một phiên, giữ 48h kể từ tin nhắn cuối) =====
CREATE TABLE IF NOT EXISTS chat_sessions (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL,
  name_key        TEXT NOT NULL,
  phone           TEXT NOT NULL,
  token           TEXT NOT NULL UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL,
  UNIQUE (name_key, phone)
);
CREATE INDEX IF NOT EXISTS chat_sessions_expires_idx ON chat_sessions(expires_at);
CREATE TABLE IF NOT EXISTS chat_messages (
  id         SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  sender     TEXT NOT NULL CHECK (sender IN ('guest','admin')),
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON chat_messages(session_id, id);

-- ===== Giá theo ngày + khóa lịch =====
-- price NULL = dùng giá mặc định của phòng; blocked = chủ động đóng lịch (không nhận khách đặt online)
CREATE TABLE IF NOT EXISTS room_days (
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  day     DATE NOT NULL,
  price   INTEGER CHECK (price IS NULL OR price > 0),
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (room_id, day)
);

-- nguồn đơn: web = khách đặt trên website; còn lại do nhân viên/admin nhập thủ công
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'web';
DO $$ BEGIN
  ALTER TABLE bookings ADD CONSTRAINT bookings_source_chk CHECK (source IN ('web','direct','airbnb','booking','other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ===== Việc cần làm =====
CREATE TABLE IF NOT EXISTS tasks (
  id         SERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'custom' CHECK (kind IN ('custom','cleaning')),
  due_date   DATE NOT NULL,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
  room_id    INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  done_at    TIMESTAMPTZ,
  done_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tasks_one_cleaning ON tasks(booking_id) WHERE kind = 'cleaning';
CREATE INDEX IF NOT EXISTS tasks_due_idx ON tasks(due_date) WHERE done_at IS NULL;

-- ===== Nhiều ảnh cho bài đăng (ảnh bìa vẫn là rooms.image_url) =====
CREATE TABLE IF NOT EXISTS room_images (
  id         SERIAL PRIMARY KEY,
  room_id    INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  url        TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS room_images_room_idx ON room_images(room_id, sort_order, id);
