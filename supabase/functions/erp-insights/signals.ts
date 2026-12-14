// Deterministic signals and recommendations of the AI Tövsiyələr page. Pure functions, so the rules can be
// tested without Deno or a database (src/test/erp-insights-signals.test.ts).

export const num = (value: unknown) => Number(value ?? 0) || 0;

// Only these credits can be late. Installments of cancelled, closed or draft credits stay in the table (the
// credit history keeps them) but are no longer owed; counting them showed debt the Kreditlər page does not.
export const LIVE_CREDIT_STATUSES = ["active", "overdue"];
const SETTLED_INSTALLMENT_STATUSES = new Set(["paid", "waived", "cancelled"]);

// "12.052,00 ₼" like services/format.js. Deno, like Chromium, has no Azerbaijani locale data:
// toLocaleString("az-AZ") printed "12,052.00".
export function money(value: number, currency = "AZN") {
  const fixed = Math.abs(num(value)).toFixed(2);
  const [whole, cents] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${num(value) < 0 ? "-" : ""}${grouped},${cents} ${currency === "AZN" ? "₼" : currency}`;
}

type Rows = { data?: any[] | null; count?: number | null } | null | undefined;
const rowsOf = (result: Rows) => result?.data ?? [];

export function buildSignals({ balances, installments, openOrders, openPos, invoices, dashboard, today, from }: {
  balances: Rows; installments: Rows; openOrders: Rows; openPos: Rows; invoices: Rows;
  dashboard?: { data?: unknown } | null; today: string; from: string;
}) {
  const lowStock = rowsOf(balances)
    // A deleted (deactivated) product keeps its stock rows for history; it is not something to reorder.
    .filter((row: any) => row.product && row.product.is_active !== false)
    .map((row: any) => ({
      product: row.product?.name ?? "—",
      productId: row.product_id ?? row.product?.sku ?? row.product?.name,
      sku: row.product?.sku ?? "",
      qty: num(row.on_hand) - num(row.reserved) - num(row.problem_qty),
      minimum: Math.max(num(row.minimum_level), num(row.product?.minimum_stock)),
    }))
    .filter((row: any) => row.qty <= row.minimum);

  const overdueCredit = rowsOf(installments)
    .filter((row: any) => LIVE_CREDIT_STATUSES.includes(String(row.credit?.status || ""))
      && !SETTLED_INSTALLMENT_STATUSES.has(String(row.status || ""))
      && row.due_date && row.due_date < today)
    .map((row: any) => ({
      contract: row.credit?.contract_no ?? "—",
      customer: row.credit?.customer?.name ?? "—",
      dueDate: row.due_date,
      remaining: num(row.principal_due) - num(row.principal_paid) + num(row.penalty_due) - num(row.penalty_paid),
    }))
    .filter((row: any) => row.remaining > 0);

  const overdueInvoices = rowsOf(invoices).map((row: any) => ({
    invoice: row.invoice_no,
    customer: row.customer?.name ?? "—",
    dueDate: row.due_date,
    currency: String(row.currency || "AZN").toUpperCase(),
    remaining: num(row.total) - num(row.paid_amount),
    overdue: row.due_date ? row.due_date < today : false,
  })).filter((row: any) => row.remaining > 0);
  const lateInvoices = overdueInvoices.filter(row => row.overdue);
  const invoiceTotals = new Map<string, number>();
  lateInvoices.forEach(row => invoiceTotals.set(row.currency, (invoiceTotals.get(row.currency) || 0) + row.remaining));
  const overdueInvoiceTotals = [...invoiceTotals].sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }));

  return {
    period: { from, to: today },
    salesSummary: dashboard?.data ?? null,
    lowStock: lowStock.slice(0, 25),
    lowStockCount: new Set(lowStock.map(row => row.productId)).size,
    overdueCredit: overdueCredit.slice(0, 20),
    // Late installments are grouped per credit: "8 kredit" counted eight installments of one contract.
    overdueCreditCount: new Set(overdueCredit.map((row: any) => row.contract)).size,
    overdueCreditTotal: overdueCredit.reduce((sum: number, row: any) => sum + row.remaining, 0),
    overdueInvoices: overdueInvoices.slice(0, 20),
    overdueInvoiceTotal: overdueInvoiceTotals.find(row => row.currency === "AZN")?.amount ?? 0,
    overdueInvoiceTotals,
    overdueInvoiceCount: lateInvoices.length,
    openOrders: rowsOf(openOrders).slice(0, 20),
    openOrderCount: openOrders?.count ?? rowsOf(openOrders).length,
    openPurchaseOrders: rowsOf(openPos).slice(0, 20),
    openPurchaseOrderCount: openPos?.count ?? rowsOf(openPos).length,
  };
}

export type Signals = ReturnType<typeof buildSignals>;

export type Insight = {
  key: string;
  category: "sales" | "procurement" | "inventory" | "receivables" | "hr" | "general";
  priority: "high" | "medium" | "low";
  title: string;
  detail: string;
  action: string;
  impact: string;
};

export function buildInsights(signals: Signals, dismissedKeys: Set<string>): Insight[] {
  const insights: Insight[] = [];
  const add = (insight: Insight) => {
    if (!dismissedKeys.has(insight.key)) insights.push(insight);
  };

  if (signals.overdueCreditTotal > 0) {
    add({
      key: "overdue-credit-collection",
      category: "receivables",
      priority: "high",
      title: "Gecikmiş kredit ödənişlərini toplayın",
      detail: `${signals.overdueCreditCount} kredit üzrə ümumilikdə ${money(signals.overdueCreditTotal)} gecikmiş borc var.`,
      action: "Ən köhnə gecikmələrdən başlayaraq müştərilərlə əlaqə saxlayın və ödəniş planını yeniləyin.",
      impact: `${money(signals.overdueCreditTotal)} pul axını riski`,
    });
  }

  if (signals.overdueInvoiceCount > 0) {
    const amounts = signals.overdueInvoiceTotals.map(row => money(row.amount, row.currency)).join(" · ");
    add({
      key: "overdue-invoice-collection",
      category: "receivables",
      priority: "high",
      title: "Vaxtı keçmiş fakturaları bağlayın",
      detail: `${signals.overdueInvoiceCount} faktura üzrə ${amounts} vaxtı keçmiş debitor borcu var.`,
      action: "Məsul şəxsləri təyin edin və fakturalar üzrə ödəniş tarixlərini təsdiqləyin.",
      impact: `${amounts} debitor riski`,
    });
  }

  if (signals.lowStockCount > 0) {
    const sample = signals.lowStock.slice(0, 3).map((row: any) => `${row.product} (${row.qty})`).join(", ");
    add({
      key: "low-stock-replenishment",
      category: "inventory",
      priority: signals.lowStockCount >= 5 ? "high" : "medium",
      title: "Azalan stokları tamamlayın",
      detail: `${signals.lowStockCount} məhsul aşağı qalıqdadır${sample ? `: ${sample}` : ""}.`,
      action: "Minimum stok və açıq alış sifarişlərini müqayisə edib çatışmayan miqdar üçün alış sifarişi yaradın.",
      impact: `${signals.lowStockCount} məhsul üzrə satış itkisi riski`,
    });
  }

  if (signals.openOrderCount > 0) {
    add({
      key: "open-sales-orders",
      category: "sales",
      priority: "medium",
      title: "Açıq satış sifarişlərini tamamlayın",
      detail: `${signals.openOrderCount} satış sifarişi təsdiq və ya təhvil mərhələsini gözləyir.`,
      action: "Anbar rezervini və təhvil imkanını yoxlayıb gecikən sifarişlərə məsul şəxs təyin edin.",
      impact: `${signals.openOrderCount} açıq sifariş`,
    });
  }

  if (signals.openPurchaseOrderCount > 0) {
    add({
      key: "open-purchase-orders",
      category: "procurement",
      priority: "medium",
      title: "Açıq alış sifarişlərini izləyin",
      detail: `${signals.openPurchaseOrderCount} alış sifarişi hələ tam qəbul edilməyib.`,
      action: "Təchizatçılardan gözlənilən tarixləri dəqiqləşdirin və gecikən mədaxilləri prioritetləşdirin.",
      impact: `${signals.openPurchaseOrderCount} açıq alış sifarişi`,
    });
  }

  if (!insights.length) {
    insights.push({
      key: "operations-stable",
      category: "general",
      priority: "low",
      title: "Kritik əməliyyat riski görünmür",
      detail: "Cari 30 günlük məlumatda gecikmiş borc, aşağı stok və açıq əməliyyat siqnalı tapılmadı.",
      action: "Göstəriciləri mütəmadi izləməyə davam edin.",
      impact: "Kritik risk yoxdur",
    });
  }

  return insights.slice(0, 8);
}
