import { describe, expect, it } from "vitest";
import { buildCustomerScore, buildCustomerTimeline } from "../modules/crm/customer360Analytics.js";

describe("customer 360 analytics", () => {
  it("risk və müştəri dəyərini real əməliyyatlardan hesablayır", () => {
    const result = buildCustomerScore({
      orders: [{ total: 5000 }], payments: [{ amount: 1800 }],
      credits: [{ risk_score: 40, installments: [
        { status: "overdue", due_date: "2026-01-10", principal_due: 500, principal_paid: 100 },
        // Late by date although the nightly refresh has not marked it yet; penalty counts too.
        { status: "pending", due_date: "2026-02-10", principal_due: 300, principal_paid: 0, penalty_due: 5, penalty_paid: 0 },
        { status: "pending", due_date: "2999-01-01", principal_due: 300, principal_paid: 0 },
      ] }],
    });
    expect(result.revenue).toBe(5000);
    expect(result.overduePrincipal).toBe(705);
    expect(result.riskScore).toBeGreaterThanOrEqual(40);
    expect(result.customerScore).toBeGreaterThan(0);
  });

  it("bütün müştəri hadisələrini vahid timeline-da tarixə görə sıralayır", () => {
    const rows = buildCustomerTimeline({
      orders: [{ id: "o1", order_no: "SF-1", order_date: "2026-01-01", total: 100, status: "delivered" }],
      credits: [{ id: "c1", contract_no: "KR-1", created_at: "2026-01-02", principal: 100, status: "active" }],
      payments: [{ id: "p1", credit_id: "c1", receipt_no: "QB-1", paid_at: "2026-01-03", amount: 20 }],
    });
    expect(rows.map(row => row.type)).toEqual(["Ödəniş", "Kredit", "Satış"]);
  });
});
