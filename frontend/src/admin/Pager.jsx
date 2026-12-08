export default function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return total ? <p className="muted small">{total} kết quả</p> : null;
  const from = (page - 1) * pageSize + 1, to = Math.min(total, page * pageSize);
  return (
    <nav className="pager" aria-label="Phân trang">
      <span className="muted small">{from}–{to} / {total}</span>
      <button className="ui-button ui-button--secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ Trước</button>
      <span className="small">Trang {page}/{pages}</span>
      <button className="ui-button ui-button--secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Sau ›</button>
    </nav>
  );
}
