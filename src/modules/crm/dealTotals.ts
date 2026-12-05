// Deal amounts are kept per currency: the pipeline header and stage columns added AZN, USD and EUR amounts into one
// number and showed it with the ₼ sign.
import { cashAmount } from "../../services/format.js";

type Deal = { amount?: number | string | null; currency?: string | null };

export function sumByCurrency(deals: Deal[] = []): Array<{ currency: string; amount: number }> {
  const sums = new Map<string, number>();
  deals.forEach((deal) => {
    const currency = String(deal.currency || "AZN").toUpperCase();
    sums.set(currency, (sums.get(currency) || 0) + Number(deal.amount || 0));
  });
  return [...sums].map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
    .sort((a, b) => (a.currency === "AZN" ? -1 : b.currency === "AZN" ? 1 : a.currency.localeCompare(b.currency)));
}

export function formatCurrencyTotals(deals: Deal[] = []): string {
  const totals = sumByCurrency(deals);
  return totals.length ? totals.map((row) => cashAmount(row.amount, row.currency)).join(" · ") : cashAmount(0, "AZN");
}
