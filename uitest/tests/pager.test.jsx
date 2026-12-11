import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Pager from '../src/admin/Pager.jsx';

describe('Pager', () => {
  it('không hiện gì khi 0 kết quả; chỉ hiện số kết quả khi vừa một trang', () => {
    const { container, rerender } = render(<Pager page={1} pageSize={20} total={0} onPage={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<Pager page={1} pageSize={20} total={20} onPage={() => {}} />);
    expect(screen.getByText('20 kết quả')).toBeInTheDocument(); expect(screen.queryByRole('navigation')).toBeNull();
  });
  it('trang đầu: Trước bị khóa; hiển thị khoảng 1–20 / 45, Trang 1/3', async () => {
    const on = vi.fn(); render(<Pager page={1} pageSize={20} total={45} onPage={on} />);
    expect(screen.getByText('1–20 / 45')).toBeInTheDocument(); expect(screen.getByText('Trang 1/3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trước/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /Sau/ })); expect(on).toHaveBeenCalledWith(2);
  });
  it('trang cuối: Sau bị khóa, khoảng đúng 41–45; Trước gọi page-1', async () => {
    const on = vi.fn(); render(<Pager page={3} pageSize={20} total={45} onPage={on} />);
    expect(screen.getByText('41–45 / 45')).toBeInTheDocument(); expect(screen.getByRole('button', { name: /Sau/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /Trước/ })); expect(on).toHaveBeenCalledWith(2);
  });
  it('có landmark điều hướng được đặt tên (truy cập được)', () => {
    render(<Pager page={2} pageSize={10} total={35} onPage={() => {}} />);
    expect(screen.getByRole('navigation', { name: 'Phân trang' })).toBeInTheDocument();
  });
});
