import { useMemo, useState } from "react";
import { Boxes, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { Button, EmptyState, Input, Panel, PanelHeader, Select, SimpleTable as DataTable, StatusBadge, TwoLine } from "../../shared/ui/primitives.tsx";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { useInventoryUnits } from "../../shared/hooks/useInventoryUnits.js";
import { money } from "../../services/format.js";
import ProductSearchSelect from "../../components/ProductSearchSelect.jsx";
import { appConfirm } from "../../shared/ui/dialogService.js";
import { defaultWarehouseId, selectableWarehouses } from "../../shared/lib/warehouseDomain.ts";

const emptyUnit = {
  warehouse_id: "", product_id: "", serial_no: "", imei: "", batch_no: "", expiry_date: "",
  location_code: "", rack_code: "", bin_code: "", quantity: 1, unit_cost: 0, status: "available",
};

export function InventoryUnitsPanel({ warehouses = [], products = [], selectedWarehouseId = "all" }) {
  const { activeTenantId } = useAuth();
  const { units, loading, error, save, remove } = useInventoryUnits(activeTenantId);
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState("");
  const warehouseById = useMemo(() => new Map(warehouses.map((item) => [item.id, item])), [warehouses]);
  const productById = useMemo(() => new Map(products.map((item) => [item.id, item])), [products]);
  const visibleUnits = selectedWarehouseId === "all" ? units : units.filter((unit) => unit.warehouse_id === selectedWarehouseId);

  function openCreate() {
    setEditor({ ...emptyUnit, warehouse_id: selectedWarehouseId === "all" ? defaultWarehouseId(warehouses) : selectedWarehouseId, product_id: products[0]?.id || "" });
  }

  async function submit(event) {
    event.preventDefault();
    await save(editor);
    setEditor(null);
    setNotice("Stok vahidi və lokasiya məlumatı saxlanıldı.");
  }

  async function removeUnit(unit) {
    if (!(await appConfirm(`${unit.imei || unit.serial_no || unit.batch_no || "Stok vahidi"} silinsin?`, { danger: true }))) return;
    await remove(unit.id);
    setNotice("Stok vahidi silindi.");
  }

  return (
    <Panel className="inventory-unit-panel">
      <PanelHeader
        title="Seriya, partiya və lokasiya reyestri"
        subtitle={`${visibleUnits.length} stok vahidi · IMEI, partiya, rəf və yer izləmə`}
        icon={Boxes}
        action={<Button variant="primary"  onClick={openCreate} disabled={!warehouses.length || !products.length}><Plus size={16} /> Stok vahidi</Button>}
      />
      {(notice || error) && <div className={error ? "inline-alert danger" : "inline-alert success"}>{error?.message || notice}</div>}
      {loading ? <EmptyState title="Stok vahidləri yüklənir" /> : (
        <DataTable
          columns={["Məhsul", "Anbar", "IMEI / Serial", "Partiya", "Lokasiya", "Miqdar", "Maya", "Status", "Əməl"]}
          rows={visibleUnits.map((unit) => [
            <TwoLine title={productById.get(unit.product_id)?.name || "Məhsul"} subtitle={productById.get(unit.product_id)?.sku || unit.product_id} />,
            warehouseById.get(unit.warehouse_id)?.name || unit.warehouse_id,
            <TwoLine title={unit.imei || unit.serial_no || "—"} subtitle={unit.imei && unit.serial_no ? unit.serial_no : ""} />,
            <TwoLine title={unit.batch_no || "—"} subtitle={unit.expiry_date ? `Son istifadə: ${unit.expiry_date}` : ""} />,
            [unit.location_code, unit.rack_code, unit.bin_code].filter(Boolean).join(" / ") || "—",
            unit.quantity,
            money(unit.unit_cost),
            <StatusBadge status={unit.status} />,
            <div className="table-actions">
              <Button variant="ghost" className="icon-btn" title="Redaktə et" onClick={() => setEditor({ ...unit })}><Pencil size={16} /></Button>
              <Button variant="ghost" className="icon-btn danger" title="Sil" onClick={() => removeUnit(unit)}><Trash2 size={16} /></Button>
            </div>,
          ])}
        />
      )}

      {editor && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal-card inventory-unit-modal" onSubmit={submit}>
            <div className="modal-head"><div><h2>{editor.id ? "Stok vahidini redaktə et" : "Yeni stok vahidi"}</h2><p>Seriya və ya partiya izləmə məlumatlarını daxil edin.</p></div><Button variant="ghost" type="button" className="icon-btn" onClick={() => setEditor(null)}><X size={18} /></Button></div>
            <div className="production-form-grid">
              <label><span>Anbar</span><Select value={editor.warehouse_id} onChange={(event) => setEditor({ ...editor, warehouse_id: event.target.value })} required>{selectableWarehouses(warehouses, editor.warehouse_id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
              <label><span>Məhsul</span><ProductSearchSelect products={products} value={editor.product_id} onChange={(productId) => setEditor({ ...editor, product_id: productId })} /></label>
              <label><span>IMEI</span><Input value={editor.imei || ""} onChange={(event) => setEditor({ ...editor, imei: event.target.value })} /></label>
              <label><span>Serial</span><Input value={editor.serial_no || ""} onChange={(event) => setEditor({ ...editor, serial_no: event.target.value })} /></label>
              <label><span>Partiya</span><Input value={editor.batch_no || ""} onChange={(event) => setEditor({ ...editor, batch_no: event.target.value })} /></label>
              <label><span>Son istifadə</span><Input type="date" value={editor.expiry_date || ""} onChange={(event) => setEditor({ ...editor, expiry_date: event.target.value })} /></label>
              <label><span>Zona</span><Input value={editor.location_code || ""} onChange={(event) => setEditor({ ...editor, location_code: event.target.value })} /></label>
              <label><span>Rəf</span><Input value={editor.rack_code || ""} onChange={(event) => setEditor({ ...editor, rack_code: event.target.value })} /></label>
              <label><span>Bin</span><Input value={editor.bin_code || ""} onChange={(event) => setEditor({ ...editor, bin_code: event.target.value })} /></label>
              <label><span>Miqdar</span><Input type="number" min="0" step="0.001" value={editor.quantity} onChange={(event) => setEditor({ ...editor, quantity: event.target.value })} required /></label>
              <label><span>Vahid maya</span><Input type="number" min="0" step="0.01" value={editor.unit_cost} onChange={(event) => setEditor({ ...editor, unit_cost: event.target.value })} /></label>
              <label><span>Status</span><Select value={editor.status} onChange={(event) => setEditor({ ...editor, status: event.target.value })}>{["available","reserved","quarantine","issued","sold","written_off"].map((status) => <option key={status}>{status}</option>)}</Select></label>
            </div>
            <div className="modal-actions"><Button variant="secondary" type="button"  onClick={() => setEditor(null)}>Ləğv et</Button><Button variant="primary"  type="submit"><Save size={16} /> Saxla</Button></div>
          </form>
        </div>
      )}
    </Panel>
  );
}
