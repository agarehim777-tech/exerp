import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { publicHealthSummary, publicScanSummary } from "../../scripts/operational-health-public-log.mjs";
import { buildOperationalHealth } from "../shared/lib/operationalHealth.js";

// The repository's Actions logs are public; the nightly audit used to print the tenant id and every issue's
// order/contract numbers and cash descriptions there.
it("summarises the audit report with counts per issue kind only", () => {
  const report = buildOperationalHealth({
    orders: [{ id: "o1", order_no: "SF-1006", status: "cancelled" }],
    credits: [{ id: "c1", order_id: "o1", contract_no: "IN-1007", status: "active" }, { id: "c2", order_id: null, contract_no: "IN-9", status: "active" }],
    cashTransactions: [], reservations: [], balances: [], invoices: [], deliveries: [], accountingEvents: [],
  });
  const summary = publicHealthSummary(report);
  expect(summary.healthy).toBe(false);
  expect(summary.critical).toBe(report.summary.critical);
  expect(Object.values(summary.issueKinds).reduce((a, b) => a + b, 0)).toBe(report.issues.length);
  const text = JSON.stringify(summary);
  for (const secret of ["SF-1006", "IN-1007", "IN-9", "o1", "c1", "c2"]) expect(text).not.toContain(secret);
});

it("summarises the server scan with counts per type only", () => {
  const scan = { report_id: "r-1", critical_count: 2, issues: [
    { type: "active_credit_on_cancelled_order", order_id: "o1", order_no: "SF-1006", count: 1 },
    { type: "active_credit_on_cancelled_order", order_id: "o2", order_no: "SF-1007", count: 1 },
  ] };
  expect(publicScanSummary(scan)).toEqual({ criticalCount: 2, issueKinds: { active_credit_on_cancelled_order: 2 } });
  expect(JSON.stringify(publicScanSummary(scan))).not.toMatch(/SF-|o1|r-1/);
});

it("prints details only outside CI and never response bodies", () => {
  const script = readFileSync("scripts/verify-operational-health.mjs", "utf8");
  expect(script).toContain("publicHealthSummary(report)");
  expect(script).toContain("publicScanSummary(scan)");
  expect(script.match(/report\.issues|scan\.issues/g)).toHaveLength(2);
  expect(script.match(/if \(!process\.env\.CI\) console\.log/g)).toHaveLength(2);
  expect(script).not.toMatch(/JSON\.stringify\(body\)|JSON\.stringify\(scan\)\.slice|\.\.\.report\.summary, issues/);
});
