import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from "../lib/orderStatus.ts";
import { toLocalIsoDate } from "../../services/date.js";
// Adapters bridging Supabase DB shape <-> legacy App.jsx state shape.
// Non-destructive: fills in fields the 100+ report/build* functions expect.

export function dbCustomerToLegacy(c) {
  if (!c) return null;
  let customerMeta = {};
  try {
    const prefix = '__crm_meta__:';
    if (String(c.notes || '').startsWith(prefix)) customerMeta = JSON.parse(String(c.notes).slice(prefix.length));
  } catch { customerMeta = {}; }
  return {
    id: c.id,
    name: c.name,
    fin: c.fin || customerMeta.fin_code || c.tax_id || c.id,
    fin_code: c.fin || customerMeta.fin_code || (c.tax_id && !/^\d{10}$/.test(c.tax_id) ? c.tax_id : ""),
    identity_card_no: customerMeta.identity_card_no || "",
    tax_id: c.tax_id || "",
    phone: c.phone || "",
    email: c.email || "",
    address: c.address || "",
    segment: "Standart",
    notes: c.notes || "",
    createdAt: c.created_at,
    _source: "db",
  };
}

export function dbProductToLegacy(p) {
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    sku: p.sku,
    price: Number(p.price) || 0,
    salePrice: Number(p.price) || 0,
    costPrice: Number(p.cost_price) || 0,
    currency: p.currency || "AZN",
    vatRate: Number(p.vat_rate) || 0,
    unit: p.unit || "pcs",
    category: p.description || "Digər",
    reorderLevel: Number(p.minimum_stock) || 0,
    recommendedOrderQty: Number(p.recommended_order_qty) || 0,
    serialTracked: Boolean(p.serial_tracked),
    status: p.is_active ? "Aktiv" : "Passiv",
    description: p.description || "",
    imagePath: p.image_path || "",
    imageUrl: p.image_url || "",
    createdAt: p.created_at,
    _source: "db",
  };
}

const STATUS_MAP = ORDER_STATUS_LABELS;

export function dbOrderToLegacy(o) {
  if (!o) return null;
  const customerName = o.customer?.name || "Naməlum müştəri";
  const items = Array.isArray(o.items) ? o.items : [];
  const productLines = items.map((it) => ({
    id: it.id,
    product: it.description || "",
    qty: Number(it.qty) || 0,
    unitPrice: Number(it.unit_price) || 0,
    // Order screens, the dashboard's product sales and the reports read line.price (normalizeOrderProductLines);
    // without it every server order line counted as 0 ₼.
    price: Number(it.unit_price) || 0,
    total: Number(it.line_total) || 0,
  }));
  const amount = Number(o.total) || 0;
  const paid = Math.max(0, Number(o.paid_amount || 0));
  const credit = Array.isArray(o.credit) ? o.credit[0] : o.credit;
  const paidInitial = Math.max(0, Number(credit?.initial_payment || 0));
  const requiredInitial = credit ? Math.max(0, Number(credit.required_initial ?? paidInitial)) : 0;
  const creditInstallments = [...(credit?.installments || [])]
    .sort((a, b) => Number(a.installment_no) - Number(b.installment_no))
    .map(row => ({ id: row.id, month: Number(row.installment_no), due: row.due_date,
      amount: Number(Math.max(0, Number(row.principal_due) - Number(row.principal_paid)).toFixed(2)),
      // The scheduled instalment itself; amount above is what is still open on it.
      scheduled: Number(Number(row.principal_due || 0).toFixed(2)),
      // Late penalty still owed; the Borclar page and the overdue totals count it with the principal.
      penalty: Number(Math.max(0, Number(row.penalty_due || 0) - Number(row.penalty_paid || 0)).toFixed(2)),
      waived: row.status === 'waived' }))
    .map(row => (row.waived ? { ...row, amount: 0, penalty: 0 } : row));
  // A started credit owes what its schedule still shows (principal + penalty), like Borclar; before the schedule
  // exists (draft) it owes the principal less what was paid.
  const scheduleBalance = creditInstallments.reduce((sum, row) => sum + row.amount + row.penalty, 0);
  // Credit payments for the credit card's history (reversed ones are gone from the debt, so from the list too).
  const creditPayments = (credit?.payments || [])
    .filter(row => !row.reversed_at)
    .sort((a, b) => String(b.paid_at || "").localeCompare(String(a.paid_at || "")))
    .map(row => ({ id: row.id, date: String(row.paid_at || "").slice(0, 10), principal: Number(row.principal_amount || 0),
      penalty: Number(row.penalty_amount || 0), cashIn: Number(row.amount || 0) }));
  const delivery = Array.isArray(o.delivery) ? o.delivery[0] : o.delivery;
  const reservation = o.reservations?.find(row => row.status === 'active');
  let acceptanceNote = delivery?.acceptance_note || "";
  let acceptanceMeta = {};
  try {
    const parsed = JSON.parse(acceptanceNote);
    if (parsed && typeof parsed === "object") {
      acceptanceMeta = parsed;
      acceptanceNote = parsed.note || "";
    }
  } catch {
    acceptanceMeta = {};
  }
  const sellerBonuses = [...(o.bonus_assignments || [])]
    .sort((a, b) => Number(a.position || 1) - Number(b.position || 1))
    .map((row) => ({
    seller: row.seller_name,
    bonus: Number(row.rate || 0),
  }));
  return {
    id: o.id,
    orderNo: o.order_no,
    customer: customerName,
    customerId: o.customer_id,
    fin: "",
    amount,
    paid,
    paid_amount: paid,
    outstanding: Math.max(0, amount - paid),
    currency: o.currency || "AZN",
    date: o.order_date,
    // Delivered date when the delivery is done; the order date before that.
    deliveryDate: String((Array.isArray(o.delivery) ? o.delivery[0] : o.delivery)?.delivered_at || "").slice(0, 10) || o.order_date,
    // The sale's own payment due date; receivables fall back to order date + payment terms only without it.
    dueDate: o.due_date || null,
    status: STATUS_MAP[o.status] || "Yeni",
    // The stored method (orders.payment_method); every non-credit sale used to read as "Nağd".
    paymentMethod: credit ? "Kredit" : PAYMENT_METHOD_LABELS[o.payment_method] || "Nağd",
    paymentStatus: o.payment_status || (paid >= amount && amount > 0 ? "Ödənilib" : paid > 0 ? "Qismən ödənilib" : "Ödənilməyib"),
    payment_status: o.payment_status || (paid >= amount && amount > 0 ? "paid" : paid > 0 ? "partial" : "unpaid"),
    creditId: credit?.id || null,
    contractId: credit?.contract_no || null,
    creditMonths: Number(credit?.term_months || 0) || null,
    initialPayment: requiredInitial,
    initialPaid: paidInitial,
    requiredInitial,
    creditPrincipal: credit ? Number(credit.principal ?? amount) : 0,
    creditBalance: credit
      ? Number((creditInstallments.length && credit.start_date ? scheduleBalance : Math.max(0, Number(credit.principal ?? amount) - paid)).toFixed(2))
      : 0,
    creditInstallments,
    creditPayments,
    creditStatus: credit?.status || null,
    creditStartDate: credit?.start_date || null,
    products: productLines.map((l) => l.product).filter(Boolean).join(", ") || "—",
    productLines,
    sellerBonuses,
    seller: sellerBonuses.map((row) => `${row.seller} ${row.bonus}%`).join(', ') || 'Təyin edilməyib',
    notes: o.notes || "",
    warehouseId: delivery?.warehouse_id || reservation?.warehouse_id || o.warehouse_id || "",
    deliveredAt:
      delivery?.delivered_at ||
      delivery?.accepted_at ||
      (String(o.status || "").toLowerCase() === "delivered" ? o.updated_at : null),
    deliveredBy: delivery?.warehouse_employee_name || acceptanceMeta.warehouseEmployeeName || "",
    deliveryAcceptance: {
      recipientName: delivery?.acceptance_name || delivery?.recipient_name || "",
      documentNo: delivery?.acceptance_document_no || delivery?.recipient_document || "",
      warehouseEmployeeName: delivery?.warehouse_employee_name || acceptanceMeta.warehouseEmployeeName || "",
      signatureConfirmed: Boolean(delivery?.acceptance_signature),
      note: acceptanceNote,
      acceptedAt: delivery?.accepted_at || delivery?.delivered_at || null,
    },
    _source: "db",
  };
}

