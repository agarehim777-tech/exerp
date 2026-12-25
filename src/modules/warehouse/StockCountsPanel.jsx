import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { usePermissions } from "../../shared/hooks/usePermissions.js";
import ProductSearchSelect from "../../components/ProductSearchSelect.jsx";
import { EmptyState, Input, Select, Table } from "../../shared/ui/primitives.tsx";
import { appConfirm } from "../../shared/ui/dialogService.js";
import { azn } from "../../shared/ui/tokens.js";
import { formatNumber } from "../../services/format.js";
import { formatDate } from "../../services/date.js";
import { selectableWarehouses } from "../../shared/lib/warehouseDomain.ts";
import { describeStockCommandError } from "../../shared/lib/stockErrors.js";

const STATUS_LABEL = { draft: "Açıq", posted: "Təsdiqlənib", cancelled: "Ləğv edilib" };
const COUNT_ERRORS = {
  stock_count_open: "Bu anbarda artıq açıq sayım var. Əvvəlcə onu təsdiqləyin və ya ləğv edin.",
  stock_count_empty: "Heç bir məhsulun faktiki sayı daxil edilməyib.",
  stock_count_closed: "Bu sayım artıq bağlanıb.",
  stock_count_not_found: "Sayım tapılmadı.",
  insufficient_stock: "Əskiklik sərbəst qalıqdan çoxdur: malın bir hissəsi rezervdə və ya problemli stokdadır. Əvvəlcə onu azaldın.",
};
const number = (value) => formatNumber(Number(value || 0));
const describe = (error) => {
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(" ");
  const key = Object.keys(COUNT_ERRORS).find((code) => text.includes(code));
  return key ? COUNT_ERRORS[key] : describeStockCommandError(error);
};

