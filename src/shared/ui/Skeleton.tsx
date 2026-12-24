/** Placeholder shapes for a first load. The label stays in the page for screen readers; the bars are decoration. */
const WIDTHS = ['72%', '48%', '60%', '40%', '66%', '54%'];
const range = (count: number) => Array.from({ length: Math.max(1, count) }, (_, index) => index);
const bar = (row: number, column: number) => <span className="ui-skeleton-bar" style={{ width: WIDTHS[(row * 2 + column) % WIDTHS.length] }} aria-hidden="true" />;

export interface SkeletonProps {
  label?: string;
  rows?: number;
}

/** Table rows for a <tbody>, so the header and column widths are already in place when the data arrives. */
export function SkeletonRows({ columns, rows = 5, label = 'Yüklənir…' }: SkeletonProps & { columns: number }) {
  return <>{range(rows).map(row => <tr key={row} className="ui-skeleton-row" aria-hidden={row > 0 || undefined}>
    {range(columns).map(column => <td key={column}>
      {label && row === 0 && column === 0 && <span role="status" className="visually-hidden">{label}</span>}
      {bar(row, column)}
    </td>)}
  </tr>)}</>;
}

/** Lines for a panel or drawer. `page` adds a row of card shapes above them. */
export function Skeleton({ label = 'Yüklənir…', rows = 4, page = false, className = '' }: SkeletonProps & { page?: boolean; className?: string }) {
  return <div className={`ui-skeleton ${className}`.trim()} role="status">
    <span className="visually-hidden">{label}</span>
    {page && <div className="ui-skeleton-cards" aria-hidden="true">{range(4).map(card => <span key={card} className="ui-skeleton-card">{bar(card, 1)}{bar(card, 3)}</span>)}</div>}
    <div className="ui-skeleton-lines" aria-hidden="true">{range(rows).map(row => <span key={row} className="ui-skeleton-line">{bar(row, 0)}{bar(row, 3)}</span>)}</div>
  </div>;
}
