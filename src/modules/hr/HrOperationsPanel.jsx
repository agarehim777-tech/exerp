import { formatAmount, formatNumber } from "../../services/format.js";
import { Badge, Button, DataTable, Input, Select } from '../../shared/ui/primitives';
import React, { useEffect, useMemo, useState } from "react";
import { CalendarCheck, CheckCircle2, Clock, Info, Plus, Users, Wallet } from "lucide-react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { useHrOperations } from "../../shared/hooks/useHrOperations.js";
import { calcPayroll, periodLabel, workDaysInMonth } from "./payroll.js";
import { attendanceForPeriod, closedPayrollSnapshot } from "./payrollSnapshot";
import { toLocalIsoDate } from "../../services/date.js";
import { workCalendarNotice } from "../../shared/lib/workCalendar.ts";
import { supabase } from "../../integrations/supabase/client";

const TABS = [
  { id: "attendance", label: "Davamiyyət", icon: Clock, description: "Əməkdaşın gündəlik işlədiyi saatı qeyd edin və aylıq davamiyyət faizini izləyin." },
  { id: "leave", label: "Məzuniyyət", icon: CalendarCheck, description: "Məzuniyyət sorğusu yaradın, müddəti və təsdiq vəziyyətini idarə edin." },
  { id: "payroll", label: "Əmək haqqı", icon: Wallet, description: "Seçilmiş ay üzrə davamiyyətə əsaslanan əmək haqqını hesablayın və dövrü bağlayın." },
];

const money = (value) => formatAmount(value);
const todayIso = () => toLocalIsoDate();
const currentPeriod = () => toLocalIsoDate().slice(0, 7);

// The HR page reads employee_events once and passes them in (`ops`), so its employee profiles and these tabs
// show the same records; used on its own, the panel reads them itself.
// Server codes from closing a payroll month (20261210090000, 20261217090000).
const PAYROLL_ERRORS = {
  payroll_tax_mismatch: "Vergi və sığorta məbləğləri 2026 qaydalarına uyğun deyil. Səhifəni yeniləyib yenidən bağlayın.",
  payroll_gross_exceeds_salary: "Hesablanmış məbləğ əməkdaşın maaşından (və bonusdan) böyükdür. Maaşı yoxlayın və səhifəni yeniləyin.",
  payroll_net_mismatch: "Xalis məbləğ hesablama ilə uyğun gəlmir. Səhifəni yeniləyib yenidən bağlayın.",
  payroll_calculation_required: "Hesablama tapılmadı. Səhifəni yeniləyib yenidən bağlayın.",
  payroll_period_already_closed: "Bu əməkdaşın bu ayı artıq bağlanıb.",
  payroll_closed_only_on_insert: "Əmək haqqı sətri yalnız \"Bağla\" düyməsi ilə bağlanır.",
};
const payrollErrorText = (error) => {
  const message = error?.message || String(error);
  const code = Object.keys(PAYROLL_ERRORS).find((key) => message.includes(key));
  return code ? PAYROLL_ERRORS[code] : message;
};

export default function HrOperationsPanel({ ops = null, ...props }) {
  return ops ? <HrOperationsBody ops={ops} {...props} /> : <HrOperationsWithOwnRead {...props} />;
}

function HrOperationsWithOwnRead(props) {
  const { activeTenantId } = useAuth();
  const ops = useHrOperations(activeTenantId);
  return <HrOperationsBody ops={ops} {...props} />;
}

