import { useRef, useState, type ReactNode } from "react";

const PAGE_SIZE = 30;

export function TimelinePagination<Row>({ rows, label, children }: {
  rows: Row[];
  label: string;
  children: (pageRows: Row[], page: number) => ReactNode;
}) {
  const [requestedPage, setPage] = useState(1);
  const pageStart = useRef<HTMLDivElement>(null);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  // Edits can remove transaction days from the current forecast.
  const page = Math.min(requestedPage, pageCount);
  const start = (page - 1) * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, rows.length);
  const pageRows = rows.slice(start, end);

  function changePage(nextPage: number) {
    setPage(nextPage);
    // Move from the footer to the start of the newly selected entries.
    pageStart.current?.focus({ preventScroll: true });
    pageStart.current?.scrollIntoView({ block: "start" });
  }

  return <>
    <div ref={pageStart} tabIndex={-1}>{children(pageRows, page)}</div>
    {pageCount > 1 && (
      <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
        <button type="button" className="text-button min-h-11 disabled:opacity-50" disabled={page === 1} onClick={() => changePage(page - 1)}>
          Previous
        </button>
        {/* Each timeline row groups the activity for one date. */}
        <span role="status">{start + 1}–{end} of {rows.length} transaction days</span>
        <button type="button" className="text-button min-h-11 disabled:opacity-50" disabled={page === pageCount} onClick={() => changePage(page + 1)}>
          Next
        </button>
      </nav>
    )}
  </>;
}
