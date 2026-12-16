import { describe, expect, it } from "vitest";
import { buildRealtimeDashboard, countTrend } from "../pages/DashboardPage.jsx";

it("calculates monthly revenue, trends and chart in the selected currency only", () => {
  const orders = [
    { date: "2026-10-03", amount: 100, currency: "AZN" },
    { date: "2026-11-03", amount: 120, currency: "AZN" },
    { date: "2026-10-03", amount: 80, currency: "USD" },
    { date: "2026-11-03", amount: 50, currency: "USD" },
    { date: "2026-11-04", amount: 999, currency: "USD", status: "cancelled" },
  ];
  const now = new Date(2026, 10, 15);
  expect(buildRealtimeDashboard(orders, [], now)).toMatchObject({ revenue: 120, previousRevenue: 100, revenueChange: 20 });
  const usd = buildRealtimeDashboard(orders, [], now, "USD");
  expect(usd).toMatchObject({ revenue: 50, previousRevenue: 80, revenueChange: -37.5, openOrders: 4 });
  expect(usd.chart.slice(-2).map(row => row.amount)).toEqual([80, 50]);
});

describe("realtime dashboard calculations", () => {
  it("calculates current month metrics and five-month chart from live rows", () => {
    const dashboard = buildRealtimeDashboard(
      [
        { id: "1", order_date: "2026-08-05", total: 1200, status: "confirmed", customerId: "c1" },
        { id: "2", order_date: "2026-08-18", total: 800, status: "delivered", customerId: "c2" },
        { id: "3", order_date: "2026-07-10", total: 1000, status: "confirmed", customerId: "c3" },
        { id: "4", order_date: "2026-08-11", total: 500, status: "cancelled", customerId: "c4" },
      ],
      [
        { id: "c1", created_at: "2026-08-02T10:00:00Z" },
        { id: "c2", created_at: "2026-06-02T10:00:00Z" },
      ],
      new Date("2026-08-22T12:00:00"),
    );

    expect(dashboard.revenue).toBe(2000);
    // Active = bought this month (cancelled and last month's sales do not count), like Hesabatlar.
    expect(dashboard.activeCustomers).toBe(2);
    expect(dashboard.totalCustomers).toBe(2);
    expect(dashboard.newCustomers).toBe(1);
    expect(dashboard.openOrders).toBe(2);
    expect(dashboard.chart.map((row) => row.month)).toEqual(["Apr", "May", "İyn", "İyl", "Avq"]);
    expect(dashboard.chart.at(-1).amount).toBe(2000);
    expect(dashboard.previousActiveCustomers).toBe(1);
  });

  it("compares this week's orders with the same days of last week", () => {
    const dashboard = buildRealtimeDashboard(
      [
        { id: "1", order_date: "2026-08-17", total: 100, status: "confirmed" },
        { id: "2", order_date: "2026-08-19", total: 100, status: "confirmed" },
        { id: "3", order_date: "2026-08-11", total: 100, status: "confirmed" },
        { id: "4", order_date: "2026-08-14", total: 100, status: "confirmed" },
      ],
      [],
      new Date("2026-08-19T12:00:00"),
    );
    expect(dashboard.weeklyOrders).toBe(2);
    // Last Monday to last Wednesday: the 11th counts, Friday the 14th is later in the week than today.
    expect(dashboard.previousWeeklyOrders).toBe(1);
  });
});

describe("countTrend", () => {
  it("says the change in words and colours it", () => {
    expect(countTrend(5, 2, "ay")).toEqual({ trend: "+3 keçən aya", trendTone: "up" });
    expect(countTrend(1, 3, "həftə")).toEqual({ trend: "2 az keçən həftəyə", trendTone: "down" });
    expect(countTrend(4, 4, "ay")).toEqual({ trend: "Keçən ayla eyni", trendTone: "neutral" });
  });
});
