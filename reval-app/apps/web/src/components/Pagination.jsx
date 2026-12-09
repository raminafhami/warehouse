/** @param {{ page: number, count: number, size?: number, reference?: boolean, onPage: (page: number) => void }} props */
export function Pagination({ page, count, size = 12, reference, onPage }) {
  const pages = Math.max(1, Math.ceil(count / size));
  if (reference) {
    const format = (/** @type {number} */ value) =>
      value.toLocaleString("fa-IR");
    return (
      <nav className="pagination reference-pagination" aria-label="صفحه‌بندی">
        <span>
          {format(page * size + 1)}–{format(Math.min(count, (page + 1) * size))}{" "}
          از {format(count)}
        </span>
        <div>
          <button
            type="button"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
          >
            قبلی
          </button>
          <span>
            صفحه {format(page + 1)} از {format(pages)}
          </span>
          <button
            type="button"
            disabled={page + 1 >= pages}
            onClick={() => onPage(page + 1)}
          >
            بعدی
          </button>
        </div>
      </nav>
    );
  }
  return (
    <div className="pagination">
      <span>{count.toLocaleString("fa")} نتیجه</span>
      <button disabled={page === 0} onClick={() => onPage(page - 1)}>
        قبلی
      </button>
      <span>
        صفحهٔ {(page + 1).toLocaleString("fa")} از {pages.toLocaleString("fa")}
      </span>
      <button disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
        بعدی
      </button>
    </div>
  );
}