// Stocktake: open a count for one warehouse, enter what is on the shelves, post the differences.
/** @param {{ tenantId: string, warehouses?: any[], products?: any[], onPosted?: () => void }} props */
export default function StockCountsPanel({ tenantId, warehouses = [], products = [], onPosted }) {
  const { canEdit } = usePermissions();
  const editable = canEdit("warehouse");
  const [counts, setCounts] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [lines, setLines] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [form, setForm] = useState({ warehouseId: "", note: "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const linesRequest = useRef(0);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const warehouseById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const selected = counts.find((c) => c.id === selectedId);

  const loadCounts = useCallback(async () => {
    if (!tenantId) return;
    const { data, error } = await supabase.from("stock_counts")
      .select("id,count_no,status,note,warehouse_id,created_at,posted_at")
      .eq("tenant_id", tenantId).order("created_at", { ascending: false });
    if (error) { setMessage(describe(error)); return; }
    setCounts(data || []);
  }, [tenantId]);

  const loadLines = useCallback(async (countId) => {
    const request = ++linesRequest.current;
    if (!countId) { setLines([]); return; }
    const { data, error } = await supabase.from("stock_count_lines")
      .select("id,product_id,system_qty,counted_qty,book_qty,difference,unit_cost")
      .eq("count_id", countId);
    if (request !== linesRequest.current) return;
    if (error) { setMessage(describe(error)); return; }
    setLines(data || []);
    setDrafts({});
  }, []);

  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => { loadLines(selectedId); }, [selectedId, loadLines]);

  const run = async (action, success) => {
    setBusy(true); setMessage("");
    try {
      const result = await action();
      if (success) setMessage(success(result));
      return result;
    } catch (error) {
      setMessage(describe(error));
      return undefined;
    } finally { setBusy(false); }
  };

  const start = async (event) => {
    event.preventDefault();
    if (!form.warehouseId) { setMessage("Anbar seçin."); return; }
    const id = await run(async () => {
      const { data, error } = await supabase.rpc("start_stock_count", { _tenant_id: tenantId, _warehouse_id: form.warehouseId, _note: form.note || null });
      if (error) throw error;
      return data;
    }, () => "Sayım açıldı. Faktiki sayları daxil edin.");
    if (id) { setForm({ warehouseId: "", note: "" }); await loadCounts(); setSelectedId(id); }
  };

  const saveLine = async (productId, raw) => {
    const value = raw === "" || raw === undefined ? null : Number(raw);
    if (value !== null && (!Number.isFinite(value) || value < 0)) { setMessage("Faktiki say mənfi ola bilməz."); return; }
    const done = await run(async () => {
      const { error } = await supabase.rpc("save_stock_count_line", { _tenant_id: tenantId, _count_id: selectedId, _product_id: productId, _counted_qty: value });
      if (error) throw error;
      return true;
    });
    if (done) await loadLines(selectedId);
  };

  const post = async () => {
    const counted = lines.filter((l) => l.counted_qty !== null).length;
    if (!(await appConfirm(
      `${selected.count_no} təsdiqlənsin? ${counted} məhsulun fərqi anbar qalığına və mühasibatlığa yazılacaq. Sayılmayan məhsullar dəyişməyəcək. Bu əməliyyat geri qaytarılmır.`,
      { danger: true },
    ))) return;
    const result = await run(async () => {
      const { data, error } = await supabase.rpc("post_stock_count", { _tenant_id: tenantId, _count_id: selectedId });
      if (error) throw error;
      return data;
    }, (r) => `${selected.count_no} təsdiqləndi: ${r.changed} məhsulun qalığı dəyişdi. Artıqlıq ${azn(r.surplus_value)}, əskiklik ${azn(r.shortage_value)}.`);
    if (result) { await loadCounts(); await loadLines(selectedId); onPosted?.(); }
  };

  const cancel = async () => {
    if (!(await appConfirm(`${selected.count_no} ləğv edilsin? Daxil edilmiş saylar silinməyəcək, amma anbara yazılmayacaq.`))) return;
    const done = await run(async () => {
      const { error } = await supabase.rpc("cancel_stock_count", { _tenant_id: tenantId, _count_id: selectedId });
      if (error) throw error;
      return true;
    }, () => `${selected.count_no} ləğv edildi.`);
    if (done) await loadCounts();
  };

  const isDraft = selected?.status === "draft";
  const sortedLines = [...lines].sort((a, b) => String(productById.get(a.product_id)?.name || "")
    .localeCompare(String(productById.get(b.product_id)?.name || ""), "az"));
  const listed = new Set(lines.map((l) => l.product_id));
  const addable = products.filter((p) => !listed.has(p.id)).map((p) => ({ id: p.id, name: p.name, sku: p.sku }));

  return (
    <div className="stock-page-card">
      <h2 className="stock-page-section-title">Anbar sayımı</h2>
      <p className="stock-page-section-subtitle">Anbarı seçin, rəflərdəki faktiki sayı daxil edin və təsdiqləyin. Fərqlər qalığa və mühasibatlığa yazılır: artıqlıq 4900-ə, əskiklik 6300-ə.</p>
      {message && <div className="ui-tok-msg-box" role="status">{message}</div>}

      {editable && (
        <form onSubmit={start} className="stock-page-form-grid">
          <label className="stock-page-field-label">Anbar<Select aria-label="Sayım anbarı" value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} className="ui-tok-input"><option value="">Seçin…</option>{selectableWarehouses(warehouses, form.warehouseId).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}</Select></label>
          <label className="stock-page-field-label">Qeyd<Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Məsələn, il sonu sayımı" className="ui-tok-input" /></label>
          <div className="u-grid-column-1_1 u-display-flex u-justify-content-flex_end"><button type="submit" disabled={busy} className="ui-tok-primary-btn">Yeni sayım</button></div>
        </form>
      )}

      <Table aria-label="Sayımlar">
        <thead><tr><th>Nömrə</th><th>Anbar</th><th>Tarix</th><th>Status</th><th>Qeyd</th></tr></thead>
        <tbody>
          {counts.length === 0 && <tr><td colSpan={5}><EmptyState compact title="Hələ sayım yoxdur" description="Anbar seçib yeni sayım başladın: sistem qalıqları siyahıya özü gətirir." /></td></tr>}
          {counts.map((c) => (
            <tr key={c.id} className={c.id === selectedId ? "is-selected" : undefined}>
              <td><button type="button" className="stock-page-secondary-action-btn" onClick={() => setSelectedId(c.id)}>{c.count_no}</button></td>
              <td>{warehouseById.get(c.warehouse_id)?.name || "—"}</td>
              <td>{formatDate(c.posted_at || c.created_at)}</td>
              <td>{STATUS_LABEL[c.status] || c.status}</td>
              <td>{c.note || ""}</td>
            </tr>
          ))}
        </tbody>
      </Table>

      {selected && (
        <section aria-label={`Sayım ${selected.count_no}`} className="u-margin-top-12px">
          <h3 className="stock-page-section-title">{selected.count_no} · {warehouseById.get(selected.warehouse_id)?.name || ""} · {STATUS_LABEL[selected.status]}</h3>
          {isDraft && editable && (
            <div className="stock-page-form-grid">
              <label className="stock-page-field-label">Siyahıda olmayan məhsul<ProductSearchSelect products={addable} value="" onChange={(productId) => saveLine(productId, "")} /></label>
            </div>
          )}
          <Table aria-label="Sayım sətirləri">
            <thead>
              <tr>
                <th>Məhsul</th>
                <th>{isDraft ? "Uçot üzrə (açılışda)" : "Uçot üzrə"}</th>
                <th>Faktiki</th>
                <th>Fərq</th>
                {!isDraft && <th>Dəyər</th>}
              </tr>
            </thead>
            <tbody>
              {sortedLines.length === 0 && <tr><td colSpan={5}>Bu anbarda qalıq yoxdur. Məhsulu yuxarıdan əlavə edin.</td></tr>}
              {sortedLines.map((line) => {
                const product = productById.get(line.product_id);
                const name = product?.name || "Məhsul";
                const draftValue = drafts[line.product_id];
                const shown = draftValue ?? (line.counted_qty === null ? "" : String(Number(line.counted_qty)));
                const base = isDraft ? Number(line.system_qty) : Number(line.book_qty);
                const diff = isDraft ? (shown === "" ? null : Number(shown) - base) : (line.difference === null ? null : Number(line.difference));
                return (
                  <tr key={line.id}>
                    <td>{name}{product?.sku ? <small className="u-color-text_muted"> · {product.sku}</small> : null}</td>
                    <td>{number(base)}</td>
                    <td>{isDraft && editable
                      ? <Input aria-label={`${name} faktiki say`} type="number" min="0" step="0.001" value={shown}
                          onChange={(e) => setDrafts({ ...drafts, [line.product_id]: e.target.value })}
                          onBlur={(e) => { if (draftValue !== undefined) saveLine(line.product_id, e.target.value); }}
                          className="ui-tok-input" />
                      : (line.counted_qty === null ? "Sayılmayıb" : number(line.counted_qty))}</td>
                    <td>{diff === null ? "—" : `${diff > 0 ? "+" : ""}${number(diff)}`}</td>
                    {!isDraft && <td>{diff ? azn(Math.round(Math.abs(diff) * Number(line.unit_cost || 0) * 100) / 100 * Math.sign(diff)) : "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {isDraft && editable && (
            <div className="u-display-flex u-justify-content-flex_end u-gap-8px u-margin-top-12px">
              <button type="button" className="stock-page-secondary-action-btn" disabled={busy} onClick={cancel}>Ləğv et</button>
              <button type="button" className="ui-tok-primary-btn" disabled={busy || !lines.some((l) => l.counted_qty !== null)} onClick={post}>Təsdiqlə</button>
            </div>
          )}
          {isDraft && <p className="stock-page-section-subtitle">Fərq təsdiq anında anbar qalığı ilə hesablanır. Sayım zamanı satış və ya mədaxil olubsa, nəticə ekrandakından fərqli ola bilər.</p>}
        </section>
      )}
    </div>
  );
}
