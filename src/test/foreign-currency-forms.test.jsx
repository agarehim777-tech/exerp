import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { currencyChoices } from "../shared/lib/cashCurrencies.js";

const source = (path) => readFileSync(path, "utf8");

// 20261218090000: a sale or purchase can be in another currency only when the company has a cash account in it.
describe("currency choice follows the cash accounts", () => {
  it("offers AZN alone without a foreign cash account, and each account currency with one", () => {
    expect(currencyChoices([{ currency: "AZN" }])).toEqual(["AZN"]);
    expect(currencyChoices([{ currency: "AZN" }, { currency: "usd" }, { currency: "EUR", is_active: false }])).toEqual(["AZN", "USD"]);
    expect(currencyChoices(["AZN", "USD", "USD"])).toEqual(["AZN", "USD"]);
    // A document already in a currency keeps it on the list.
    expect(currencyChoices([], "EUR")).toEqual(["AZN", "EUR"]);
  });

  it("hides the field and its hard-coded USD/EUR list on sales and purchase forms", () => {
    for (const path of ["src/modules/sales/OrderDrawer.jsx", "src/modules/procurement/tabs/PurchaseOrdersTab.jsx", "src/modules/procurement/tabs/InvoicesTab.jsx"]) {
      const text = source(path);
      expect(text).not.toMatch(/<option( value="USD")?>USD<\/option>|<option( value="EUR")?>EUR<\/option>/);
      expect(text).toMatch(/currencyChoices\((cashAccounts|currencyOptions), (draft|form)\.currency\)\.length > 1 &&/);
    }
    const modal = source("src/modules/sales/components/SalesOrderModal.jsx");
    expect(modal).toMatch(/currencyOptions\.length > 1 &&/);
    // Credit stays in AZN.
    expect(modal).toMatch(/\{currency === "AZN" && <option>Kredit<\/option>\}/);
    expect(source("src/shared/state/recordCreationActions.js")).toMatch(/currency: String\(values\.currency \|\| "AZN"\)\.toUpperCase\(\)/);
  });

  it("explains the server's refusals in Azerbaijani", async () => {
    const { describeFinanceError } = await import("../shared/lib/financeErrors.js");
    expect(describeFinanceError({ message: "foreign_currency_not_supported" })).toMatch(/aktiv kassa yoxdur/);
    expect(describeFinanceError({ message: "exchange_rate_missing" })).toMatch(/Valyutalar/);
    expect(describeFinanceError({ message: "foreign_currency_credit_not_supported" })).toMatch(/Kredit yalnız AZN/);
  });
});
