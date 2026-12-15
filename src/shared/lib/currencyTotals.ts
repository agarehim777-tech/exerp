// Amounts are kept per currency: CRM pipeline and Satış Kanban sums added AZN, USD and EUR amounts into one
// number and showed it with the ₼ sign.
import { cashAmount } from "../../services/format.js";

type Amount = { amount?: number | string | null; currency?: string | null };

export function sumByCurrency(rows: Amount[] = []): Array<{ currency: string; amount: number }> {
  const sums = new Map<string, number>();
  rows.forEach((row) => {
    const currency = String(row.currency || "AZN").toUpperCase();
    sums.set(currency, (sums.get(currency) || 0) + Number(row.amount || 0));
  });
  return [...sums].map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
    .sort((a, b) => (a.currency === "AZN" ? -1 : b.currency === "AZN" ? 1 : a.currency.localeCompare(b.currency)));
}

export function formatCurrencyTotals(rows: Amount[] = []): string {
  const totals = sumByCurrency(rows);
  return totals.length ? totals.map((row) => cashAmount(row.amount, row.currency)).join(" · ") : cashAmount(0, "AZN");
}
