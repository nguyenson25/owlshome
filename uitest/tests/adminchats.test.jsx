import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Chats from '../src/admin/Chats.jsx';
import { mockFetch } from './helpers.js';

const now = new Date().toISOString(); const exp = new Date(Date.now() + 40 * 3600e3).toISOString();
const sessions = { unreadSessions: 1, items: [
  { id: 1, name: 'Lan Anh', phone: '0912345678', lastMessageAt: now, expiresAt: exp, unread: 2, lastBody: 'Còn phòng không?', lastSender: 'guest' },
  { id: 2, name: 'Bình', phone: '0987654321', lastMessageAt: now, expiresAt: exp, unread: 0, lastBody: 'Cảm ơn', lastSender: 'admin' }] };
const m = (id, sender, body) => ({ id, sender, body, createdAt: now, staff: sender === 'admin' ? 'Quản trị viên' : null });

describe('Trang tin nhắn admin', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('liệt kê phiên: tên, SĐT, tin cuối, huy hiệu chưa đọc, "Bạn:" cho tin của admin; phát sự kiện số chưa đọc', async () => {
    mockFetch({ 'GET /api/admin/chats': [200, sessions] });
    const ev = vi.fn(); window.addEventListener('chat-unread', ev);
    render(<Chats />);
    const a = (await screen.findByText('Lan Anh')).closest('button');
    expect(within(a).getByText('0912345678')).toBeInTheDocument(); expect(within(a).getByText('2')).toBeInTheDocument(); expect(a).toHaveClass('is-unread');
    expect(screen.getByText('Bạn: Cảm ơn')).toBeInTheDocument();
    await waitFor(() => expect(ev).toHaveBeenCalled()); expect(ev.mock.calls[0][0].detail).toBe(1);
  });
  it('danh sách trống: hiện hướng dẫn', async () => {
    mockFetch({ 'GET /api/admin/chats': [200, { items: [], unreadSessions: 0 }] });
    render(<Chats />); expect(await screen.findByText(/Chưa có cuộc trò chuyện nào/)).toBeInTheDocument();
    expect(screen.getByText(/Chọn một cuộc trò chuyện/)).toBeInTheDocument();
  });
  it('chọn phiên: tải tin nhắn, đúng bên (khách/admin), gửi phản hồi và xóa ô nhập', async () => {
    const calls = mockFetch({
      'GET /api/admin/chats': [200, sessions],
      'GET /api/admin/chats/1/messages': [200, { session: { id: 1, name: 'Lan Anh', phone: '0912345678', expiresAt: exp }, messages: [m(1, 'guest', 'Còn phòng không?')] }],
      'POST /api/admin/chats/1/messages': (b) => [201, m(2, 'admin', b.body)],
    });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Chats />); await u.click((await screen.findByText('Lan Anh')).closest('button'));
    const bubble = (await screen.findAllByText('Còn phòng không?')).find((e) => e.closest('.chatp__msg'));
    expect(bubble.closest('.chatp__msg')).toHaveClass('chatp__msg--guest');
    expect(screen.getByText(/Phiên hết hạn/)).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Gửi' }); expect(send).toBeDisabled();
    await u.type(screen.getByLabelText('Phản hồi'), 'Dạ còn ạ');
    await u.click(send);
    const mine = (await screen.findAllByText('Dạ còn ạ')).find((e) => e.closest('.chatp__msg'));
    expect(mine.closest('.chatp__msg')).toHaveClass('chatp__msg--admin'); expect(screen.getByLabelText('Phản hồi')).toHaveValue('');
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ body: 'Dạ còn ạ' });
  });
  it('phiên hết hạn khi đang xem (404): báo lỗi và bỏ chọn', async () => {
    mockFetch({ 'GET /api/admin/chats': [200, sessions], 'GET /api/admin/chats/2/messages': [404, { error: 'Phiên chat không tồn tại hoặc đã hết hạn' }] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Chats />); await u.click((await screen.findByText('Bình')).closest('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent('đã hết hạn'); expect(screen.getByText(/Chọn một cuộc trò chuyện/)).toBeInTheDocument();
  });
});