function HrOperationsBody({ ops, controlledTab = null }) {
  const { activeTenantId } = useAuth();
  const [internalTab, setInternalTab] = useState("attendance");
  const tab = controlledTab || internalTab;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [period, setPeriod] = useState(currentPeriod());

  const [attendance, setAttendance] = useState({ employeeId: "", date: todayIso(), hours: 8, note: "" });
  const [leave, setLeave] = useState({ employeeId: "", startDate: todayIso(), endDate: todayIso(), kind: "Əmək məzuniyyəti" });
  // Cash accounts a closed month is paid from (pay_payroll_period, migration 20261205090000).
  const [cashAccounts, setCashAccounts] = useState([]);
  const [payAccountId, setPayAccountId] = useState("");
  useEffect(() => {
    if (!activeTenantId) { setCashAccounts([]); return undefined; }
    let active = true;
    Promise.resolve(supabase.from("cash_accounts").select("id,name,currency").eq("tenant_id", activeTenantId).eq("is_active", true).order("name"))
      .then(({ data }) => { if (active) setCashAccounts(data || []); })
      .catch(() => { if (active) setCashAccounts([]); });
    return () => { active = false; };
  }, [activeTenantId]);

  const guard = async (fn) => {
    setBusy(true);
    setMessage(null);
    try { await fn(); setMessage({ tone: "ok", text: "Yadda saxlanıldı" }); }
    catch (error) { setMessage({ tone: "err", text: payrollErrorText(error) }); }
    finally { setBusy(false); }
  };

  const [year, month] = period.split("-").map(Number);
  const norm = workDaysInMonth(year, month);
  const calendarNotice = workCalendarNotice(year);

  const attendanceSummary = useMemo(() => {
    const map = attendanceForPeriod(ops.byType.attendance, period);
    return ops.employees.map((employee) => {
      const entry = map.get(employee.id) || { days: 0, hours: 0 };
      return { employee, ...entry, rate: norm ? Math.round((entry.days / norm) * 100) : 0 };
    });
  }, [ops.byType.attendance, ops.employees, period, norm]);

  const payrollRows = useMemo(() => attendanceSummary.map(({ employee, days }) => {
    const posted = ops.byType.payroll.find(
      (row) => row.employee_id === employee.id && (row.payload?.period === period),
    );
    const result = calcPayroll({
      baseSalary: employee.salary,
      workDays: norm,
      workedDays: days,
    });
    // Closed periods retain their recorded amounts when the calculation rule changes.
    const snapshot = posted ? closedPayrollSnapshot(posted) : result;
    return { employee, ...snapshot, calculation: snapshot, workedDays: days, posted, attendanceReady: days > 0 };
  }), [attendanceSummary, ops.byType.payroll, period, norm]);

  // Closed (approved) lines of the month that are not paid yet; "Dövrü ödə" pays them from the chosen cash account.
  const unpaidPayrollRows = payrollRows.filter((row) => row.posted?.status === "approved");
  const unpaidPayrollTotal = unpaidPayrollRows.reduce((sum, row) => sum + Number(row.net || 0), 0);
  const payPayrollPeriod = () => guard(async () => {
    const { data, error } = await supabase.rpc("pay_payroll_period", { _tenant_id: activeTenantId, _period: period, _account_id: payAccountId });
    if (error) throw new Error(error.message === "insufficient_funds" ? "Seçilmiş kassada kifayət qədər vəsait yoxdur." : error.message);
    await ops.refresh();
    return data;
  });
  // Payroll taxes and insurance owed for the month (posted when a line is closed, migration 20261210090000).
  const [taxRows, setTaxRows] = useState([]);
  const [taxVersion, setTaxVersion] = useState(0);
  useEffect(() => {
    if (!activeTenantId) { setTaxRows([]); return undefined; }
    let active = true;
    Promise.resolve().then(() => supabase.rpc("payroll_tax_balance", { _tenant_id: activeTenantId, _period: period }))
      .then((result) => { if (active) setTaxRows(Array.isArray(result?.data) ? result.data : []); })
      .catch(() => { if (active) setTaxRows([]); });
    return () => { active = false; };
  }, [activeTenantId, period, ops.byType.payroll, taxVersion]);
  const taxOutstanding = taxRows.reduce((sum, row) => sum + Number(row.outstanding || 0), 0);
  const payPayrollTaxes = () => guard(async () => {
    const { data, error } = await supabase.rpc("pay_payroll_taxes", { _tenant_id: activeTenantId, _period: period, _account_id: payAccountId });
    if (error) throw new Error(error.message === "insufficient_funds" ? "Seçilmiş kassada kifayət qədər vəsait yoxdur." : error.message);
    setTaxVersion((value) => value + 1);
    return data;
  });
  const payrollTotals = payrollRows.reduce((acc, row) => ({
    gross: acc.gross + row.gross,
    net: acc.net + row.net,
    tax: acc.tax + row.totalDeductions,
    cost: acc.cost == null || row.employerCost == null ? null : acc.cost + row.employerCost,
  }), { gross: 0, net: 0, tax: 0, cost: 0 });
  const activeTab = TABS.find((item) => item.id === tab) || TABS[0];
  const ActiveTabIcon = activeTab.icon;
  const attendanceTotals = attendanceSummary.reduce((acc, row) => ({ days: acc.days + row.days, hours: acc.hours + row.hours }), { days: 0, hours: 0 });
  const periodLeaveRows = ops.byType.leave.filter((row) => (row.start_date || "").slice(0, 7) === period);

  return (
    <div className={"ui-page-stack"}>
      <div className={"ui-toolbar"}>
        <div>
          <div className={"ui-section-title"}>HR əməliyyatları</div>
          <div className={"ui-help-text"}>Davamiyyət, məzuniyyət və əmək haqqı əməliyyatlarının vahid idarəetmə sahəsi</div>
        </div>
        <Input type="month" value={period} onChange={(event) => setPeriod(event.target.value)} className={"ui-input"} />
      </div>

      {!controlledTab && <div className={"ui-tabs"}>
        {TABS.map(({ id, label, icon: Icon }) => (
          <Button key={id} onClick={() => setInternalTab(id)} className={["ui-button ui-button-tab",tab === id ? "active" : [].filter(Boolean).join(' ')].filter(Boolean).join(' ')}>
            <Icon size={16} /> {label}
          </Button>
        ))}
      </div>}

      <div className={"ui-notice"}>
        <ActiveTabIcon size={20} />
        <div className={"ui-detail-stack"}><strong>{activeTab.label}</strong><span>{activeTab.description}</span></div>
        <div className={"ui-help-text"}><Info size={14} /> Məlumat mənbəyi: employee_events</div>
      </div>

      {message && <div className={message.tone === "ok" ? "ui-notice ui-notice-success" : "ui-notice ui-notice-danger"}>{message.text}</div>}
      {ops.error && <div className={"ui-notice ui-notice-danger"}>{ops.error.message}</div>}
      {ops.loading && <div className={"ui-notice ui-notice-info"}>Əməkdaş reyestri yenilənir…</div>}
      {calendarNotice && <div className="ui-notice ui-notice-warning" role="note">{calendarNotice}</div>}

      {tab === "attendance" && (
        <>
          <div className={["hr-ops-form","ui-form-grid ui-form-surface"].filter(Boolean).join(' ')} >
            <Field label="Əməkdaş" hint="Davamiyyəti qeydə alınacaq şəxs">
            <Select value={attendance.employeeId} onChange={(e) => setAttendance({ ...attendance, employeeId: e.target.value })} className={"ui-input"}>
              <option value="">Əməkdaş seçin</option>
              {ops.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
            </Select>
            </Field>
            <Field label="İş günü" hint="Faktiki iş tarixi"><Input type="date" value={attendance.date} onChange={(e) => setAttendance({ ...attendance, date: e.target.value })} className={"ui-input"} /></Field>
            <Field label="İşlənmiş saat" hint="0–24 saat aralığı"><div className={"ui-unit-input"}><Input type="number" min="0" max="24" step="0.5" value={attendance.hours} onChange={(e) => setAttendance({ ...attendance, hours: e.target.value })} className={["ui-input",'ui-unit-field'].filter(Boolean).join(' ')} /><span className={"ui-unit-label"}>saat</span></div></Field>
            <Field label="Qeyd" hint="İstəyə bağlı izah"><Input value={attendance.note} onChange={(e) => setAttendance({ ...attendance, note: e.target.value })} className={"ui-input"} placeholder="Məsələn, yarım iş günü" /></Field>
            <Button
              disabled={busy || !attendance.employeeId}
              className={"ui-button ui-button-primary"}
              onClick={() => guard(() => ops.createEvent({
                employeeId: attendance.employeeId,
                eventType: "attendance",
                status: "approved",
                startDate: attendance.date,
                amount: Number(attendance.hours || 0),
                payload: { hours: Number(attendance.hours || 0), note: attendance.note },
              }))}
            ><Plus size={16} /> Davamiyyəti qeyd et</Button>
          </div>
          <div className={"ui-stat-grid"}>
            <Total label="Hesabat dövrü" value={periodLabel(period)} />
            <Total label="Əməkdaş sayı" value={`${ops.employees.length} nəfər`} />
            <Total label="Qeyd olunmuş iş günü" value={`${attendanceTotals.days} gün`} tone="var(--action)" />
            <Total label="Cəmi iş saatı" value={`${formatNumber(attendanceTotals.hours, { maximumFractionDigits: 1 })} saat`} tone="var(--info)" />
          </div>
          <SectionTitle title="Aylıq davamiyyət cədvəli" subtitle={`${norm} iş günü norması üzrə əməkdaş nəticələri (bayram və köçürülmüş istirahət günləri çıxılıb)`} />
          <Table
            columns={["Əməkdaş", "Şöbə", "İş günü", `Norma (${norm})`, "Saat", "Faiz"]}
            rows={attendanceSummary.map(({ employee, days, hours, rate }) => [
              employee.full_name, employee.department || "—", days, norm, hours.toFixed(1),
              <span key="r" className={[(rate >= 90 ? 'amount-positive' : 'amount-due'),'ui-emphasis'].filter(Boolean).join(' ')}>{rate}%</span>,
            ])}
          />
        </>
      )}

      {tab === "leave" && (
        <>
          <div className={["hr-ops-form","ui-form-grid ui-form-surface"].filter(Boolean).join(' ')} >
            <Field label="Əməkdaş" hint="Sorğunu yaradan şəxs"><Select value={leave.employeeId} onChange={(e) => setLeave({ ...leave, employeeId: e.target.value })} className={"ui-input"}>
              <option value="">Əməkdaş seçin</option>
              {ops.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
            </Select></Field>
            <Field label="Məzuniyyət növü" hint="Ödəniş qaydasını müəyyən edir"><Select value={leave.kind} onChange={(e) => setLeave({ ...leave, kind: e.target.value })} className={"ui-input"}>
              <option>Əmək məzuniyyəti</option>
              <option>Ödənişsiz</option>
              <option>Xəstəlik</option>
              <option>Təhsil</option>
            </Select></Field>
            <Field label="Başlanğıc tarixi" hint="İlk məzuniyyət günü"><Input type="date" value={leave.startDate} onChange={(e) => setLeave({ ...leave, startDate: e.target.value })} className={"ui-input"} /></Field>
            <Field label="Bitiş tarixi" hint="Son məzuniyyət günü"><Input type="date" min={leave.startDate} value={leave.endDate} onChange={(e) => setLeave({ ...leave, endDate: e.target.value })} className={"ui-input"} /></Field>
            <Button
              disabled={busy || !leave.employeeId}
              className={"ui-button ui-button-primary"}
              onClick={() => guard(() => ops.createEvent({
                employeeId: leave.employeeId,
                eventType: "leave",
                status: "draft",
                startDate: leave.startDate,
                endDate: leave.endDate,
                payload: { kind: leave.kind },
              }))}
            ><Plus size={16} /> Sorğu yarat</Button>
          </div>
          <div className={"ui-stat-grid"}>
            <Total label="Bu ay sorğu" value={`${periodLeaveRows.length} sorğu`} />
            <Total label="Təsdiq gözləyir" value={`${periodLeaveRows.filter((row) => row.status === "draft").length} sorğu`} tone="var(--warning)" />
            <Total label="Təsdiqlənib" value={`${periodLeaveRows.filter((row) => row.status === "approved").length} sorğu`} tone="var(--action)" />
          </div>
          <SectionTitle title="Məzuniyyət sorğuları" subtitle={`${periodLabel(period)} dövrünə aid müraciətlər`} />
          <Table
            columns={["Əməkdaş", "Növ", "Başlanğıc", "Bitiş", "Gün", "Status", ""]}
            rows={periodLeaveRows.map((row) => {
              const employee = ops.employeeMap[row.employee_id];
              const days = row.start_date && row.end_date
                ? Math.round((new Date(row.end_date).getTime() - new Date(row.start_date).getTime()) / 86400000) + 1
                : 1;
              return [
                employee?.full_name || "—",
                row.payload?.kind || "Məzuniyyət",
                row.start_date || "—",
                row.end_date || "—",
                days,
                <StatusChip key="s" status={row.status} />,
                row.status === "draft" ? (
                  <div key="a" className="u-display-flex u-gap-6px">
                    <Button className={"ui-button ui-button-secondary ui-button-compact"} disabled={busy} onClick={() => guard(() => ops.updateEventStatus(row.id, "approved"))}>Təsdiq</Button>
                    <Button className={["ui-button ui-button-secondary ui-button-compact",'amount-due'].filter(Boolean).join(' ')} disabled={busy} onClick={() => guard(() => ops.updateEventStatus(row.id, "rejected"))}>İmtina</Button>
                  </div>
                ) : "",
              ];
            })}
          />
        </>
      )}

      {tab === "payroll" && (
        <>
          <SectionTitle title="Aylıq əmək haqqı hesablaması" subtitle="Davamiyyət günləri, vergi və məcburi ayırmalar avtomatik hesablanır" />
          <div className={"ui-stat-grid"}>
            <Total label={`Dövr: ${periodLabel(period)}`} value={`${payrollRows.length} əməkdaş`} />
            <Total label="Brutto fond" value={money(payrollTotals.gross)} />
            <Total label="Netto ödəniş" value={money(payrollTotals.net)} tone="var(--action)" />
            <Total label="Vergi və ayırmalar" value={money(payrollTotals.tax)} tone="var(--warning)" />
            <Total label="İşəgötürən xərci" value={payrollTotals.cost == null ? "Tarixi məlumat natamamdır" : money(payrollTotals.cost)} tone="var(--action-hover)" />
          </div>
          <div className={"ui-toolbar"} data-testid="payroll-payout">
            <span className={"ui-help-text"}>
              {unpaidPayrollRows.length
                ? `Bağlanmış, ödənilməmiş: ${unpaidPayrollRows.length} əməkdaş · ${money(unpaidPayrollTotal)}. Netto məbləğ kassadan çıxır və "Əmək haqqı" xərci kimi mühasibata yazılır.`
                : "Bu dövrdə ödəniləcək bağlanmış əmək haqqı yoxdur."}
            </span>
            <Select aria-label="Əmək haqqı ödəniş hesabı" value={payAccountId} onChange={(event) => setPayAccountId(event.target.value)} className={"ui-input"}>
              <option value="">Kassa seçin</option>
              {cashAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
            </Select>
            <Button className={"ui-button ui-button-primary"} disabled={busy || !payAccountId || unpaidPayrollRows.length === 0} onClick={payPayrollPeriod}>
              Dövrü ödə
            </Button>
          </div>
          {taxRows.some((row) => Number(row.accrued || 0) > 0) && (
            <div className={"ui-toolbar"} data-testid="payroll-taxes">
              <span className={"ui-help-text"}>
                {taxOutstanding > 0
                  ? `Ödəniləcək vergi və sığortalar: ${taxRows.filter((row) => Number(row.outstanding || 0) > 0).map((row) => `${row.name} ${money(Number(row.outstanding))}`).join(" · ")} · cəmi ${money(taxOutstanding)}. Ödəniş öhdəlik hesablarını bağlayır.`
                  : "Bu dövrün vergi və sığortaları ödənilib."}
              </span>
              <Button className={"ui-button ui-button-secondary"} disabled={busy || !payAccountId || taxOutstanding <= 0} onClick={payPayrollTaxes}>
                Vergiləri ödə
              </Button>
            </div>
          )}
          <Table
            columns={["Əməkdaş", "Brutto", "Gəlir vergisi", "DSMF", "İşsizlik", "Tibbi", "Netto", ""]}
            rows={payrollRows.map((row) => [
              row.employee.full_name,
              money(row.gross),
              money(row.incomeTax),
              money(row.socialEmployee),
              row.unemploymentEmployee == null ? "—" : money(row.unemploymentEmployee),
              row.medicalEmployee == null ? "—" : money(row.medicalEmployee),
              <strong key="n">{money(row.net)}</strong>,
              row.posted?.status === "paid"
                ? <span key="p" className="u-color-action u-display-inline_flex u-gap-4px u-align-items-center"><CheckCircle2 size={14} /> Ödənilib</span>
                : row.posted
                ? <span key="p" className="u-display-inline_flex u-gap-4px u-align-items-center"><CheckCircle2 size={14} /> Bağlanıb, ödənilməyib</span>
                : <Button
                    key="b"
                    className={"ui-button ui-button-secondary ui-button-compact"}
                    disabled={busy || ops.loading || Boolean(ops.error) || !row.attendanceReady}
                    title={!row.attendanceReady ? "Davamiyyət məlumatı tamamlanmayıb" : undefined}
                    onClick={() => guard(() => ops.createEvent({
                      employeeId: row.employee.id,
                      eventType: "payroll",
                      status: "approved",
                      startDate: `${period}-01`,
                      amount: row.net,
                      payload: { period, ruleVersion: 'hr-domain-2026-v2', gross: row.gross, incomeTax: row.incomeTax, social: row.socialEmployee, net: row.net,
                        calculation: row.calculation, inputs: { baseSalary: row.employee.salary, workDays: norm, workedDays: row.workedDays } },
                    }))}
                  >{row.attendanceReady ? 'Bağla' : 'Davamiyyət yoxdur'}</Button>,
            ])}
          />
        </>
      )}
    </div>
  );
}

function StatusChip({ status }) {
  const labels = { draft: "Gözləyir", approved: "Təsdiqləndi", rejected: "İmtina", paid: "Ödənilib" };
  const tone = status === 'approved' ? 'success' : status === 'rejected' ? 'danger' : 'warning';
  return <Badge tone={tone}>{labels[status] || status}</Badge>;
}

/** @param {{ label: string, value: import('react').ReactNode, tone?: string }} props */
function Total({ label, value, tone }) {
  return (
    <div className={"ui-stat-card"}>
      <span className="u-font-size-12px u-color-text_secondary">{label}</span>
      <strong className={['ui-small-value','amount-due'].filter(Boolean).join(' ')}>{value}</strong>
    </div>
  );
}

function Field({ label, hint, children }) {
  return <label className={"ui-field"}><span className={"ui-stat-label"}>{label}</span>{children}<small className={"ui-help-text"}>{hint}</small></label>;
}

function SectionTitle({ title, subtitle }) {
  return <div className={"ui-toolbar"}><div><strong>{title}</strong><span>{subtitle}</span></div></div>;
}

function Table({ columns, rows }) {
  return <DataTable columns={columns.map((label, key) => ({ key, label }))} rows={rows} emptyText="Qeyd yoxdur" />;
}
