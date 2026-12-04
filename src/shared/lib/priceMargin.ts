// Sale price against unit cost. A price below cost sells at a loss: the UI warns but never blocks,
// because discounts and clearance sales are sometimes deliberate.
import { money } from "../../services/format.js";

export type PriceMargin = {
  price: number;
  cost: number;
  /** Price minus cost per unit, in cents-exact manats. */
  margin: number;
  /** Margin as a share of the price, or null when the price is 0. */
  marginPct: number | null;
  /** True when there is a known cost and the price is below it. */
  isLoss: boolean;
};

const cents = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
};

export function getPriceMargin(price: unknown, cost: unknown): PriceMargin {
  const salePrice = cents(price);
  const unitCost = cents(cost);
  const margin = cents(salePrice - unitCost);
  return {
    price: salePrice,
    cost: unitCost,
    margin,
    marginPct: salePrice > 0 ? Math.round((margin / salePrice) * 1000) / 10 : null,
    isLoss: unitCost > 0 && salePrice < unitCost,
  };
}

export function isLossPrice(price: unknown, cost: unknown): boolean {
  return getPriceMargin(price, cost).isLoss;
}

/** "Zərərə satış: maya 1.041,72 ₼, hər ədəd −41,72 ₼" or "" when the price covers the cost. */
export function lossPriceNote(price: unknown, cost: unknown): string {
  const result = getPriceMargin(price, cost);
  if (!result.isLoss) return "";
  return `Zərərə satış: maya ${money(result.cost)}, hər ədəd −${money(Math.abs(result.margin))}`;
}
