import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { supabase } from "../../integrations/supabase/client";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Button, Input, Select, Table } from "../../shared/ui/primitives.tsx";
import { formatNumber } from "../../services/format.js";
import { selectableWarehouses } from "../../shared/lib/warehouseDomain.ts";
import { appConfirm } from "../../shared/ui/dialogService.js";
import { describeStockCommandError } from "../../shared/lib/stockErrors.js";

const number = (value) => formatNumber(Number(value || 0));
const dispositionLabel = { restock: "Yenidən satış stoku", quarantine: "Problemli stok", vendor_return: "Təchizatçıya qaytarma", write_off: "Silinmə" };
const repairStatusLabel = { not_required: "Tələb olunmur", pending: "Təmir gözləyir", in_progress: "Təmirdə", repaired: "Təmir edildi", not_repairable: "Təmir mümkün deyil" };

export default function ProductReturnsPanel({ product, warehouses = [] }) {
  const { activeTenantId } = useAuth();
  const [rows, setRows] = useState([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyRow, setBusyRow] = useState("");
  const [form, setForm] = useState({ warehouse_id: "", quantity: 1, disposition: "quarantine", reason: "" });

  const productId = product?.id;
  // Only the answer for the product and tenant still on screen may fill the table.
  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const request = ++requestRef.current;
    if (!activeTenantId || !productId) return;
    const { data, error } = await supabase.from("inventory_return_lines")
      .select("*, return:inventory_returns!inner(id,return_no,return_type,status,reason,created_at,warehouse:warehouses(name),order:orders(order_no))")
      .eq("product_id", productId).eq("return.tenant_id", activeTenantId).order("created_at", { ascending: false });
    if (request !== requestRef.current) return;
    if (error) { setMessage(error.code === "42P01" ? "Qaytarma cədvəli hələ bazada yoxdur." : describeStockCommandError(error)); return; }
    setRows(data || []);
  }, [activeTenantId, productId]);

  useEffect(() => { setRows([]); load(); }, [load]);

  const submit = async (event) => {
    event.preventDefault(); setMessage("");
    if (!form.warehouse_id) { setMessage("Anbar seçin."); return; }
    if (!form.reason.trim()) { setMessage("Əməliyyatın səbəbini yazın."); return; }
    // A write-off lowers the physical stock and cannot be undone from here, so it is confirmed first.
    if (form.disposition === "write_off" && !(await appConfirm(
      `${product.name || "Məhsul"}: ${number(form.quantity)} ədəd fiziki qalıqdan silinsin? Bu əməliyyat geri qaytarılmır.`,
      { danger: true },
    ))) return;
    setBusy(true);
    try {
      const { error: actionError } = await supabase.rpc("record_problem_stock_action", {
        _product: product.id,
        _warehouse: form.warehouse_id,
        _quantity: Number(form.quantity),
        _action: form.disposition === "quarantine" ? "problem" : "write_off",
        _reason: form.reason.trim(),
      });
      if (actionError) throw actionError;
      setMessage(form.disposition === "quarantine"
        ? "Məhsul problemli stoka keçirildi. Fiziki qalıq dəyişmədi."
        : "Məhsul silindi və fiziki qalıq azaldıldı.");
      setForm((current) => ({ ...current, quantity: 1, reason: "" }));
      await load();
    } catch (error) { setMessage(describeStockCommandError(error)); }
    finally { setBusy(false); }
  };

  const changeRepairStatus = async (row, action) => {
    setBusyRow(row.id); setMessage("");
    try {
      const rpc = action === "start" ? "start_inventory_repair" : "complete_inventory_repair";
      const args = action === "start" ? { _line: row.id } : { _line: row.id, _note: null };
      const { error } = await supabase.rpc(rpc, args);
      if (error) throw error;
      setMessage(action === "start"
        ? "Məhsul təmirə götürüldü. Problemli say fiziki qalıqda saxlanılır."
        : "Təmir tamamlandı. Məhsul fiziki qalıq dəyişmədən satışa uyğun stoka keçirildi.");
      await load();
    } catch (error) { setMessage(describeStockCommandError(error)); }
    finally { setBusyRow(""); }
  };

  return <section className="product-return-workspace">
    <h3><RotateCcw size={16} /> Problemli məhsul və silinmə</h3>
    <p className="u-margin-4px_0_14px u-color-text_muted u-font-size-13px">Anbarda olan məhsulu problemli stoka keçirin və ya fiziki qalıqdan silin.</p>
    <form onSubmit={submit} className="product-return-form">
      <label>Anbar<Select required value={form.warehouse_id} onChange={(e) => setForm({ ...form, warehouse_id: e.target.value })}><option value="">Seçin</option>{selectableWarehouses(warehouses, form.warehouse_id).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</Select></label>
      <label>Miqdar<Input required type="number" min="0.001" step="0.001" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></label>
      <label>Əməliyyat<Select value={form.disposition} onChange={(e) => setForm({ ...form, disposition: e.target.value })}><option value="quarantine">Problemli stok kimi qeyd et</option><option value="write_off">Məhsulu sil</option></Select></label>
      <label className="wide">Səbəb *<Input required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Zədə, nasazlıq və ya silinmə səbəbi" /></label>
      {/* The Button primitive defaults to type="button"; without "submit" this form never sent. */}
      <Button variant="primary" type="submit" disabled={busy}>{busy ? "İşlənir…" : form.disposition === "quarantine" ? "Problemli stoka keçir" : "Məhsulu sil"}</Button>
    </form>
    {message && <p className="product-return-message">{message}</p>}
    <div className="warehouse-balance-table-wrap"><Table className="warehouse-balance-table"><thead><tr><th>Nömrə</th><th>Miqdar</th><th>Əməliyyat</th><th>Səbəb</th><th>Anbar</th><th>Təmir statusu</th><th>İdarəetmə</th></tr></thead><tbody>
      {rows.map((row) => <tr key={row.id}><td>{row.return?.return_no}</td><td>{number(row.quantity)}</td><td>{dispositionLabel[row.disposition]}</td><td>{row.return?.reason || "—"}</td><td>{row.return?.warehouse?.name || "—"}</td><td>{repairStatusLabel[row.repair_status] || (row.disposition === "quarantine" ? "Təmir gözləyir" : "Tələb olunmur")}</td><td>
        {row.disposition === "quarantine" && row.return?.status === "completed" && !["repaired", "not_repairable"].includes(row.repair_status) ? (
          <span className="u-display-inline_flex u-gap-8px">
            {(row.repair_status === "pending" || !row.repair_status) && <Button variant="secondary" type="button"  disabled={busyRow === row.id} onClick={() => changeRepairStatus(row, "start")}>Təmirə başla</Button>}
            <Button variant="primary" type="button"  disabled={busyRow === row.id} onClick={() => changeRepairStatus(row, "complete")}>Təmiri tamamla</Button>
          </span>
        ) : "—"}
      </td></tr>)}
      {!rows.length && <tr><td colSpan="7">Bu məhsul üzrə problemli stok və silinmə əməliyyatı yoxdur.</td></tr>}
    </tbody></Table></div>
  </section>;
}
