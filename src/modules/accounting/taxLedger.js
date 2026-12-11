// Tax liabilities read from the general ledger, one month at a time.
// VAT: output VAT is posted to 2100 and input (recoverable) VAT to 1400. Payroll: closing a payroll month posts
// income tax, DSMF, unemployment and medical insurance to 2410–2440 (migration 20261210090000).
// VAT owed is worked out on the server (vat_balance, migration 20261211090000): VAT posted up to the month's end less
// what was already offset or paid; pay_vat settles it.
// Withheld income tax, social contributions and VAT are all due by the 20th of the following month.

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const EPSILON = 0.005;

/** "2026-11" → { from: "2026-11-01", to: "2026-11-30", due: "2026-12-20" } */
export function taxPeriodDates(period) {
  const [year, month] = String(period).split("-").map(Number);
  const pad = (n) => String(n).padStart(2, "0");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dueYear = month === 12 ? year + 1 : year;
  const dueMonth = month === 12 ? 1 : month + 1;
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(lastDay)}`,
    due: `${dueYear}-${pad(dueMonth)}-20`,
  };
}

/** The month before the one that contains `today` ("2026-12-11" → "2026-11"): its taxes fall due this month. */
export function previousTaxPeriod(today) {
  const [year, month] = String(today).split("-").map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

const daysBetween = (fromIso, toIso) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);

function statusFor({ outstanding, offset = 0, due, today, accrued }) {
  if (outstanding <= EPSILON) {
    if (offset > EPSILON) return "Əvəzləşdirilməyib";
    return accrued > EPSILON ? "Ödənilib" : "Öhdəlik yoxdur";
  }
  const daysLeft = daysBetween(today, due);
  if (daysLeft < 0) return "Gecikib";
  if (daysLeft === 0) return "Bu gün";
  if (daysLeft <= 7) return "Yaxınlaşır";
  return "Planlı";
}

const byCode = (rows) => new Map((rows || []).map((row) => [String(row.code), row]));
const credit = (row) => round2(Number(row?.credit || 0) - Number(row?.debit || 0));
const debit = (row) => round2(Number(row?.debit || 0) - Number(row?.credit || 0));

/**
 * @param {{ period: string, today: string, periodBalance: any[], vatBalance?: any, payrollTaxes: any[] }} input
 *   periodBalance: trial_balance rows for the month; vatBalance: vat_balance for the month (offset, payable,
 *   carry_forward; left out when it could not be read); payrollTaxes: payroll_tax_balance rows for the month.
 */
export function buildTaxLiabilityRows({ period, today, periodBalance, vatBalance, payrollTaxes }) {
  const { due } = taxPeriodDates(period);
  const month = byCode(periodBalance);
  const rows = [];

  if (vatBalance) {
    const outputVat = credit(month.get("2100"));
    const inputVat = debit(month.get("1400"));
    const offset = round2(vatBalance.offset);
    rows.push({
      key: "vat",
      title: "ƏDV",
      accounts: "2100 − 1400",
      detail: `Ay üzrə satış ƏDV-si ${outputVat.toFixed(2)} · əvəzləşdirilən ${inputVat.toFixed(2)}`
        + (offset > EPSILON ? ` · ödəniş zamanı əvəzləşdiriləcək ${offset.toFixed(2)}` : ""),
      accrued: round2(outputVat - inputVat),
      outstanding: Math.max(0, round2(vatBalance.payable)),
      offset,
      carryForward: Math.max(0, round2(vatBalance.carry_forward)),
      due,
    });
  }

  for (const tax of payrollTaxes || []) {
    rows.push({
      key: String(tax.code),
      title: tax.name,
      accounts: String(tax.code),
      detail: "Əmək haqqı ayı bağlananda hesablanır",
      accrued: round2(tax.accrued),
      outstanding: Math.max(0, round2(tax.outstanding)),
      offset: 0,
      carryForward: 0,
      due,
    });
  }

  return rows.map((row) => ({ ...row, status: statusFor({ ...row, today }) }));
}
