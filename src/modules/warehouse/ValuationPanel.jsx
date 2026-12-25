import { useEffect, useMemo, useState } from "react";
import { valuateByProduct, summarizeValuation } from "../../shared/utils/inventoryValuation";
import { azn, badgeClass } from "../../shared/ui/tokens.js";
import { Select, Skeleton, Table } from "../../shared/ui/primitives.tsx";
import { formatNumber } from "../../services/format.js";

/**
 * Anbar dəyərləməsi paneli — FIFO / çəkili orta maya və COGS.
 * Hesablama saf funksiyalar üzərində aparılır (src/shared/utils/inventoryValuation.ts).
 * Hərəkətlər siyahısı səhifələndiyi üçün burada tam tarixçə ayrıca yüklənir.
 */
const METHOD_LABEL = { fifo: "FIFO maya qatları", average: "çəkili orta maya" };

// Book value per product the way the server keeps it for the tenant's method: FIFO issues from the open
// cost layers; weighted average issues at each balance's avg_cost and leaves the layers untouched.
function bookValueByProduct(book, balances) {
  const map = new Map();
  const add = (productId, value) => map.set(String(productId || ""), (map.get(String(productId || "")) || 0) + value);
  if (book.method === "fifo") {
    (book.layers || []).forEach((layer) => add(layer.product_id, Number(layer.remaining_qty || 0) * Number(layer.unit_cost || 0)));
  } else {
    (balances || []).forEach((balance) => add(balance.product_id, Number(balance.on_hand ?? balance.qty ?? 0) * Number(balance.avg_cost || 0)));
  }
  return map;
}

