import { useState } from "react";
import { BarChart3, Download, Plus, RefreshCw, SlidersHorizontal, TrendingUp, Wallet } from "lucide-react";
import { Button, Input, MetricCard, Panel, PanelHeader, ProgressRow, SimpleTable as DataTable, Skeleton, StatusBadge, TwoLine } from "../../shared/ui/primitives.tsx";
import { money, percent } from "../../services/format.js";
import { total } from "../../shared/utils/aggregate.js";
import { buildProjectRoiSummary } from "../../shared/analytics/projects.js";

// One row of four figures, one ROI table, then the cost split and the last saved report. Collection rate and
// risk count sit under the revenue and ROI cards instead of a second card row.
export function ProjectsPage({ projects, snapshot = null, report = /** @type {{ error?: boolean, loading?: boolean, excludedCurrencies?: boolean, unlinkedOrders?: number, unlinkedExpenses?: number, refresh?: () => void, onCreate?: (values: {name: string, budget: string, start: string, end: string}) => Promise<void> }} */ ({}) }) {
  const [showCreate, setShowCreate] = useState(false);
  const [draft, setDraft] = useState({ name: "", budget: "", start: "", end: "" });
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState("");
  const summary = buildProjectRoiSummary(projects);
  const budget = total(projects, "budget");
  const collected = total(projects, "collected");
  const incomplete = total(projects, "missingCostLines") > 0;
  const estimates = total(projects, "estimatedCostOrders");
  const collectionRate = summary.revenue > 0 ? (collected / summary.revenue) * 100 : 0;
  const actions = report.onCreate && <Button type="button" variant="secondary" onClick={() => setShowCreate(!showCreate)}><Plus size={16} /> Yeni layihə</Button>;
  const unlinked = Boolean(report.unlinkedOrders || report.unlinkedExpenses) &&
    <p className="ui-notice">Layihəyə bağlı deyil: {report.unlinkedOrders || 0} satış, {report.unlinkedExpenses || 0} xərc.</p>;
  const form = showCreate && report.onCreate && <form className="ui-form-grid ui-form-surface" onSubmit={async event => {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setCreateError("");
    try {
      await report.onCreate(draft);
      setDraft({ name: "", budget: "", start: "", end: "" });
      setShowCreate(false);
    } catch (error) {
      setCreateError(error.message || "Layihə saxlanmadı.");
    } finally { setSaving(false); }
  }}>
    <label className="ui-field"><span>Layihənin adı</span><Input required maxLength={140} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
    <label className="ui-field"><span>Büdcə (AZN)</span><Input type="number" min="0" step="0.01" value={draft.budget} onChange={event => setDraft({ ...draft, budget: event.target.value })} /></label>
    <label className="ui-field"><span>Başlanğıc</span><Input type="date" value={draft.start} max={draft.end || undefined} onChange={event => setDraft({ ...draft, start: event.target.value })} /></label>
    <label className="ui-field"><span>Bitmə</span><Input type="date" value={draft.end} min={draft.start || undefined} onChange={event => setDraft({ ...draft, end: event.target.value })} /></label>
    <Button type="submit" disabled={saving}>Saxla</Button>
    {createError && <p role="alert">{createError}</p>}
  </form>;

  if (report.error || report.loading) {
    return <Panel data-testid="project-roi-control-panel">
      <PanelHeader title="Layihə və kampaniya gəlirliliyi" icon={BarChart3} />
      {report.error
        ? <div role="alert">Layihə məlumatları yüklənmədi. <Button variant="secondary" onClick={report.refresh}><RefreshCw size={16} /> Yenilə</Button></div>
        : <Skeleton label="Layihə məlumatları yüklənir…" />}
    </Panel>;
  }

  if (projects.length === 0) {
    return (
      <div className="stack" data-testid="project-roi-control-panel">
        <Panel className="project-roi-empty">
          <PanelHeader title="Layihə və kampaniya gəlirliliyi" subtitle={report.excludedCurrencies ? "AZN üzrə məlumat yoxdur. Digər valyutalar daxil edilməyib." : "Hələ hesablanacaq məlumat yoxdur"} icon={BarChart3} />
          <div className="project-roi-empty-body">
            <p>Layihə tapılmadı.</p>
            {actions}
            {form}
            {unlinked}
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="stack">
      <section className="metric-grid four" data-testid="project-roi-control-panel">
        <MetricCard label="Gəlir" value={money(summary.revenue)} trend={`${percent(collectionRate)} yığılıb · ${money(collected)}`} icon={Wallet} tone="success" />
        <MetricCard label="Xərc" value={incomplete ? "—" : money(summary.committedCost)} trend={incomplete ? "Maya natamamdır" : `Büdcə: ${money(budget)}`} icon={BarChart3} tone="warning" />
        <MetricCard label={estimates ? "Təxmini mənfəət" : "Mənfəət"} value={incomplete ? "—" : money(summary.profit)} trend={incomplete ? "Maya natamamdır" : `Proqnoz: ${money(summary.projectedProfit)}`} icon={TrendingUp} tone={incomplete ? "warning" : summary.profit >= 0 ? "success" : "danger"} />
        <MetricCard label={estimates ? "Təxmini orta gəlirlilik" : "Orta gəlirlilik"} value={incomplete ? "—" : percent(summary.avgRoi)} trend={incomplete ? "Maya natamamdır" : summary.riskCount ? `${summary.riskCount} riskli layihə` : "Risk yoxdur"} icon={SlidersHorizontal} tone={incomplete || summary.riskCount ? "warning" : "primary"} />
      </section>
      <Panel className="project-roi-panel">
        <PanelHeader title="Layihə və kampaniya gəlirliliyi" subtitle={report.excludedCurrencies ? "AZN üzrə · Digər valyutalar daxil edilməyib" : "AZN üzrə"} icon={BarChart3} />
        {actions}
        {form}
        {unlinked}
        <DataTable tableClassName="adaptive-table"
          columns={["Layihə", "Gəlir", "Xərc", "Mənfəət", "ROI", "Status"]}
          rows={projects.map((project) => [
            <TwoLine title={project.name} subtitle={`${project.owner || "—"} · ${project.start || "—"} → ${project.end || "—"}`} />,
            <TwoLine title={money(project.revenue)} subtitle={`${project.orders} sifariş · ${percent(project.collectionRate)} yığılıb`} />,
            <TwoLine title={project.missingCostLines ? "—" : money(project.totalCost)} subtitle={project.missingCostLines ? `${project.missingCostLines} sətirdə maya qeydi yoxdur` : `Öhdəlik daxil: ${money(project.committedCost)}`} />,
            <TwoLine title={project.missingCostLines ? "—" : money(project.profit)} subtitle={project.missingCostLines ? "Maya natamamdır" : project.estimatedCostOrders ? "Təxmini" : `Proqnoz: ${money(project.projectedProfit)}`} />,
            project.missingCostLines ? "—" : <ProgressRow value={Math.max(0, Math.min(100, project.roi))} caption={percent(project.roi)} compact />,
            <TwoLine title={<StatusBadge status={project.status} />} subtitle={project.nextAction} />,
          ])}
        />
      </Panel>
      <section className="dashboard-grid">
        <Panel className="project-roi-breakdown-panel span-2">
          <PanelHeader title="Xərc bölgüsü" subtitle="Məhsul mayası, təsdiqli və gözləyən xərclər, büdcə istifadəsi" icon={Wallet} />
          <DataTable tableClassName="adaptive-table"
            columns={["Layihə", "Uçota alınmış maya", "Təxmini maya", "Təsdiqli xərc", "Gözləyən xərc", "Büdcə istifadəsi"]}
            rows={projects.map((project) => [
              <TwoLine title={project.name} subtitle={project.unallocated
                ? `${project.unallocated} uyğun əməliyyat bölüşdürülməyib`
                : project.autoGenerated ? "Avtomatik portfel" : project.id} />,
              money(project.postedProductCost || 0),
              money(project.estimatedProductCost || 0),
              money(project.approvedExpenseCost),
              money(project.pendingExpenseCost),
              project.budget && !project.missingCostLines ? <ProgressRow value={Math.max(0, Math.min(100, project.budgetUsage))} caption={percent(project.budgetUsage)} compact /> : "—",
            ])}
          />
        </Panel>
        <Panel className="project-report-panel">
          <PanelHeader title="Son gəlirlilik hesabatı" subtitle="“Gəlirlilik ixracı” ilə saxlanan son nəticə" icon={Download} />
          {snapshot ? (
            <div className="project-report-card">
              <StatusBadge status={snapshot.summary?.riskCount ? "Nəzarət" : "Hazır"} />
              <TwoLine title={snapshot.generatedAt} subtitle={`${snapshot.period} dövrü · ${snapshot.projects?.length || 0} layihə`} />
              <div>
                <span>Gəlir</span>
                <strong>{money(snapshot.summary?.revenue || 0)}</strong>
              </div>
              <div>
                <span>Gəlirlilik</span>
                <strong>{percent(snapshot.summary?.avgRoi || 0)}</strong>
              </div>
              <div>
                <span>Risk</span>
                <strong>{snapshot.summary?.riskCount || 0}</strong>
              </div>
            </div>
          ) : (
            <p className="project-report-hint">Hələ hesabat saxlanmayıb. Yuxarıdakı “Gəlirlilik ixracı” düyməsi indiki nəticəni bura yazır.</p>
          )}
        </Panel>
      </section>
    </div>
  );
}
