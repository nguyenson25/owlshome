import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Lookup from '../src/pages/Lookup.jsx';
import { mockFetch } from './helpers.js';

const base = { code: 'OWL12345678', status: 'confirmed', checkIn: '2030-05-10', checkOut: '2030-05-12', guests: 2, guestName: 'Lan', totalPrice: 1700000, nights: 2, paid: false, canOrderDrinks: false, room: { name: 'Phòng Núi Sớm', slug: 'phong-nui-som' } };
const go = async (booking, extra = {}) => {
  const calls = mockFetch({ 'POST /api/bookings/lookup': [200, { ...base, ...booking }], ...extra });
  const u = userEvent.setup(); render(<MemoryRouter><Lookup /></MemoryRouter>);
  await u.type(screen.getByLabelText('Mã đặt phòng'), 'owl12345678'); await u.type(screen.getByLabelText('Số điện thoại'), '0912345678');
  await u.click(screen.getByRole('button', { name: 'Tra cứu' }));
  await screen.findByText('Phòng Núi Sớm');
  return { u, calls };
};

describe('Trang tra cứu đặt phòng', () => {
  it('hiển thị thông tin đơn: mã, số đêm, tổng tiền định dạng VND, trạng thái', async () => {
    await go({});
    expect(screen.getByText('OWL12345678')).toBeInTheDocument(); expect(screen.getByText('Đã xác nhận')).toBeInTheDocument();
    expect(screen.getByText('1.700.000₫')).toBeInTheDocument();
  });
  it('báo lỗi khi không tìm thấy và không hiện kết quả cũ', async () => {
    mockFetch({ 'POST /api/bookings/lookup': [404, { error: 'Không tìm thấy đặt phòng. Kiểm tra lại mã và số điện thoại.' }] });
    const u = userEvent.setup(); render(<MemoryRouter><Lookup /></MemoryRouter>);
    await u.type(screen.getByLabelText('Mã đặt phòng'), 'x'); await u.type(screen.getByLabelText('Số điện thoại'), '1');
    await u.click(screen.getByRole('button', { name: 'Tra cứu' }));
    expect(await screen.findByText(/Không tìm thấy đặt phòng/)).toBeInTheDocument();
    expect(screen.queryByText('Phòng Núi Sớm')).toBeNull();
  });
  it('đơn chờ xác nhận: hiện hạn giữ chỗ và nút Hủy đặt phòng (không có ô lý do)', async () => {
    await go({ status: 'pending', holdUntil: '2030-01-01T10:00:00Z' });
    expect(screen.getByText(/Đang chờ nhân viên xác nhận/)).toBeInTheDocument(); expect(screen.getByText(/tự hủy/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hủy đặt phòng' })).toBeInTheDocument(); expect(screen.queryByLabelText('Lý do hủy')).toBeNull();
  });
  it('đơn tự hủy do quá hạn: có thông báo rõ và không còn nút hủy', async () => {
    await go({ status: 'cancelled', cancelReason: 'expired' });
    expect(screen.getByText(/tự hủy do quá hạn/)).toBeInTheDocument(); expect(screen.queryByRole('button', { name: /Hủy/ })).toBeNull();
  });
  it('liên kết đặt đồ uống chỉ hiện khi canOrderDrinks; nếu chưa, nhắc ngày nhận phòng', async () => {
    await go({ canOrderDrinks: true }); expect(screen.getByRole('link', { name: /Đặt đồ uống/ })).toBeInTheDocument();
  });
  it('xác nhận nhưng chưa đến ngày: nhắc đặt đồ uống từ ngày nhận phòng', async () => {
    await go({ canOrderDrinks: false }); expect(screen.getByText(/từ ngày nhận phòng/)).toBeInTheDocument(); expect(screen.queryByRole('link', { name: /đồ uống/ })).toBeNull();
  });
  it('hủy đơn chưa thanh toán: hỏi xác nhận, gọi API, hiện đã hủy', async () => {
    const { u, calls } = await go({}, { 'POST /api/bookings/cancel': [200, { ...base, status: 'cancelled', cancelReason: 'guest' }] });
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false); await u.click(screen.getByRole('button', { name: 'Hủy đặt phòng' }));
    expect(calls.some((c) => c.url.endsWith('/cancel'))).toBe(false);
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true); await u.click(screen.getByRole('button', { name: 'Hủy đặt phòng' }));
    expect(await screen.findByText('Đã hủy đặt phòng.')).toBeInTheDocument();
  });
  it('đơn đã thanh toán: phải nhập lý do (>=3 ký tự) mới gửi yêu cầu hoàn tiền', async () => {
    const { u, calls } = await go({ paid: true }, { 'POST /api/bookings/cancel': [202, { ...base, paid: true, requested: true, refund: { status: 'requested', amount: 1700000 } }] });
    expect(screen.queryByRole('button', { name: 'Hủy đặt phòng' })).toBeNull();
    await u.click(screen.getByRole('button', { name: /Yêu cầu hủy & hoàn tiền/ }));
    expect(await screen.findByText('Vui lòng nhập lý do hủy.')).toBeInTheDocument(); expect(calls.some((c) => c.url.endsWith('/cancel'))).toBe(false);
    await u.type(screen.getByLabelText('Lý do hủy'), 'Có việc bận');
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true); await u.click(screen.getByRole('button', { name: /Yêu cầu hủy & hoàn tiền/ }));
    expect(await screen.findByText(/Đã gửi yêu cầu hủy & hoàn tiền/)).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/cancel')).body.reason).toBe('Có việc bận');
    expect(screen.getByText(/đang chờ nhân viên xác nhận/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Lý do hủy')).toBeNull(); // không cho gửi trùng khi đang chờ
  });
  it('trạng thái hoàn tiền: đã hoàn / bị từ chối hiển thị đúng', async () => {
    await go({ status: 'cancelled', refund: { status: 'approved', amount: 1000000, note: 'CK 1234' } });
    expect(screen.getByText(/Đã hoàn tiền 1.000.000₫\. CK 1234/)).toBeInTheDocument();
  });
  it('yêu cầu hoàn tiền bị từ chối: hiện lý do và vẫn cho gửi lại', async () => {
    await go({ paid: true, refund: { status: 'rejected', amount: 1700000, note: 'Quá hạn' } });
    expect(screen.getByText(/bị từ chối: Quá hạn/)).toBeInTheDocument(); expect(screen.getByLabelText('Lý do hủy')).toBeInTheDocument();
  });
});
