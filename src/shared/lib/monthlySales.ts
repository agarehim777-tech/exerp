import { formatMonthShort, formatMonthYear, toLocalIsoDate } from '../../services/date.js';

export const SALES_HISTORY_MONTHS = 12;

export interface MonthlySales { key: string; month: string; title: string; amount: number; orders: number }
interface SaleRow { order_date?: string | null; date?: string | null; created_at?: string | null; total?: unknown; amount?: unknown; currency?: string | null; status?: string | null }

const capital = (text: string) => text.charAt(0).toLocaleUpperCase('az-AZ') + text.slice(1);

/** First day of the oldest month on the chart, as YYYY-MM-DD. */
export function salesHistoryStart(now = new Date()): string {
  return toLocalIsoDate(new Date(now.getFullYear(), now.getMonth() - SALES_HISTORY_MONTHS + 1, 1));
}

/** Sales of one currency by month: the last twelve months, the current one last. Cancelled sales do not count. */
export function buildMonthlySales(sales: SaleRow[], now = new Date(), currency = 'AZN'): MonthlySales[] {
  const months = Array.from({ length: SALES_HISTORY_MONTHS }, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth() - SALES_HISTORY_MONTHS + 1 + index, 1);
    return { key: toLocalIsoDate(start).slice(0, 7), month: capital(formatMonthShort(start)), title: capital(formatMonthYear(start)), amount: 0, orders: 0 };
  });
  const byKey = new Map(months.map(month => [month.key, month]));
  for (const sale of sales) {
    const status = String(sale.status || '').toLocaleLowerCase('az-AZ');
    if (status === 'cancelled' || status.includes('ləğv')) continue;
    if ((String(sale.currency || 'AZN').trim().toUpperCase() || 'AZN') !== currency) continue;
    const month = byKey.get(String(sale.order_date || sale.date || sale.created_at || '').slice(0, 7));
    if (!month) continue;
    month.amount += Math.max(0, Number(sale.total ?? sale.amount ?? 0) || 0);
    month.orders += 1;
  }
  return months;
}

/**
 * Average of the finished months since the first sale on the chart: months before the company sold anything and
 * the month still running would pull it down. Null with fewer than two such months.
 */
export function averageMonthlySales(months: MonthlySales[]): number | null {
  const first = months.findIndex(month => month.amount > 0);
  const finished = first < 0 ? [] : months.slice(first, -1);
  return finished.length < 2 ? null : finished.reduce((sum, month) => sum + month.amount, 0) / finished.length;
}

/** Round axis steps (1, 2, 2.5 or 5 times a power of ten) from zero to the first step at or above the maximum. */
export function axisTicks(maximum: number): number[] {
  if (!(maximum > 0)) return [0];
  const power = 10 ** Math.floor(Math.log10(maximum / 4));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(size => size * 4 >= maximum) || maximum / 4;
  return Array.from({ length: Math.ceil(maximum / step - 1e-9) + 1 }, (_, index) => Number((index * step).toPrecision(12)));
}