export const OPENING_CREDIT_SOURCE = "Başlanğıc qalıq";

// A credit imported as an opening balance has no sale order. It goes through the same mapping as a credit
// sale (so schedule, balance and status are read the same way) with the contract standing in for the order;
// the opening flag removes the sale-order link and the product/seller fields.
export function openingCreditToLegacyOrder(contract) {
  if (!contract) return null;
  const installments = contract.installments || [];
  const paidPrincipal = installments.reduce((sum, row) => sum + Math.max(0, Number(row.principal_paid || 0)), 0);
  const initial = Math.max(0, Number(contract.initial_payment || 0));
  const legacy = dbOrderToLegacy({
    id: contract.id,
    order_no: contract.contract_no,
    customer: contract.customer,
    customer_id: contract.customer_id,
    total: Number(contract.principal || 0),
    paid_amount: Number((initial + paidPrincipal).toFixed(2)),
    payment_status: "partial",
    currency: "AZN",
    order_date: contract.start_date || String(contract.created_at || "").slice(0, 10) || null,
    status: "delivered",
    notes: OPENING_CREDIT_SOURCE,
    credit: contract,
    items: [],
  });
  return {
    ...legacy,
    fin: contract.customer?.fin || "",
    products: OPENING_CREDIT_SOURCE,
    seller: "—",
    deliveredAt: null,
    openingBalance: true,
  };
}

// Reverse: legacy new-order payload -> DB insert payload
export function legacyOrderToDb(o, { tenantId, customersByName = new Map() } = {}) {
  const customerId = o.customerId || customersByName.get((o.customer || "").toLowerCase())?.id || null;
  const items = (o.productLines || []).map((l, idx) => ({
    line_no: idx + 1,
    description: l.product || "",
    qty: Number(l.qty) || 0,
    unit_price: Number(l.unitPrice) || 0,
    discount_pct: 0,
    vat_rate: 18,
  }));
  return {
    tenant_id: tenantId,
    order_no: o.orderNo || `SO-${Date.now()}`,
    customer_id: customerId,
    order_date: o.date || toLocalIsoDate(),
    currency: o.currency || "AZN",
    notes: o.notes || null,
    items,
  };
}

