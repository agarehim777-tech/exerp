import { readFileSync } from "node:fs";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useKpiViews } from "../shared/selectors/kpiViews.js";
import { bonusStatusLabel } from "../shared/lib/bonusStatus.ts";

afterEach(cleanup);
const row = (date, seller, bonusAmount) => ({ id: `${date}-${seller}`, orderId: "SF-1006", date, seller, paid: 100, rate: 2, bonusAmount, status: "accrued" });

// Live (KPI, 2026-12): the payout fund 5,28 ₼ included 4,50 ₼ accrued in November. Closing a period stores the
// snapshot's payout, so every month would have paid all earlier bonuses again.
it("pays a KPI period only the bonuses accrued in that month", () => {
  const bonusLedger = { entries: [{}], rows: [row("2026-11-23", "Seyidov Fəqan", 2), row("2026-12-04", "Seyidov Fəqan", 0.52)] };
  const state = { orders: [], employees: [{ id: "e1", name: "Seyidov Fəqan", kpi: 0 }], kpiTargets: [] };
  const { result } = renderHook(() => useKpiViews({ state, selectedKpiPeriod: "2026-12", kpiLedger: { data: null }, bonusLedger }));
  expect(result.current.salesBonusRows).toHaveLength(2);
  expect(result.current.periodBonusRows.map((r) => r.date)).toEqual(["2026-12-04"]);
  expect(result.current.kpiEmployeeRows.find((r) => r.name === "Seyidov Fəqan").salesBonus).toBe(0.52);
});

it("shows bonus statuses in Azerbaijani and counts orders, not receipts", () => {
  expect(bonusStatusLabel("accrued")).toBe("Hesablanıb");
  expect(bonusStatusLabel("paid")).toBe("Ödənilib");
  const page = readFileSync("src/pages/BonusesPage.jsx", "utf8");
  expect(page).toContain("bonusStatusLabel(row.status)");
  expect(page).toContain("orders: orderIds.size");
  expect(page).toContain("if (seenOrders.has(row.orderId)) return;");
  expect(page).toContain('"Bütün dövrlər"');
  expect(readFileSync("src/pages/KpiPage.jsx", "utf8")).toContain('from "../shared/lib/bonusStatus.ts"');
  const ledger = readFileSync("src/shared/hooks/useSalesBonusLedger.js", "utf8");
  expect(ledger).toContain("items:order_items(qty,unit_price,description,line_no,product:products(name))");
});

it("labels report figures by what they count", () => {
  const page = readFileSync("src/modules/reports/ReportsPage.jsx", "utf8");
  expect(page).toContain('label="Satış dövriyyəsi"');
  expect(page).toContain("ƏDV daxil");
  expect(page).toContain("təsdiq gözləyir");
  expect(page).not.toContain("təsdiq gözləyənlər daxil");
  expect(page).not.toContain("data sətri");
  expect(page).toContain("formatExportTime(row.at)");
  expect(readFileSync("src/shared/hooks/useReportTotals.ts", "utf8")).toContain('mədaxil`, count:');
});
