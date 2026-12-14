// The currencies a sale or a purchase can be in: AZN, plus the currency of each active cash account
// (20261218090000). With AZN accounts only there is nothing to choose, and the forms hide the field.
/**
 * @param {Array<string | { currency?: string | null, is_active?: boolean | null }>} accounts
 * @param {string | null | undefined} [current] the document's own currency, kept even without an account
 * @returns {string[]}
 */
export function currencyChoices(accounts = [], current = "") {
  const choices = new Set(["AZN"]);
  for (const account of accounts || []) {
    if (account && typeof account === "object" && account.is_active === false) continue;
    const code = typeof account === "string" ? account : account?.currency;
    if (code && String(code).trim()) choices.add(String(code).trim().toUpperCase());
  }
  if (current && String(current).trim()) choices.add(String(current).trim().toUpperCase());
  return [...choices];
}
