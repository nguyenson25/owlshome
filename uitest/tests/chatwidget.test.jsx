import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChatWidget from '../src/components/ChatWidget.jsx';
import { mockFetch } from './helpers.js';

const TOKEN = 'a'.repeat(48);
const exp = () => new Date(Date.now() + 48 * 3600e3).toISOString();
const msg = (id, sender, body) => ({ id, sender, body, createdAt: new Date().toISOString(), staff: sender === 'admin' ? 'Lan' : null });
const open = async (u) => u.click(screen.getByRole('button', { name: 'Mở chat' }));

describe('ChatWidget (khách)', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('mặc định chỉ hiện nút chat; mở ra thấy form tên + SĐT; đóng lại được', async () => {
    mockFetch({});
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await open(u);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Họ và tên')).toBeInTheDocument();
    expect(screen.getByLabelText('Số điện thoại')).toBeInTheDocument();
    expect(screen.getByText(/48 giờ/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('bắt buộc nhập tên và SĐT (không gọi API khi để trống)', async () => {
    const calls = mockFetch({});
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    await u.click(screen.getByRole('button', { name: 'Bắt đầu chat' }));
    expect(calls.length).toBe(0);
    expect(screen.getByLabelText('Họ và tên')).toBeRequired();
    expect(screen.getByLabelText('Số điện thoại')).toBeRequired();
  });

  it('bắt đầu chat: gửi đúng dữ liệu, lưu phiên vào localStorage, chuyển sang khung hội thoại', async () => {
    const calls = mockFetch({
      'POST /api/chat/start': [200, { token: TOKEN, name: 'Lan Anh', expiresAt: exp() }],
      'GET /api/chat/messages': [200, { name: 'Lan Anh', expiresAt: exp(), messages: [] }],
    });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    await u.type(screen.getByLabelText('Họ và tên'), 'Lan Anh');
    await u.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await u.click(screen.getByRole('button', { name: 'Bắt đầu chat' }));
    await screen.findByText(/Hãy gửi tin nhắn đầu tiên/);
    expect(calls.find((c) => c.url.endsWith('/start')).body).toEqual({ name: 'Lan Anh', phone: '0912345678' });
    expect(JSON.parse(localStorage.getItem('owls_chat'))).toEqual({ token: TOKEN, name: 'Lan Anh' });
    expect(screen.getByText('Xin chào Lan Anh')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thoát chat' })).toBeInTheDocument();
  });

  it('hiển thị lỗi máy chủ khi bắt đầu chat thất bại và giữ nguyên form', async () => {
    mockFetch({ 'POST /api/chat/start': [400, { error: 'Số điện thoại không hợp lệ' }] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    await u.type(screen.getByLabelText('Họ và tên'), 'A'); await u.type(screen.getByLabelText('Số điện thoại'), '12');
    await u.click(screen.getByRole('button', { name: 'Bắt đầu chat' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Số điện thoại không hợp lệ');
    expect(screen.getByLabelText('Họ và tên')).toHaveValue('A');
    expect(localStorage.getItem('owls_chat')).toBeNull();
  });

  it('khôi phục phiên đã lưu: tải lịch sử, gửi tin (có header token), tin hiện ngay, ô nhập được xóa', async () => {
    localStorage.setItem('owls_chat', JSON.stringify({ token: TOKEN, name: 'Lan Anh' }));
    const calls = mockFetch({
      'GET /api/chat/messages': [200, { name: 'Lan Anh', expiresAt: exp(), messages: [msg(1, 'guest', 'Chào shop'), msg(2, 'admin', 'Dạ em chào chị')] }],
      'POST /api/chat/messages': (b) => [201, msg(3, 'guest', b.body)],
    });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    expect(await screen.findByText('Dạ em chào chị')).toBeInTheDocument();
    expect(screen.getByText('Chào shop')).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Gửi' });
    expect(send).toBeDisabled();
    await u.type(screen.getByLabelText('Tin nhắn'), '  Phòng còn không?  ');
    await u.click(send);
    expect(await screen.findByText('Phòng còn không?')).toBeInTheDocument();
    expect(screen.getByLabelText('Tin nhắn')).toHaveValue('');
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/messages'));
    expect(post.headers['x-chat-token']).toBe(TOKEN);
  });

  it('nhận tin mới của admin qua polling 4s và không nhân đôi tin cũ', async () => {
    localStorage.setItem('owls_chat', JSON.stringify({ token: TOKEN, name: 'Lan Anh' }));
    let adminVisible = false; const calls = mockFetch({
      'GET /api/chat/messages': (_b, _h, url) => { const after = Number(new URL(url, 'http://x').searchParams.get('after')); const all = [msg(1, 'guest', 'alo'), ...(adminVisible ? [msg(2, 'admin', 'Dạ có ạ')] : [])]; return [200, { name: 'Lan Anh', expiresAt: exp(), messages: all.filter((x) => x.id > after) }]; },
    });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    await screen.findByText('alo');
    adminVisible = true;
    await act(() => vi.advanceTimersByTimeAsync(4100));
    expect(await screen.findByText('Dạ có ạ')).toBeInTheDocument();
    expect(screen.getAllByText('alo')).toHaveLength(1);
    expect(calls.some((c) => c.url.includes('after=1'))).toBe(true); // chỉ xin tin mới hơn id cuối
  });

  it('đóng khung chat: hiện số tin chưa đọc từ admin trên nút; mở ra thì xóa', async () => {
    localStorage.setItem('owls_chat', JSON.stringify({ token: TOKEN, name: 'Lan Anh' }));
    let n = 0; mockFetch({ 'GET /api/chat/messages': () => [200, { name: 'Lan Anh', expiresAt: exp(), messages: ++n === 1 ? [] : [msg(5, 'admin', 'a'), msg(6, 'admin', 'b')] }] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />);
    await act(() => vi.advanceTimersByTimeAsync(20100));
    const fab = await screen.findByRole('button', { name: 'Mở chat' });
    await waitFor(() => expect(fab).toHaveTextContent('2'));
    await u.click(fab);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Đóng chat' })).not.toHaveTextContent('2'));
  });

  it('phiên hết hạn (410): quay về form bắt đầu, xóa localStorage, báo lý do', async () => {
    localStorage.setItem('owls_chat', JSON.stringify({ token: TOKEN, name: 'Lan Anh' }));
    mockFetch({ 'GET /api/chat/messages': [410, { error: 'Phiên chat đã hết hạn (48 giờ không có tin nhắn). Vui lòng bắt đầu lại.' }] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    expect(await screen.findByLabelText('Họ và tên')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('hết hạn');
    expect(localStorage.getItem('owls_chat')).toBeNull();
  });

  it('lỗi mạng khi gửi: báo lỗi, giữ nội dung đã gõ để gửi lại', async () => {
    localStorage.setItem('owls_chat', JSON.stringify({ token: TOKEN, name: 'Lan Anh' }));
    mockFetch({ 'GET /api/chat/messages': [200, { name: 'x', expiresAt: exp(), messages: [] }], 'POST /api/chat/messages': [429, { error: 'Bạn gửi tin nhắn quá nhanh, vui lòng chờ một chút.' }] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    await u.type(await screen.findByLabelText('Tin nhắn'), 'xin chào');
    await u.click(screen.getByRole('button', { name: 'Gửi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('quá nhanh');
    expect(screen.getByLabelText('Tin nhắn')).toHaveValue('xin chào');
  });

  it('thoát chat: xác nhận rồi xóa phiên; hủy xác nhận thì giữ nguyên', async () => {
    localStorage.setItem('owls_chat', JSON.stringify({ token: TOKEN, name: 'Lan Anh' }));
    mockFetch({ 'GET /api/chat/messages': [200, { name: 'x', expiresAt: exp(), messages: [] }] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    const btn = await screen.findByRole('button', { name: 'Thoát chat' });
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false); await u.click(btn);
    expect(localStorage.getItem('owls_chat')).not.toBeNull();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true); await u.click(btn);
    expect(await screen.findByLabelText('Họ và tên')).toBeInTheDocument(); expect(localStorage.getItem('owls_chat')).toBeNull();
  });

  it('XSS: nội dung tin nhắn được hiển thị như văn bản, không tạo phần tử HTML', async () => {
    localStorage.setItem('owls_chat', JSON.stringify({ token: TOKEN, name: 'Lan Anh' }));
    mockFetch({ 'GET /api/chat/messages': [200, { name: 'x', expiresAt: exp(), messages: [msg(1, 'admin', '<img src=x onerror=alert(1)><b>đậm</b>')] }] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ChatWidget />); await open(u);
    expect(await screen.findByText('<img src=x onerror=alert(1)><b>đậm</b>')).toBeInTheDocument();
    expect(document.querySelector('.chatw img, .chatw b')).toBeNull();
  });
});