export default function ValuationPanel({ loadMovements, loadBookValuation = undefined, products = [], balances = [] }) {
  const [method, setMethod] = useState("fifo");
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setMovements([]);
    Promise.resolve().then(() => loadMovements ? loadMovements() : []).then((rows) => {
      if (cancelled) return;
      setMovements(rows || []);
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setLoadError('Anbar tarixçəsi yüklənmədi. Hesabatı yenidən açın.');
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [loadMovements]);

  // null: not offered or still loading; "error": it did not load; else { method: "fifo" | "average", layers }.
  const [book, setBook] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setBook(null);
    if (!loadBookValuation) return undefined;
    Promise.resolve().then(() => loadBookValuation()).then((result) => {
      if (cancelled) return;
      setBook(result);
      // Open on the method the books use; the other one stays available as a comparison.
      setMethod(result.method);
    }).catch(() => {
      if (!cancelled) setBook("error");
    });
    return () => { cancelled = true; };
  }, [loadBookValuation]);
  const bookReady = Boolean(book) && book !== "error";
  const bookByProduct = useMemo(() => (bookReady ? bookValueByProduct(book, balances) : null), [bookReady, book, balances]);
  const bookTotal = bookByProduct ? [...bookByProduct.values()].reduce((sum, value) => sum + value, 0) : null;

  const nameById = useMemo(() => {
    const map = new Map();
    products.forEach((p) => map.set(p.id, p));
    movements.forEach((m) => { if (m.product_id && !map.has(m.product_id)) map.set(m.product_id, m.product || {}); });
    return map;
  }, [products, movements]);

  const rows = useMemo(() => valuateByProduct(movements, method), [movements, method]);
  const totals = useMemo(() => summarizeValuation(rows), [rows]);
  const balanceQtyByProduct = useMemo(() => {
    const map = new Map();
    balances.forEach((balance) => {
      const productId = String(balance.product_id || "");
      map.set(productId, (map.get(productId) || 0) + Number(balance.qty ?? balance.on_hand ?? 0));
    });
    return map;
  }, [balances]);
  const ledgerQty = rows.reduce((sum, row) => sum + Number(row.qtyOnHand || 0), 0);
  const currentQty = [...balanceQtyByProduct.values()].reduce((sum, qty) => sum + qty, 0);
  const hasQuantityMismatch = Math.abs(ledgerQty - currentQty) > 0.0001;
  const hasBookMismatch = bookTotal !== null && method === book.method && Math.abs(totals.inventoryValue - bookTotal) > 0.01;

  if (loadError) return <div role="alert" className="ui-tok-card">{loadError}</div>;
  if (loading) return <div className="ui-tok-card"><Skeleton label="Tarixçə yüklənir…" rows={6} /></div>;

  return (
    <div className="ui-tok-card">
      <div className="u-display-flex u-align-items-center u-justify-content-space_between u-gap-12px u-flex-wrap-wrap">
        <h3 className="u-margin-top-0 u-margin-bottom-0">Dəyərləmə və maya dəyəri</h3>
        <Select value={method} onChange={(e) => setMethod(e.target.value)} className="ui-tok-input sx-69e6838">
          <option value="fifo">FIFO (ilk giriş — ilk çıxış)</option>
          <option value="average">Çəkili orta maya</option>
        </Select>
      </div>

      <div className="u-display-flex u-gap-12px u-flex-wrap-wrap u-margin-14px_0">
        <div className="ui-tok-stat-tile">
          <div className="ui-tok-stat-label">{method === "fifo" ? "FIFO qalıq dəyəri" : "Çəkili orta qalıq dəyəri"}</div>
          <div className="ui-tok-stat-value">{azn(totals.inventoryValue)}</div>
        </div>
        {loadBookValuation && (
          <div className="ui-tok-stat-tile" data-testid="valuation-book-value">
            <div className="ui-tok-stat-label">{bookReady ? `Uçot dəyəri (${METHOD_LABEL[book.method]})` : "Uçot dəyəri"}</div>
            <div className="ui-tok-stat-value">
              {book === "error" ? "Yüklənmədi" : bookTotal === null ? "…" : azn(bookTotal)}
            </div>
          </div>
        )}
        <div className="ui-tok-stat-tile">
          <div className="ui-tok-stat-label">COGS (satılan malın mayası)</div>
          <div className="ui-tok-stat-value">{azn(totals.cogs)}</div>
        </div>
        <div className="ui-tok-stat-tile">
          <div className="ui-tok-stat-label">Məhsul sayı</div>
          <div className="ui-tok-stat-value">{totals.productCount}</div>
        </div>
        <div className="ui-tok-stat-tile">
          <div className="ui-tok-stat-label">Çatışmazlıq (backorder)</div>
          <div className={`ui-tok-stat-value ${totals.shortageQty ? "sx-9d7a4ce" : "sx-7c2de19"}`}>
            {formatNumber(totals.shortageQty)}
          </div>
        </div>
      </div>

      {bookReady && method !== book.method && (
        <div className="ui-tok-msg-box">
          Bu metod yalnız müqayisə üçündür: uçot və satılan malın mayası {METHOD_LABEL[book.method]} ilə hesablanır.
        </div>
      )}

      {hasBookMismatch && (
        <div role="alert" className="u-color-danger u-background-danger_surface u-border-1px_solid_danger_border u-border-radius-8px u-padding-8px_12px u-margin-bottom-12px">
          Tarixçədən hesablanan dəyər ({azn(totals.inventoryValue)}) uçot dəyərindən ({azn(bookTotal)}) fərqlənir. Mühasibat üçün uçot dəyəri əsasdır.
        </div>
      )}

      {hasQuantityMismatch && !loading && (
        <div className="u-color-danger u-background-danger_surface u-border-1px_solid_danger_border u-border-radius-8px u-padding-8px_12px u-margin-bottom-12px">
          Hərəkət tarixçəsi ilə cari stok uyğun deyil: tarixçə {formatNumber(ledgerQty)}, cari qalıq {formatNumber(currentQty)}. Dəyər hesabatı yoxlanmalıdır.
        </div>
      )}

      <Table className="ui-tok-table">
        <thead>
          <tr>
            <th className="ui-tok-th">Məhsul</th><th className="ui-tok-th">Kod</th><th className="ui-tok-th">Qalıq</th>
            <th className="ui-tok-th">Vahid maya</th><th className="ui-tok-th">Qalıq dəyəri</th>{bookByProduct && <th className="ui-tok-th">Uçot dəyəri</th>}<th className="ui-tok-th">COGS</th><th className="ui-tok-th">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const product = nameById.get(row.productId) || {};
            const currentProductQty = balanceQtyByProduct.get(String(row.productId || "")) || 0;
            const quantityMismatch = Math.abs(Number(row.qtyOnHand) - currentProductQty) > 0.0001;
            return (
              <tr key={row.productId || "unknown"}>
                <td className="ui-tok-td">{product.name || "Naməlum məhsul"}</td>
                <td className="ui-tok-td">{product.sku || "—"}</td>
                <td className={`ui-tok-td sx-e634e6d ${row.qtyOnHand < 0 ? "sx-9d7a4ce" : ""}`}>
                  {formatNumber(row.qtyOnHand)}
                </td>
                <td className="ui-tok-td">{azn(row.unitCost)}</td>
                <td className="ui-tok-td">{azn(row.inventoryValue)}</td>
                {bookByProduct && <td className="ui-tok-td">{azn(bookByProduct.get(String(row.productId || "")) || 0)}</td>}
                <td className="ui-tok-td">{azn(row.cogs)}</td>
                <td className="ui-tok-td">
                  <span className={`${badgeClass(row.shortageQty || quantityMismatch ? "red" : "green")}`}>
                    {row.shortageQty
                      ? `Çatışmazlıq ${row.shortageQty}`
                      : quantityMismatch
                        ? `Cari qalıq: ${formatNumber(currentProductQty)}`
                        : "Normal"}
                  </span>
                </td>
              </tr>
            );
          })}
          {!rows.length && (
            <tr><td className="ui-tok-td" colSpan={bookByProduct ? 8 : 7}>Hərəkət yoxdur — dəyərləmə üçün mədaxil/məxaric qeyd edin.</td></tr>
          )}
        </tbody>
      </Table>
      <div className="u-font-size-12px u-opacity-0_7 u-margin-top-8px">
        Qeyd: hesablama bütün anbar hərəkətləri ({formatNumber(movements.length)}) üzərində aparılır və maya dəyəri boş olan mədaxillərdə əvvəlki maya tətbiq edilir.
      </div>
    </div>
  );
}
