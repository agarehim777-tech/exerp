// One wording for sales order statuses on every screen. The sales lifecycle the app works with is
// approved -> delivered / cancelled, so the server's intermediate statuses read as "Təsdiqlənib". Four pages
// used their own words ("Təsdiqləndi", "Yeni", "Hazırlanır", "Təhvil verildi", ...) for the same order.
// "Təhvil verilib" / "Ləğv edilib" are also what the legacy order rows compare against.
export const ORDER_STATUS_LABELS: Record<string, string> = Object.freeze({
  draft: "Təsdiqlənib",
  pending: "Təsdiqlənib",
  confirmed: "Təsdiqlənib",
  processing: "Təsdiqlənib",
  shipped: "Təsdiqlənib",
  delivered: "Təhvil verilib",
  cancelled: "Ləğv edilib",
});

export function orderStatusLabel(status: unknown): string {
  const code = String(status ?? "");
  return ORDER_STATUS_LABELS[code] || code || "Təsdiqlənib";
}
