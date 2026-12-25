import { cashAmount, formatNumber } from "../../services/format.js";
import { Fragment, useEffect, useMemo, useState } from "react";
import { PackagePlus, Search } from "lucide-react";
import { vendorInvoiceLineGross } from "./procurementMath.js";
import { toLocalIsoDate } from "../../services/date.js";
import { foldSearchText } from "../../shared/lib/searchText.ts";
import { Badge } from "../../shared/ui/primitives.tsx";
import { columnEmphasis } from "../../shared/ui/columnEmphasis.ts";

// AZN shows as ₼, other currencies by their Azerbaijani symbol or ISO code (US$, €, TRY).
export const money = (value, currency = "AZN") => cashAmount(Number(value) || 0, currency || "AZN");

export const qty = (value) => formatNumber(Number(value || 0), { maximumFractionDigits: 3 });

export const today = () => toLocalIsoDate();

const normalize = (value) => foldSearchText(value).trim();

export const toNumber = (value) => {
  const next = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(next) ? next : 0;
};

export const PO_STATUS = {
  draft: { label: "Qaralama", tone: "neutral" },
  approved: { label: "Təsdiqli", tone: "info" },
  partial: { label: "Qismən mədaxil", tone: "warning" },
  received: { label: "Mədaxil tamam", tone: "success" },
  closed: { label: "Bağlandı", tone: "neutral" },
  cancelled: { label: "Ləğv edildi", tone: "danger" },
};

export const INVOICE_STATUS = {
  draft: { label: "Qaralama", tone: "neutral" },
  matched: { label: "Uyğundur", tone: "success" },
  exception: { label: "Fərq var", tone: "warning" },
  approved: { label: "Təsdiqli", tone: "info" },
  paid: { label: "Ödənilib", tone: "success" },
  cancelled: { label: "Ləğv edildi", tone: "danger" },
};

export const emptyVendor = { name: "", tax_id: "", email: "", phone: "", address: "", is_active: true };

export const emptyPo = { vendor_id: "", po_number: "", factory_name: "", order_date: today(), expected_date: "", currency: "AZN", exchange_rate: "1", payment_terms: "", notes: "" };

export const emptyReceipt = { po_id: "", grn_number: "", receipt_date: today(), notes: "" };

export const emptyInvoice = { po_id: "", invoice_number: "", invoice_date: today(), due_date: "", currency: "AZN", match_notes: "" };

export const emptyPoLine = { product_id: "", product_sku: "", description: "", qty_ordered: "1", unit: "ədəd", unit_price: "0" };

export const emptyRfq = { title: "", description: "", quantity: "1", due_at: "", vendor_ids: [] };

export const emptyPoPayment = { po_id: "", amount: "", payment_date: today(), payment_method: "bank", reference_no: "", notes: "" };

export const ENABLE_LEGACY_PAYMENTS = import.meta.env.VITE_ENABLE_LEGACY_WRITES === "true";

