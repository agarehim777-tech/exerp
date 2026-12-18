import { formatDateFieldValue, formatDateTime } from "../../services/date.js";
import { formatNumber } from "../../services/format.js";

// Readable names for the columns that show up in audit rows. Unknown columns fall back to the raw name.
const FIELD_LABEL = {
  id: "ID",
  tenant_id: "Şirkət",
  reference: "İstinad",
  description: "Təsvir",
  note: "Qeyd",
  notes: "Qeyd",
  name: "Ad",
  status: "Status",
  posted: "Yazılıb",
  posted_at: "Yazılma vaxtı",
  entry_date: "Yazılış tarixi",
  source_id: "Mənbə",
  source_type: "Mənbə növü",
  created_at: "Yaradılıb",
  created_by: "Yaradan",
  updated_at: "Yenilənib",
  updated_by: "Yeniləyən",
  amount: "Məbləğ",
  total: "Cəmi",
  total_amount: "Cəmi",
  paid_amount: "Ödənilib",
  balance: "Qalıq",
  quantity: "Miqdar",
  price: "Qiymət",
  unit_price: "Vahid qiyməti",
  currency: "Valyuta",
  date: "Tarix",
  due_date: "Son tarix",
  issue_date: "Tarix",
  invoice_date: "Faktura tarixi",
  payment_date: "Ödəniş tarixi",
  customer_id: "Müştəri",
  vendor_id: "Təchizatçı",
  product_id: "Məhsul",
  warehouse_id: "Anbar",
  order_id: "Sifariş",
  invoice_id: "Faktura",
  user_id: "İstifadəçi",
  role: "Rol",
  email: "E-poçt",
  phone: "Telefon",
  sku: "Kod",
  is_active: "Aktivdir",
  cancelled_at: "Ləğv vaxtı",
  cancel_reason: "Ləğv səbəbi",
  reason: "Səbəb",
  period_start: "Dövrün başlanğıcı",
  period_end: "Dövrün sonu",
  closed_at: "Bağlanma vaxtı",
  closed_by: "Bağlayan",
};

const VALUE_LABEL = {
  cash_transaction: "Kassa əməliyyatı",
  sales_invoice: "Satış fakturası",
  invoice_payment: "Ödəniş",
  vendor_invoice: "Təchizatçı fakturası",
  stock_movement: "Anbar hərəkəti",
  manual: "Əl ilə",
  draft: "Qaralama",
  posted: "Yazılıb",
  paid: "Ödənilib",
  unpaid: "Ödənilməyib",
  partial: "Qismən",
  cancelled: "Ləğv edilib",
  open: "Açıq",
  closed: "Bağlı",
};

/** Columns that only carry bookkeeping noise for a reader; shown under "unchanged" at most. */
export const TIMESTAMP_FIELDS = new Set(["updated_at", "created_at"]);

export function auditFieldLabel(field) {
  return FIELD_LABEL[field] || field;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** One audit value as plain text: Bəli/Xeyr, dd.mm.yyyy, short IDs, "—" for empty. */
export function formatAuditValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Bəli" : "Xeyr";
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "object") return JSON.stringify(value);
  const text = String(value);
  if (TIMESTAMP.test(text)) return formatDateTime(text, { seconds: false });
  const day = formatDateFieldValue(text);
  if (day) return day;
  if (UUID.test(text)) return `${text.slice(0, 8)}…`;
  return VALUE_LABEL[text] || text;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Rows for the audit detail table, changed fields first.
 * @returns {{ changed: Array<{field:string,label:string,before:string,after:string}>, unchanged: Array<{field:string,label:string,value:string}> }}
 */
export function buildAuditDiff(log) {
  const before = log?.old_data || {};
  const after = log?.new_data || {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = [];
  const unchanged = [];
  for (const field of fields) {
    const label = auditFieldLabel(field);
    if (log?.action === "UPDATE" && same(before[field], after[field])) {
      unchanged.push({ field, label, value: formatAuditValue(after[field]) });
    } else if (log?.action === "UPDATE" && TIMESTAMP_FIELDS.has(field)) {
      unchanged.push({ field, label, value: formatAuditValue(after[field]) });
    } else {
      changed.push({ field, label, before: formatAuditValue(before[field]), after: formatAuditValue(after[field]) });
    }
  }
  return { changed, unchanged };
}
