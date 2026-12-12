import { describe, expect, it } from "vitest";
import { creditLimitWarning } from "../modules/sales/services/creditLimit.ts";
import { money } from "../services/format.js";

// The sales form warns (does not block) when a sale would take the customer over the credit limit.
describe("creditLimitWarning", () => {
  it("says nothing without a limit or while the figures load", () => {
    expect(creditLimitWarning(null, 500)).toBeNull();
    expect(creditLimitWarning({ credit_limit: 0, exposure: 9000, available: null }, 500)).toBeNull();
  });

  it("says nothing when the sale stays within the limit", () => {
    expect(creditLimitWarning({ credit_limit: 1000, exposure: 600, available: 400 }, 400)).toBeNull();
  });

  it("warns with the limit, the open amount and the total after the sale", () => {
    const text = creditLimitWarning({ credit_limit: 1000, exposure: 600, available: 400 }, 450);
    expect(text).toMatch(/^Kredit limiti aşılır/);
    expect(text).toBe(`Kredit limiti aşılır: limit ${money(1000)}, açıq borc ${money(600)}, bu satışla ${money(1050)}.`);
  });
});
