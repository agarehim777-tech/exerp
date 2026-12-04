import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CASH_CATEGORY_LABELS, CREDIT_INITIAL_PAYMENT_LABEL } from "../shared/lib/cashCategories.ts";

// Live check: Kassa called a credit down payment one thing and the credit card another ("Əlavə ilkin ödəniş").
it("names a credit down payment the same in Kassa and on the credit card", () => {
  expect(CREDIT_INITIAL_PAYMENT_LABEL).toBe("Kreditin ilkin ödənişi");
  expect(CASH_CATEGORY_LABELS.credit_initial).toBe(CREDIT_INITIAL_PAYMENT_LABEL);
  const card = readFileSync("src/modules/credits/CreditInitialPayments.jsx", "utf8");
  expect(card).not.toContain("Əlavə ilkin ödəniş");
  expect(card.match(/CREDIT_INITIAL_PAYMENT_LABEL/g)).toHaveLength(3);
  expect(readFileSync("src/modules/finance/CashbookPage.jsx", "utf8")).toContain('from "../../shared/lib/cashCategories.ts"');
});
