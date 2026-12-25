import HrOperationsPanel from "../modules/hr/HrOperationsPanel.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { useHrOperations } from "../shared/hooks/useHrOperations.js";
import { toLocalIsoDate } from "../services/date.js";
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
  Tabs,
} from "../shared/ui/primitives.tsx";
import { Building2, Pencil, Plus, Search, Trash2, TrendingUp, UserCog, Users, Wallet } from "lucide-react";
import { money, percent } from "../services/format.js";
import { foldSearchText } from "../shared/lib/searchText.ts";
import { total } from "../shared/utils/aggregate.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePageQuery } from '../shared/hooks/usePageQuery.jsx';
import { getEmployeeKey } from "../shared/lib/appDomain.jsx";
import { averageKpi as averageEmployeeKpi, hasKpi } from "../shared/lib/hrDomain.ts";
import { HrEmployeePlatform, HrLeavePlatform, HrRecruitmentPlatform, HrStructureBuilder, HrStructureTree, buildHrActivity, buildHrEmployeeRecords, buildHrLeaveRows, buildHrPlanningRows, buildHrRecruitmentRows, buildHrStructure, getEmployeeLevel, getEmployeeManagerName, hrPlatformTabLabels, hrPlatformTabs, isHrLeadershipLevel } from "../shared/lib/appDomain.jsx";
export default function HrPage({
  employees,
  allEmployees = employees,
  departments = [],
  leaveRequests = [],
  vacancies = [],
  onUpdateEmployeeStructure,
  onEditEmployee,
  onDeleteEmployee,
  onCreateDepartment,
  onCreateVacancy,
  onUpdateLeaveStatus,
  onUpdateEmployeeDocuments,
}) {
  // One read of the daily HR records (employee_events) feeds both the employee profiles and the
  // İş vaxtı / Məzuniyyət / Əmək haqqı tabs. The month is taken at render time, so it follows the calendar.
  const { activeTenantId } = useAuth();
  const ops = useHrOperations(activeTenantId);
  const hrPeriod = toLocalIsoDate().slice(0, 7);
  const hrActivity = useMemo(() => buildHrActivity({
    employees: ops.employees,
    attendance: ops.byType.attendance,
    leave: ops.byType.leave,
    payroll: ops.byType.payroll,
    period: hrPeriod,
  }), [ops.employees, ops.byType, hrPeriod]);
  const structure = useMemo(() => buildHrStructure(allEmployees, departments), [allEmployees, departments]);
  const [pageQuery, setPageQuery] = usePageQuery({ tab: 'Komanda', q: '', department: 'Hamısı', status: 'Hamısı' });
  const hrView = hrPlatformTabs.includes(pageQuery.tab) ? pageQuery.tab : 'Komanda';
  const setHrView = tab => setPageQuery({ tab });
  // The daily-records read is shared by the whole page, so re-read it when an operations tab is opened (each tab
  // used to mount its own fresh reader) and shortly after employee cards change (new people, salary edits), so
  // payroll is never closed from a salary read before the edit.
  const refreshOps = ops.refresh;
  const opsTabOpen = hrView === "İş vaxtı" || hrView === "Məzuniyyət" || hrView === "Payroll";
  const lastHrView = useRef(hrView);
  useEffect(() => {
    if (lastHrView.current === hrView) return;
    lastHrView.current = hrView;
    if (opsTabOpen) refreshOps();
  }, [hrView, opsTabOpen, refreshOps]);
  const employeeSignature = allEmployees.map((employee) => `${getEmployeeKey(employee)}:${employee.name}:${employee.salary}:${employee.department}`).join("|");
  const lastEmployeeSignature = useRef(employeeSignature);
  useEffect(() => {
    if (lastEmployeeSignature.current === employeeSignature) return undefined;
    lastEmployeeSignature.current = employeeSignature;
    // Card changes reach the employees table on the next collection flush; give it a moment.
    const timer = setTimeout(() => refreshOps(), 1500);
    return () => clearTimeout(timer);
  }, [employeeSignature, refreshOps]);
  const [selectedEmployeeKey, setSelectedEmployeeKey] = useState(allEmployees[0] ? getEmployeeKey(allEmployees[0]) : "");
  const { q: teamQuery, department: teamDepartment, status: teamStatus } = pageQuery;
  const setTeamQuery = q => setPageQuery({ q }, { replace: true });
  const setTeamDepartment = department => setPageQuery({ department }, { replace: true });
  const setTeamStatus = status => setPageQuery({ status }, { replace: true });
  const selectedEmployee =
    allEmployees.find((employee) => getEmployeeKey(employee) === selectedEmployeeKey) || allEmployees[0] || null;
  const departmentCount = structure.length;
  const leaders = allEmployees.filter((employee) => isHrLeadershipLevel(getEmployeeLevel(employee)));
  const averageKpi = averageEmployeeKpi(employees);
  const hrPlanningRows = useMemo(() => buildHrPlanningRows(structure, vacancies), [structure, vacancies]);
  const hrEmployeeRecords = useMemo(() => buildHrEmployeeRecords(allEmployees, leaveRequests, hrActivity), [allEmployees, leaveRequests, hrActivity]);
  const teamDepartments = useMemo(
    () => [...new Set(hrEmployeeRecords.map((record) => record.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, "az")),
    [hrEmployeeRecords],
  );
  const visibleHrEmployeeRecords = useMemo(() => {
    const query = foldSearchText(teamQuery);
    return hrEmployeeRecords.filter((record) => {
      const matchesQuery = !query || [record.name, record.position, record.department, record.managerName]
        .some((value) => foldSearchText(value).includes(query));
      const matchesDepartment = teamDepartment === "Hamısı" || record.department === teamDepartment;
      const matchesStatus = teamStatus === "Hamısı" || record.hrStatus === teamStatus;
      return matchesQuery && matchesDepartment && matchesStatus;
    });
  }, [hrEmployeeRecords, teamDepartment, teamQuery, teamStatus]);
  const visibleEmployeeKeys = useMemo(
    () => new Set(visibleHrEmployeeRecords.map((record) => record.employeeKey)),
    [visibleHrEmployeeRecords],
  );
  const visibleRegistryEmployees = employees.filter((employee) => visibleEmployeeKeys.has(getEmployeeKey(employee)));
  const selectedHrRecord =
    visibleHrEmployeeRecords.find((record) => record.employeeKey === selectedEmployeeKey) || visibleHrEmployeeRecords[0] || null;
  const legacyLeaveRows = useMemo(() => buildHrLeaveRows(hrEmployeeRecords, leaveRequests), [hrEmployeeRecords, leaveRequests]);
  const recruitmentRows = useMemo(() => buildHrRecruitmentRows(vacancies), [vacancies]);
  const vacancyCount = recruitmentRows.filter((row) => !["Bağlanıb", "Ləğv edilib"].includes(String(row.status || ""))).length;
  const pendingLeaveCount = legacyLeaveRows.filter((row) => row.status === "Təsdiq gözləyir").length
    + ops.byType.leave.filter((row) => row.status === "draft").length;
  const monthPayroll = ops.byType.payroll.filter((row) => row.payload?.period === hrPeriod);
  const paidPayrollCount = monthPayroll.filter((row) => row.status === "paid").length;
  const documentRiskCount = hrEmployeeRecords.filter((row) => row.missingDocumentCount > 0).length;

  return (
    <div className="stack">
      <section className="metric-grid four">
        <MetricCard label="Ümumi əməkdaş" value={employees.length} icon={Users} tone="primary" />
        <MetricCard label="Aylıq maaş fondu" value={money(total(employees, "salary"))} icon={Wallet} tone="success" />
        <MetricCard
          label="Orta KPI"
          value={percent(averageKpi)}
          icon={TrendingUp}
          tone="info"
        />
        <MetricCard label="Struktur şöbələri" value={departmentCount} trend={`${leaders.length} rəhbər rol`} icon={Building2} tone="warning" />
      </section>

      <Panel className="hr-platform-panel">
        <PanelHeader
          title="HR Platform"
          subtitle="Əməkdaş 360, iş vaxtı, məzuniyyət, əmək haqqı və işə qəbul"
          icon={UserCog}
        />
        <div className="hr-platform-toolbar">
          <Tabs items={hrPlatformTabs.map(tab => [tab, hrPlatformTabLabels[tab] || tab])} value={hrView} onChange={setHrView} />
          <div className="hr-platform-kpis">
            <span>{pendingLeaveCount} məzuniyyət təsdiqdə</span>
            <span>Bu ay əmək haqqı: {paidPayrollCount}/{ops.employees.length} ödənildi</span>
            <span>{documentRiskCount} sənəd açığı</span>
            <span>{vacancyCount} vakansiya</span>
          </div>
        </div>
        {hrView === "Komanda" && (
          <div className="hr-team-workspace">
            <div className="hr-team-controls">
              <label className="hr-team-search">
                <Search size={16} />
                <Input value={teamQuery} onChange={(event) => setTeamQuery(event.target.value)} placeholder="Əməkdaş, vəzifə və ya rəhbər axtar…" />
              </label>
              <Select value={teamDepartment} onChange={(event) => setTeamDepartment(event.target.value)}>
                <option>Hamısı</option>
                {teamDepartments.map((department) => <option key={department}>{department}</option>)}
              </Select>
              <Select value={teamStatus} onChange={(event) => setTeamStatus(event.target.value)}>
                <option>Hamısı</option>
                <option>Stabil</option>
                <option>Məlumat gözləyir</option>
              </Select>
              <strong>{visibleHrEmployeeRecords.length} əməkdaş</strong>
            </div>
            <HrEmployeePlatform
              records={visibleHrEmployeeRecords}
              selectedRecord={selectedHrRecord}
              onSelect={setSelectedEmployeeKey}
              onEdit={onEditEmployee}
              onDelete={onDeleteEmployee}
              onUpdateDocuments={onUpdateEmployeeDocuments}
            />
          </div>
        )}
        {hrView === "Məzuniyyət" && <HrLeavePlatform rows={legacyLeaveRows} onUpdateStatus={onUpdateLeaveStatus} />}
        {hrView === "Recruitment" && <HrRecruitmentPlatform rows={recruitmentRows} onCreate={onCreateVacancy} />}
      </Panel>

      {hrView === "İş vaxtı" && <HrOperationsPanel ops={ops} controlledTab="attendance" />}
      {hrView === "Məzuniyyət" && <HrOperationsPanel ops={ops} controlledTab="leave" />}
      {hrView === "Payroll" && <HrOperationsPanel ops={ops} controlledTab="payroll" />}

      {hrView === "Recruitment" && <Panel className="hr-planning-panel">
        <PanelHeader
          title="Şöbələr üzrə say və maaş fondu"
          subtitle="İşçi sayı, rəhbərlər, aylıq maaş fondu və açıq vakansiyalar"
          icon={UserCog}
        />
        <DataTable tableClassName="adaptive-table"
          columns={["Şöbə", "İşçi sayı", "Rəhbər", "Orta KPI", "Aylıq maaş fondu", "Açıq vakansiya"]}
          rows={hrPlanningRows.map((row) => [
            <strong>{row.department}</strong>,
            row.headcount,
            row.leaders,
            `${row.avgKpi}%`,
            money(row.salaryFund),
            row.openVacancies,
          ])}
        />
      </Panel>}

      {hrView === "Komanda" && <section className="hr-structure-layout">
        <Panel className="hr-builder-panel">
          <PanelHeader title="Struktur qurucusu" subtitle="Əməkdaşı seçin, rəhbər və şöbə əlaqəsini təyin edin" icon={UserCog} />
          {selectedEmployee ? (
            <HrStructureBuilder
              key={getEmployeeKey(selectedEmployee)}
              employees={allEmployees}
              departments={departments}
              selectedEmployee={selectedEmployee}
              onSelectEmployee={setSelectedEmployeeKey}
              onUpdate={onUpdateEmployeeStructure}
            />
          ) : (
            <EmptyState title="Struktur üçün əməkdaş yoxdur" />
          )}
        </Panel>

        <Panel className="hr-tree-panel">
          <PanelHeader title="Struktur ağacı" subtitle="Şöbə, rəhbər və komanda xətti" icon={Building2} />
          <div className="hr-structure-actions">
            <Button variant="secondary"  onClick={onCreateDepartment}><Plus size={16} /> Şöbə əlavə et</Button>
          </div>
          <HrStructureTree structure={structure} employees={allEmployees} onSelectEmployee={setSelectedEmployeeKey} />
        </Panel>
      </section>}

      {hrView === "Komanda" && <Panel className="hr-employee-registry-panel">
        <PanelHeader title={`Əməkdaşlar (${visibleRegistryEmployees.length})`} subtitle="Vəzifə, şöbə, maaş və KPI" />
        <DataTable tableClassName="adaptive-table"
          columns={["Əməkdaş", "Vəzifə", "Şöbə", "Rəhbər", "Səviyyə", "Maaş", "KPI", ""]}
          rows={visibleRegistryEmployees.map((employee) => [
            <AvatarLine initials={employee.initials} title={employee.name} />,
            employee.position,
            employee.department,
            getEmployeeManagerName(employee, allEmployees) || "Birbaşa",
            <StatusBadge status={getEmployeeLevel(employee)} />,
            money(employee.salary),
            hasKpi(employee) ? <ProgressRow label={`${employee.kpi}%`} value={employee.kpi} compact /> : <span className="ui-help-text">Tətbiq olunmur</span>,
            <div className="hr-row-actions">
              <Button variant="ghost" className="icon-btn hr-row-edit" title="Əməkdaşı redaktə et" aria-label={`${employee.name} əməkdaşını redaktə et`} onClick={() => onEditEmployee(employee)}><Pencil size={16} /></Button>
              <Button variant="ghost" className="icon-btn hr-row-delete" title="Əməkdaşı sil" aria-label={`${employee.name} əməkdaşını sil`} onClick={() => onDeleteEmployee(employee)}><Trash2 size={16} /></Button>
            </div>,
          ])}
        />
        <div className="hr-mobile-employee-list">
          {visibleRegistryEmployees.map((employee) => (
            <div className="hr-mobile-employee-card" key={getEmployeeKey(employee)}>
              <div className="hr-mobile-employee-head">
                <AvatarLine initials={employee.initials} title={employee.name} subtitle={employee.position} />
                <div className="hr-row-actions">
                  <Button variant="ghost" className="icon-btn hr-row-edit" title="Əməkdaşı redaktə et" aria-label={`${employee.name} əməkdaşını redaktə et`} onClick={() => onEditEmployee(employee)}><Pencil size={16} /></Button>
                  <Button variant="ghost" className="icon-btn hr-row-delete" title="Əməkdaşı sil" aria-label={`${employee.name} əməkdaşını sil`} onClick={() => onDeleteEmployee(employee)}><Trash2 size={16} /></Button>
                </div>
              </div>
              <div className="hr-mobile-employee-meta">
                <span>{employee.department}</span>
                <span>{getEmployeeManagerName(employee, allEmployees) || "Birbaşa"}</span>
                <span>{money(employee.salary)}</span>
              </div>
              {hasKpi(employee) && <ProgressRow label={`${employee.kpi}% KPI`} value={employee.kpi} compact />}
              <StatusBadge status={getEmployeeLevel(employee)} />
            </div>
          ))}
        </div>
      </Panel>}
    </div>
  );
}

