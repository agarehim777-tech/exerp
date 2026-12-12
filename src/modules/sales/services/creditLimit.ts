import { money } from "../../../services/format.js";

export type CreditExposure = { credit_limit: number; exposure: number; available: number | null };

/**
 * A warning when a sale would take the customer over the credit limit, or null. A limit of 0 means no limit.
 * The warning does not block the sale.
 */
export function creditLimitWarning(exposure: CreditExposure | null | undefined, unpaidPart: number): string | null {
  const limit = Number(exposure?.credit_limit || 0);
  if (!exposure || limit <= 0) return null;
  const open = Number(exposure.exposure || 0);
  const after = Math.round((open + Math.max(0, Number(unpaidPart) || 0)) * 100) / 100;
  if (after <= limit + 0.004) return null;
  return `Kredit limiti aşılır: limit ${money(limit)}, açıq borc ${money(open)}, bu satışla ${money(after)}.`;
}
