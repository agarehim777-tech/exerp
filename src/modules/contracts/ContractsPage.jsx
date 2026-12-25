import { useMemo, useState } from "react";
import { Check, FileText, SlidersHorizontal } from "lucide-react";
import { contractTemplates } from "../../data.js";
import { MetricCard, Panel, PanelHeader, Select, SimpleTable as DataTable, StatusBadge, TwoLine } from "../../shared/ui/primitives.tsx";
import { money } from "../../services/format.js";
import { toLocalIsoDate } from "../../services/date.js";
import { foldSearchText } from "../../shared/lib/searchText.ts";
import { CONTRACT_ACTIVE, CONTRACT_CANCELLED, CONTRACT_DONE, buildContractRows } from "./contractRows.ts";

const STATUS_FILTERS = ["Hamısı", CONTRACT_ACTIVE, CONTRACT_DONE, CONTRACT_CANCELLED];

// Rows come from the real sales and credits (contractRows.ts); manual contracts that belong to no sale are kept.
/** @param {{ contracts?: any[], orders?: any[], customers?: any[], onExport: (contract: any) => void }} props */
export function ContractsPage({ contracts = [], orders = [], customers = [], onExport }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("Hamısı");
  const rows = useMemo(() => buildContractRows({ orders, customers, contracts }), [orders, customers, contracts]);
  const month = toLocalIsoDate().slice(0, 7);
  const activeCount = rows.filter((row) => row.status === CONTRACT_ACTIVE).length;
  const thisMonth = rows.filter((row) => row.date.startsWith(month) && row.status !== CONTRACT_CANCELLED).length;
  const visible = useMemo(() => {
    const term = foldSearchText(query.trim());
    return rows.filter((row) => (status === "Hamısı" || row.status === status)
      && (!term || [row.number, row.customer, row.fin, row.product].some((value) => foldSearchText(value || "").includes(term))));
  }, [rows, query, status]);

  return (
    <div className="stack">
      <section className="metric-grid three">
        <MetricCard label="Qüvvədə olan müqavilə" value={activeCount} trend={`${rows.length} müqavilədən`} icon={FileText} tone="primary" />
        <MetricCard label="Bu ayın müqavilələri" value={thisMonth} trend="Ləğv edilənlərsiz" icon={Check} tone="success" />
        <MetricCard label="Şablon sayı" value={contractTemplates.length} icon={SlidersHorizontal} tone="info" />
      </section>
      <section className="template-grid">
        {contractTemplates.map((template) => (
          <Panel key={template.title}>
            <div className="template-card">
              <FileText size={24} />
              <h3>{template.title}</h3>
              <p>{template.desc}</p>
            </div>
          </Panel>
        ))}
      </section>
      <Panel>
        <PanelHeader title="Müqavilələr" subtitle="Satış və kredit müqavilələri satışdan avtomatik yaranır · PDF çap" />
        <div className="filter-bar">
          <input className="ui-input" aria-label="Müqavilə axtarışı" placeholder="Nömrə, müştəri, FİN və ya məhsul" value={query} onChange={(event) => setQuery(event.target.value)} />
          <Select aria-label="Müqavilə statusu" value={status} onChange={(event) => setStatus(event.target.value)}>
            {STATUS_FILTERS.map((item) => <option key={item}>{item}</option>)}
          </Select>
        </div>
        <DataTable tableClassName="adaptive-table"
          columns={["№", "Növ", "Tarix", "Müştəri", "Məhsul", "Məbləğ", "Status", "Əməliyyat"]}
          rows={visible.map((row) => [
            <strong>{row.number}</strong>,
            row.kind,
            row.date || "—",
            <TwoLine title={row.customer} subtitle={row.fin ? `FİN: ${row.fin}` : ""} />,
            row.product,
            money(row.amount),
            <StatusBadge status={row.status} />,
            <button className="text-btn" disabled={row.status === CONTRACT_CANCELLED} onClick={() => onExport(row)}>
              PDF
            </button>,
          ])}
        />
        {!visible.length && <p className="u-margin-0 u-font-size-12px u-color-text_muted">{rows.length ? "Filtrə uyğun müqavilə yoxdur." : "Hələ satış yoxdur; ilk satışdan sonra müqavilə burada görünəcək."}</p>}
      </Panel>
    </div>
  );
}
