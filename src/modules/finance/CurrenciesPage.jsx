import { useRef, useState } from "react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { useCurrencies } from "../../shared/hooks/useCurrencies.js";
import { Badge, Button, Card, DataTable, Field, FormGrid, Input, Notice, PageStack, Select } from "../../shared/ui/primitives.jsx";
import { toLocalIsoDate } from "../../services/date.js";
import { describeFinanceError } from "../../shared/lib/financeErrors.js";

const today = () => toLocalIsoDate();

export default function CurrenciesPage() {
  const { activeMembership } = useAuth();
  const tenantId = activeMembership?.tenant_id;
  const fx = useCurrencies(tenantId);
  const [form, setForm] = useState({ code: "", name: "", symbol: "" });
  const [rateForm, setRateForm] = useState({ currency_code: "", rate_date: today(), rate: "" });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  if (!tenantId) return <Card>Aktiv şirkət seçilməyib.</Card>;

  // One write at a time: a double click on "Əlavə et" sent the insert twice and the second showed the raw
  // unique-key error ("duplicate key value violates unique constraint").
  const run = async (fn, ok) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { await fn(); setMsg({ type: "ok", text: ok }); }
    catch (e) { setMsg({ type: "err", text: e?.code === "23505" ? "Bu kodla valyuta artıq var." : describeFinanceError(e) }); }
    finally { busyRef.current = false; setBusy(false); }
  };

  return (
    <PageStack>
      {msg && <Notice tone={msg.type === "err" ? "danger" : "info"}>{msg.text}</Notice>}
      {fx.degraded && <Notice tone="warning">Canlı yenilənmə kəsildi — məlumatlar avtomatik yenidən sinxronlaşdırılır…</Notice>}
      {fx.error && <Notice tone="danger">Xəta: {fx.error}</Notice>}

      <Card title="Valyutalar">
        <p className="ui-help-text">
          Əsas valyuta: <strong>{fx.baseCurrency?.code || "—"}</strong>. Digər valyutalar məzənnə ilə əsas valyutaya çevrilir.
        </p>
        <FormGrid className="ui-form-surface ui-spacer-top">
          <Field label="Kod">
            <Input aria-label="Valyuta kodu" value={form.code} placeholder="USD"
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
          </Field>
          <Field label="Ad">
            <Input aria-label="Valyuta adı" value={form.name} placeholder="ABŞ dolları"
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label="Simvol">
            <Input aria-label="Valyuta simvolu" value={form.symbol} placeholder="$"
              onChange={(e) => setForm((f) => ({ ...f, symbol: e.target.value }))} />
          </Field>
          <Button disabled={busy || !form.code}
            onClick={() => run(async () => { await fx.addCurrency(form); setForm({ code: "", name: "", symbol: "" }); }, "Valyuta əlavə olundu.")}>
            Əlavə et
          </Button>
        </FormGrid>

        <DataTable columns={[{ key: "code", label: "Kod" }, { key: "name", label: "Ad" }, { key: "symbol", label: "Simvol" }, { key: "rate", label: "Cari məzənnə", align: "right" }, { key: "status", label: "Status" }, { key: "actions", label: "" }]} rows={fx.currencies} emptyText="Valyuta yoxdur." renderCell={(c, column) => ({
          code: <strong>{c.code}</strong>, name: c.name, symbol: c.symbol || "—",
          rate: c.is_base ? "1.000000 (əsas)" : fx.rateFor(c.code).toFixed(6),
          status: <><Badge tone={c.is_active ? "success" : "neutral"}>{c.is_active ? "Aktiv" : "Deaktiv"}</Badge>{c.is_base && <Badge tone="warning">Əsas</Badge>}</>,
          actions: !c.is_base && <Button variant="secondary" size="compact" disabled={busy} onClick={() => run(() => fx.toggleActive(c.id, !c.is_active), "Yeniləndi.")}>{c.is_active ? "Deaktiv et" : "Aktiv et"}</Button>,
        })[column.key]} />
      </Card>

      <Card title="Məzənnə tarixçəsi">
        <FormGrid className="ui-form-surface">
          <Field label="Valyuta">
            <Select value={rateForm.currency_code}
              onChange={(e) => setRateForm((f) => ({ ...f, currency_code: e.target.value }))}>
              <option value="">Seçin</option>
              {fx.currencies.filter((c) => !c.is_base).map((c) => <option key={c.id} value={c.code}>{c.code}</option>)}
            </Select>
          </Field>
          <Field label="Tarix">
            <Input type="date" value={rateForm.rate_date}
              onChange={(e) => setRateForm((f) => ({ ...f, rate_date: e.target.value }))} />
          </Field>
          <Field label={`Məzənnə (${fx.baseCurrency?.code || "əsas"})`}>
            <Input type="number" step="0.000001" value={rateForm.rate}
              onChange={(e) => setRateForm((f) => ({ ...f, rate: e.target.value }))} />
          </Field>
          <Button
            disabled={busy || !rateForm.currency_code || !Number(rateForm.rate)}
            onClick={() => run(async () => { await fx.setRate(rateForm); setRateForm((f) => ({ ...f, rate: "" })); }, "Məzənnə yadda saxlanıldı.")}>
            Yadda saxla
          </Button>

        </FormGrid>
        <DataTable columns={[{ key: "rate_date", label: "Tarix" }, { key: "currency_code", label: "Valyuta" }, { key: "rate", label: "Məzənnə", align: "right" }, { key: "source", label: "Mənbə" }]} rows={fx.rates} emptyText="Məzənnə qeydi yoxdur." renderCell={(r, column) => column.key === "rate" ? Number(r.rate).toFixed(6) : r[column.key]} />
      </Card>
    </PageStack>
  );
}