export function nextNumber(prefix) {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `${prefix}-${stamp}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
}

// Server commands answer with codes (invoice_not_payable, insufficient_funds, ...); the page showed them raw.
const PROCUREMENT_ERROR_TEXT = {
  invoice_vat_posting_required: "ƏDV üzrə mühasibat qeydi tamamlanmadan bu fakturanı ödəmək olmaz.",
  permission_denied: "Bu satınalma əməliyyatı üçün icazəniz yoxdur.",
  po_header_invalid: "Təchizatçı və alış sifarişi nömrəsi tələb olunur.",
  po_lines_required: "Alış sifarişi üçün ən azı bir məhsul sətri tələb olunur.",
  po_not_found: "Alış sifarişi tapılmadı.",
  grn_header_invalid: "Alış sifarişi və mədaxil qaiməsi nömrəsi tələb olunur.",
  grn_lines_required: "Ən azı bir mədaxil sətri tələb olunur.",
  grn_not_found: "Mədaxil qaiməsi tapılmadı.",
  invoice_header_invalid: "Alış sifarişi və faktura nömrəsi tələb olunur.",
  invoice_lines_required: "Faktura üçün ən azı bir sətir tələb olunur.",
  invoice_not_found: "Faktura tapılmadı.",
  invoice_not_payable: "Yalnız uyğun və ya təsdiqli faktura ödənilə bilər.",
  invoice_match_required: "Faktura alış sifarişi və mədaxillə uyğun gəlmir. Əvvəlcə uyğunlaşdırın.",
  invoice_quantity_exceeds_receipts: "Fakturalanan miqdar mədaxil olunan miqdardan çoxdur.",
  posted_inventory_receipt_required: "Fakturalanan mal hələ anbara qəbul edilib uçota yazılmayıb.",
  invoice_fx_posting_required: "Fakturanın valyutası alış sifarişinin valyutası ilə eyni deyil.",
  foreign_invoice_tax_not_supported: "Xarici valyutalı fakturada ƏDV ola bilməz. İdxal ƏDV-si gömrükdə ödənilir və yükləmə xərci kimi yazılır.",
  purchase_order_currency_locked: "Bu sifariş üzrə göndəriş və ya faktura var, valyutanı və məzənnəni dəyişmək olmaz.",
  exchange_rate_missing: "Bu valyuta üçün məzənnə yoxdur. Valyutalar səhifəsində məzənnəni daxil edin.",
  invalid_purchase_scope: "Faktura qaralama və ya ləğv edilmiş alış sifarişinə bağlıdır.",
  invalid_invoice_total: "Faktura məbləği düzgün deyil.",
  account_not_found: "Kassa və ya bank hesabı tapılmadı, ya da aktiv deyil.",
  currency_mismatch: "Hesabın valyutası faktura valyutası ilə eyni deyil.",
  insufficient_funds: "Seçilən hesabda kifayət qədər vəsait yoxdur.",
  paid_invoice_is_immutable: "Ödənilmiş faktura dəyişdirilə bilməz.",
  cancelled_invoice_is_terminal: "Ləğv edilmiş faktura dəyişdirilə və yenidən açıla bilməz.",
  invoice_payment_requires_server_command: "Faktura yalnız ödəniş əməliyyatı ilə ödənilmiş sayıla bilər.",
  idempotency_key_payload_mismatch: "Bu ödəniş artıq başqa məlumatla göndərilib. Səhifəni yeniləyin.",
  invalid_payment_request: "Ödəniş tarixi tələb olunur.",
  accounting_period_locked: "Bu tarix bağlanmış mühasibat dövrünə düşür.",
};

export function getError(error, fallback = "Əməliyyat tamamlanmadı") {
  const message = error?.message || "";
  const code = Object.keys(PROCUREMENT_ERROR_TEXT).find((key) => message.includes(key));
  if (code) return PROCUREMENT_ERROR_TEXT[code];
  if (error?.code === "23503") return "Bu qeyd başqa sənədlərdə istifadə olunur, ona görə silinə bilməz.";
  if (error?.code === "23505") return "Bu nömrə ilə sənəd artıq var.";
  return message || fallback;
}

export function lineAmount(line) {
  const base = toNumber(line.qty_ordered) * toNumber(line.unit_price);
  return base + (base * toNumber(line.tax_rate)) / 100;
}

export function matchesQuery(values, query) {
  const needle = normalize(query);
  if (!needle) return true;
  return values.some((value) => normalize(value).includes(needle));
}

export function groupBy(rows, key) {
  return rows.reduce((map, row) => {
    const id = row[key];
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(row);
    return map;
  }, new Map());
}

export function StatusPill({ status, type = "po" }) {
  const meta = type === "invoice" ? INVOICE_STATUS[status] : PO_STATUS[status];
  const label = meta?.label || status || "Naməlum";
  return <Badge tone={meta?.tone || "neutral"}>{label}</Badge>;
}

/**
 * @param {{ icon: any, label: string, onClick?: any, tone?: string, disabled?: boolean, submit?: boolean }} props
 */
export function IconButton({ icon: Icon, label, onClick, tone = "ghost", disabled = false, submit = false }) {
  return (
    <button
      type={submit ? "submit" : "button"}
      onClick={onClick}
      disabled={disabled}
      className={`procurement-page-styles-icon-button procurement-page-styles-button-${tone}`}
 >
      <Icon size={16} />
      <span>{label}</span>
    </button>
  );
}

export function ProductAutocomplete({ products, value, onSelect }) {
  const selected = products.find((product) => product.id === value);
  const [query, setQuery] = useState(selected?.name || "");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setQuery(selected?.name || "");
  }, [selected?.id, selected?.name]);

  const matches = useMemo(() => {
    const term = normalize(query);
    if (!term) return products.slice(0, 8);
    return products
      .filter((product) => normalize(`${product.name} ${product.sku}`).includes(term))
      .sort((a, b) => {
        const aStarts = normalize(a.name).startsWith(term) || normalize(a.sku).startsWith(term);
        const bStarts = normalize(b.name).startsWith(term) || normalize(b.sku).startsWith(term);
        return Number(bStarts) - Number(aStarts) || a.name.localeCompare(b.name, "az");
      })
      .slice(0, 8);
  }, [products, query]);

  const choose = (product) => {
    setQuery(product.name);
    setOpen(false);
    setActiveIndex(0);
    onSelect(product);
  };

  return (
    <div className="product-autocomplete">
      <Search size={16} aria-hidden="true" />
      <input aria-label="Məhsul"
        value={query}
        placeholder="Məhsul adı və ya məhsul kodu yazın"
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); setActiveIndex(0); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); setActiveIndex((index) => Math.min(index + 1, matches.length - 1)); }
          if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((index) => Math.max(index - 1, 0)); }
          if (event.key === "Enter" && open && matches[activeIndex]) { event.preventDefault(); choose(matches[activeIndex]); }
          if (event.key === "Escape") setOpen(false);
        }}
 />
      {open && (
        <div className="product-autocomplete__menu">
          {matches.length ? matches.map((product, index) => (
            <button key={product.id} type="button" className={index === activeIndex ? "active" : ""} onMouseDown={() => choose(product)}>
              <span>{product.name}</span>
              <small>{product.sku || "Kod yoxdur"}</small>
            </button>
          )) : <div className="product-autocomplete__empty">Uyğun məhsul tapılmadı</div>}
        </div>
      )}
    </div>
  );
}

export function LineDetailTable({ lines, acceptedByLine, invoicedByLine, currency }) {
  return (
    <DataTable
      columns={["Kod", "Məhsul", "Sifariş", "Mədaxil", "Faktura", "Qiymət", "Cəm"]}
      empty="Alış sifarişi sətri yoxdur."
      rows={lines.map((line) => [
        line.product_sku,
        line.description || "İzah yoxdur",
        qty(line.qty_ordered),
        qty(acceptedByLine.get(line.id) || 0),
        qty(invoicedByLine.get(line.id) || 0),
        money(line.unit_price, currency),
        money(lineAmount(line), currency),
      ])}
 />
  );
}

export function ReceiptLineTable({ lines, poLines }) {
  return (
    <DataTable
      columns={["Kod", "Qəbul edildi", "Rədd edildi", "Net mədaxil"]}
      empty="Mədaxil sətri yoxdur."
      rows={lines.map((line) => {
        const poLine = poLines.find((item) => item.id === line.po_line_id);
        return [
          poLine?.product_sku || "Kod yoxdur",
          qty(line.qty_received),
          qty(line.qty_rejected),
          qty(Math.max(0, toNumber(line.qty_received) - toNumber(line.qty_rejected))),
        ];
      })}
 />
  );
}

export function InvoiceDetailTable({ lines, poLines, matchRows, currency }) {
  return (
    <div className="procurement-page-styles-stack-small">
      <DataTable
        columns={["Kod", "Faktura miqdarı", "Faktura qiyməti", "ƏDV %", "ƏDV daxil cəm"]}
        empty="Faktura sətri yoxdur."
        rows={lines.map((line) => {
          const poLine = poLines.find((item) => item.id === line.po_line_id);
          return [
            poLine?.product_sku || "Kod yoxdur",
            qty(line.qty_invoiced),
            money(line.unit_price, currency),
            qty(line.tax_rate),
            money(vendorInvoiceLineGross(line), currency),
          ];
        })}
 />
      {matchRows && (
        <DataTable
          columns={["Kod", "Alış sifarişi", "Mədaxil", "Faktura", "Qiymət", "Nəticə"]}
          empty="Match nəticəsi yoxdur."
          rows={matchRows.map((row) => [
            row.product_sku,
            qty(row.qty_ordered),
            qty(row.qty_accepted),
            qty(row.qty_invoiced),
            row.price_ok ? "Uyğun" : "Fərq var",
            <Badge key="match" tone={row.status === "matched" ? "success" : "warning"}>
              {row.status === "matched" ? "Uyğundur" : row.status}
            </Badge>,
          ])}
 />
      )}
    </div>
  );
}

/**
 * @param {{ title: any, icon: any, action?: any, children?: any }} props
 */
export function Panel({ title, icon: Icon, action, children }) {
  return (
    <section className="procurement-page-styles-panel">
      <div className="procurement-page-styles-panel-header">
        <h2>{title}</h2>
        <div className="procurement-page-styles-panel-tools">
          {Icon && <Icon size={18} />}
          {action}
        </div>
      </div>
      {children}
    </section>
  );
}

export function Field({ label, value, onChange, type = "text", required = false, wide = false }) {
  return (
    <label className={`procurement-page-styles-field ${wide ? "procurement-page-styles-field-wide" : ""}`}>
      <span>{label}</span>
      <input className="procurement-page-styles-input" type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} />
    </label>
  );
}

export function TwoLine({ title, subtitle }) {
  return (
    <div className="procurement-page-styles-two-line">
      <strong>{title}</strong>
      {subtitle && <span>{subtitle}</span>}
    </div>
  );
}

export function Progress({ value, label }) {
  return (
    <div className="procurement-page-styles-progress-wrap">
      <div className="procurement-page-styles-progress-track">
        <span className="procurement-page-styles-progress-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      <small>{label}</small>
    </div>
  );
}

export function Empty({ title }) {
  return (
    <div className="procurement-page-styles-empty-inline">
      <PackagePlus size={20} />
      <span>{title}</span>
    </div>
  );
}

const AMOUNT_LABEL = /^(məbləğ|dəyər|ödənilib|qalıq ödəniş|qiymət|cəm|faktura qiyməti|ədv daxil cəm)$/;

/**
 * @param {{ columns: any[], rows: any[], empty: any, detail?: any, sourceRows?: any[] }} props
 */
export function DataTable({ columns, rows, empty, detail, sourceRows }) {
  const detailSource = sourceRows || rows;
  if (!rows.length) return <Empty title={empty} />;
  const labelled = columns.map((label) => ({ label, align: AMOUNT_LABEL.test(String(label).toLocaleLowerCase("az")) ? "right" : "left" }));
  const emphasis = columnEmphasis(labelled);
  const cellClass = (index) => `${labelled[index]?.align === "right" ? " is-numeric" : ""}`;
  return (
    <div className="procurement-page-styles-table-wrap">
      <table className="procurement-page-styles-table adaptive-table">
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={column} className={`procurement-page-styles-th${cellClass(index)}`}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => {
            const detailContent = detail?.(detailSource[rowIndex]);
            return (
              <Fragment key={detailSource[rowIndex]?.id || `row-${rowIndex}`}>
                <tr>
                  {row.map((cell, cellIndex) => (
                    <td key={`${rowIndex}-${cellIndex}`} data-label={columns[cellIndex]} className={`procurement-page-styles-td${cellClass(cellIndex)}${emphasis[cellIndex] ? ` is-${emphasis[cellIndex]}` : ""}`}>{cell}</td>
                  ))}
                </tr>
                {detailContent && (
                  <tr>
                    <td colSpan={columns.length} className="procurement-page-styles-detail-cell">{detailContent}</td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
