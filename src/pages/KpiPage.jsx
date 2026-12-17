import {
  AvatarLine,
  Button,
  EmptyState,
  Input,
  MetricCard,
  Panel,
  PanelHeader,
  ProgressRow,
  Select,
  SimpleTable as DataTable,
  StatusBadge,
  TwoLine,
} from "../shared/ui/primitives.tsx";
import { CalendarClock, ShieldCheck, SlidersHorizontal, TrendingUp, Wallet } from "lucide-react";
import { formatNumber, money, percent } from "../services/format.js";
import { total } from "../shared/utils/aggregate.js";
import { useState } from "react";
import { buildKpiEmployeeScoreRows, getKpiPeriodKey } from "../shared/lib/appDomain.jsx";
import { BONUS_STATUS_LABELS } from "../shared/lib/bonusStatus.ts";

/** @param {Record<string, any>} props Page props come from App state (untyped rows). */
export default function KpiPage({
  employees,
  salesBonuses = [],
  targetRows = [],
  employeeRows = [],
  activePeriod = {},
  periods = [],
  payouts = [],
  onRunPeriodAction,
  period, onSelectPeriod, accounts = [], accountId, onSelectAccount,
  busy = false, error, onRetry,
}) {
  const [bonusFilter, setBonusFilter] = useState("Hamısı");
  const rankingSource = activePeriod.status === "Period bağlandı" ? (activePeriod.payoutRows || []).map(row => ({
    ...row, id: row.employeeId, name: row.employee, initials: row.employee?.slice(0, 2),
    payoutStatus: activePeriod.payoutStatus,
  })) : employeeRows.length > 0 ? employeeRows : buildKpiEmployeeScoreRows(employees, salesBonuses);
  const displayedTargets = activePeriod.status === "Period bağlandı" ? activePeriod.targetRows || [] : targetRows;
  // People KPI does not apply to are left out of the ranking.
  const ranking = rankingSource.filter((row) => row.kpi != null).sort((a, b) => Number(b.kpi) - Number(a.kpi));
  const companyKpi = activePeriod.status === "Period bağlandı" ? activePeriod.companyScore || 0
    : targetRows.find((row) => row.metricKey === "companyKpi")?.actual || 0;
  const topPerformer = ranking[0];
  const bonusSellers = [...new Set(salesBonuses.map((row) => row.seller).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "az"),
  );
  const visibleBonuses = salesBonuses.filter((row) => bonusFilter === "Hamısı" || row.seller === bonusFilter);
  const visibleBonusTotal = total(visibleBonuses, "bonusAmount");
  const payoutRows = rankingSource.filter((row) => Number(row.payoutAmount || 0) > 0);
  const periodHistory = [...periods].sort((a, b) => String(b.period).localeCompare(String(a.period)));
  const lastPayout = payouts[0];
  const canClose = !busy && !error && activePeriod.status !== "Period bağlandı";
  const canApprove = !busy && !error && activePeriod.status === "Period bağlandı" && activePeriod.approvalStatus !== "Təsdiq edildi";
  const canPayout = !busy && !error && activePeriod.approvalStatus === "Təsdiq edildi" && activePeriod.payoutStatus !== "Ödənildi"
    && (Number(activePeriod.payoutAmount) === 0 || accounts.some(account => account.id === accountId));

  return (
    <div className="stack">
      <div className="filter-bar">
        <label>Dövr <Input aria-label="KPI periodu" type="month" value={period || activePeriod.period || ''}
          onChange={event => onSelectPeriod?.(event.target.value)} disabled={busy} /></label>
        <label>Kassa <Select aria-label="KPI ödəniş hesabı" value={accountId || ''} onChange={event => onSelectAccount?.(event.target.value)} disabled={busy}>
          <option value="">Hesab seçin</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
        </Select></label>
      </div>
      {error && <div role="alert">{error.message}<Button variant="secondary" onClick={onRetry}>Yenidən cəhd et</Button></div>}
      <section className="metric-grid four">
        <MetricCard label="Şirkət ümumi KPI" value={percent(companyKpi)} trend={`${ranking.length} əməkdaş üzrə`} icon={TrendingUp} tone="success" />
        <MetricCard label="Dövr balı" value={percent(activePeriod.companyScore || 0)} trend={activePeriod.period || getKpiPeriodKey()} icon={CalendarClock} tone="primary" />
        <MetricCard label="Ödəniş fondu" value={money(activePeriod.payoutAmount || 0)} trend={`${payoutRows.length} əməkdaş`} icon={Wallet} tone="warning" />
        <MetricCard label="Ən yüksək KPI" value={Number(topPerformer?.kpi || 0) > 0 ? topPerformer.name : "Məlumat yoxdur"} trend={topPerformer ? `${percent(topPerformer.kpi || 0)} KPI` : "Əməkdaş əlavə edilməyib"} icon={ShieldCheck} tone="primary" />
      </section>

      <section className="kpi-control-grid">
        <Panel className="kpi-target-plan-panel" data-testid="kpi-target-plan-panel">
          <PanelHeader title="KPI hədəf planı" subtitle="Çəkili hədəflər və cari faktiki nəticələr" icon={SlidersHorizontal} />
          <DataTable tableClassName="adaptive-table"
            columns={["Hədəf", "Məsul", "Çəki", "Faktiki / Hədəf", "İcra faizi", "Status"]}
            rows={displayedTargets.map((row) => [
              <TwoLine title={row.name} subtitle={row.owner} />,
              row.owner,
              `${row.weight}%`,
              <strong>{row.unit === "AZN" ? `${money(row.actual)} / ${money(row.target)}` : `${formatNumber(row.actual)}${row.unit} / ${formatNumber(row.target)}${row.unit}`}</strong>,
              <ProgressRow value={row.progress} caption={percent(row.progress)} compact />,
              <StatusBadge status={row.status} />,
            ])}
          />
        </Panel>

        <Panel className="kpi-period-panel" data-testid="kpi-period-panel">
          <PanelHeader title="Dövr bağlanışı" subtitle="Bağla, təsdiq et və ödənişi maliyyəyə yaz" icon={CalendarClock} />
          <div className="kpi-period-grid">
            <div className="kpi-period-card">
              <span>Dövr</span>
              <strong>{activePeriod.period || getKpiPeriodKey()}</strong>
              <small>{activePeriod.closedAt || "Açıq hesablama"}</small>
            </div>
            <div className="kpi-period-card">
              <span>Status</span>
              <StatusBadge status={activePeriod.status || "Açıq period"} />
              <small>{percent(activePeriod.companyScore || 0)} bal</small>
            </div>
            <div className="kpi-period-card">
              <span>Təsdiq</span>
              <StatusBadge status={activePeriod.approvalStatus || "Hazırlanır"} />
              <small>{activePeriod.approvedBy || "Təsdiq edən yoxdur"}</small>
            </div>
            <div className="kpi-period-card">
              <span>Ödəniş</span>
              <StatusBadge status={activePeriod.payoutStatus || "Gözləyir"} />
              <small>{money(activePeriod.payoutAmount || 0)}</small>
            </div>
          </div>
          <div className="kpi-period-actions">
            <Button
              className="secondary-btn"
              data-testid="kpi-close-period"
              disabled={!canClose}
              onClick={() => onRunPeriodAction?.("close")}
            >
              Dövrü bağla
            </Button>
            <Button
              className="secondary-btn"
              data-testid="kpi-approve-period"
              disabled={!canApprove}
              onClick={() => onRunPeriodAction?.("approve")}
            >
              Təsdiq et
            </Button>
            <Button
              className="primary-btn"
              data-testid="kpi-payout-period"
              disabled={!canPayout}
              onClick={() => onRunPeriodAction?.("payout")}
            >
              Ödənişi et
            </Button>
          </div>
          {lastPayout && (
            <div className="kpi-last-payout">
              <span>Son payout</span>
              <strong>{money(lastPayout.amount)}</strong>
              <small>{lastPayout.period} · {lastPayout.at}</small>
            </div>
          )}
        </Panel>
      </section>

      <Panel className="kpi-payout-plan-panel" data-testid="kpi-payout-plan-panel">
        <PanelHeader title="Əməkdaş ödəniş planı" subtitle="HR performans bonusu və satış bonuslarının yekun ödəniş siyahısı" icon={Wallet} />
        <DataTable tableClassName="adaptive-table"
          columns={["Əməkdaş", "KPI", "Satış", "Performans bonusu", "Satış bonusu", "Ödəniş", "Status"]}
          rows={rankingSource.map((row) => [
            <AvatarLine initials={row.initials} title={row.name} subtitle={`${row.department} · ${row.position}`} />,
            row.kpi == null ? <span className="ui-help-text">Tətbiq olunmur</span> : <strong>{percent(row.kpi)}</strong>,
            <TwoLine title={`${row.salesOrders || 0} sifariş`} subtitle={money(row.salesPaid || 0)} />,
            money(row.performanceBonus || 0),
            money(row.salesBonus || 0),
            <strong>{money(row.payoutAmount || 0)}</strong>,
            <StatusBadge status={row.payoutStatus} />,
          ])}
        />
      </Panel>

      <section className="dashboard-grid kpi-history-grid">
        <Panel>
          <PanelHeader title="Əməkdaş reytinqi" subtitle="KPI nəticələrinə görə" />
          <div className="rank-list">
            {ranking.map((employee, index) => (
              <div className="rank-row" key={employee.employeeKey || employee.name}>
                <span>{index + 1}</span>
                <AvatarLine initials={employee.initials} title={employee.name} subtitle={employee.position} />
                <strong>{percent(employee.kpi || 0)}</strong>
              </div>
            ))}
            {ranking.length === 0 && <EmptyState title="Əməkdaş məlumatı yoxdur" />}
          </div>
        </Panel>
        <Panel className="kpi-period-history-panel">
          <PanelHeader title="Dövr tarixçəsi" subtitle="Bağlanmış KPI dövrləri və ödəniş statusu" icon={CalendarClock} />
          <DataTable tableClassName="adaptive-table"
            columns={["Dövr", "Bal", "Ödəniş məbləği", "Təsdiq", "Ödəniş"]}
            rows={periodHistory.map((period) => [
              <TwoLine title={period.period} subtitle={period.closedAt || "Açıq"} />,
              percent(period.companyScore || 0),
              money(period.payoutAmount || 0),
              <StatusBadge status={period.approvalStatus} />,
              <StatusBadge status={period.payoutStatus} />,
            ])}
          />
        </Panel>
      </section>

      <Panel className="kpi-bonus-panel">
        <PanelHeader
          title="Satışdan gələn bonuslar"
          subtitle="Satış sifarişində qeyd olunan satıcı bonus faizlərinə görə hesablanır"
          icon={Wallet}
        />
        <div className="kpi-bonus-toolbar">
          <div className="tabs" aria-label="Satış bonusu filtri">
            {["Hamısı", ...bonusSellers].map((filter) => (
              <Button
                key={filter}
                className={bonusFilter === filter ? "active" : ""}
                onClick={() => setBonusFilter(filter)}
              >
                {filter}
              </Button>
            ))}
          </div>
          <div className="kpi-bonus-total">
            <span>Seçilmiş bonus</span>
            <strong>{money(visibleBonusTotal)}</strong>
          </div>
        </div>
        <DataTable tableClassName="adaptive-table"
          columns={["Sifariş", "Satıcı", "Müştəri", "Məhsul", "Ödəniş", "% bonus", "Bonus", "Status"]}
          rows={visibleBonuses.map((row) => [
            <TwoLine title={row.orderId} subtitle={row.date} />,
            row.seller,
            row.customer,
            row.product,
            <TwoLine title={money(row.paid)} subtitle={row.paymentMethod} />,
            `${row.rate}%`,
            <strong>{money(row.bonusAmount)}</strong>,
            <StatusBadge status={BONUS_STATUS_LABELS[row.status] || row.status} />,
          ])}
        />
      </Panel>
    </div>
  );
}
