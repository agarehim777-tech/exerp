import { useRef, useState, type KeyboardEvent } from 'react';
import { cashAmount, formatNumber } from '../../services/format.js';
import { averageMonthlySales, axisTicks, type MonthlySales } from '../lib/monthlySales.ts';

const axisLabel = (value: number, top: number) => (value && top >= 10000 ? `${formatNumber(value / 1000)} min` : formatNumber(value));

/** The dashboard's main chart. The figures above it are those of the month under the pointer or keyboard focus. */
export default function MonthlySalesChart({ months, currency }: { months: MonthlySales[]; currency: string }) {
  const last = months.length - 1;
  const [picked, setPicked] = useState<number | null>(null);
  const bars = useRef<Array<HTMLButtonElement | null>>([]);
  const shown = picked ?? last;
  const month = months[shown];
  const ticks = axisTicks(Math.max(...months.map(item => item.amount)));
  const top = ticks[ticks.length - 1] || 1;
  const average = averageMonthlySales(months);
  const previous = months[shown - 1];

  const move = (event: KeyboardEvent, index: number) => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[event.key];
    if (next === undefined || !months[next]) return;
    event.preventDefault();
    bars.current[next]?.focus();
  };

  return <div className="sales-trend">
    <div className="sales-trend-figures">
      <span>{month.title}{shown === last ? ' · ay davam edir' : ''}</span>
      <strong data-testid="sales-trend-amount">{cashAmount(month.amount, currency)}</strong>
      <small>{month.orders} sifariş{previous ? ` · əvvəlki ay ${cashAmount(previous.amount, currency)}` : ''}</small>
    </div>
    <div className="sales-trend-plot" role="group" aria-label="Aylıq satış qrafiki" onPointerLeave={() => setPicked(null)}>
      {ticks.map(tick => <div className="sales-trend-grid" key={tick} style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden="true">
        <span>{axisLabel(tick, top)}</span>
      </div>)}
      <div className="sales-trend-bars">
        {months.map((item, index) => <button type="button" key={item.key} ref={node => { bars.current[index] = node; }}
          className={`sales-trend-month${index === last ? ' is-current' : ''}${index === picked ? ' is-picked' : ''}`}
          tabIndex={index === shown ? 0 : -1} aria-label={`${item.title}: ${cashAmount(item.amount, currency)}, ${item.orders} sifariş`}
          onPointerEnter={() => setPicked(index)} onClick={() => setPicked(index)}
          onFocus={() => setPicked(index)} onBlur={() => setPicked(null)} onKeyDown={event => move(event, index)}>
          <span className="sales-trend-bar" style={{ height: `${(item.amount / top) * 100}%` }} />
          <small>{item.month}</small>
        </button>)}
      </div>
      {average !== null && <div className="sales-trend-average" style={{ bottom: `${(average / top) * 100}%` }} aria-hidden="true" />}
    </div>
    {average !== null && <p className="sales-trend-note">Aylıq orta: <b>{cashAmount(average, currency)}</b> <span>(bitmiş aylar üzrə)</span></p>}
  </div>;
}
