// HR domen məntiqi: əməkdaş qeydləri (bonus, payroll vergisi 2026, sənəd sağlamlığı, məzuniyyət balansı), rəhbər/səviyyə
// təyini, şöbə strukturu və ağacı, tabeçilik meşəsi, planlama, davamiyyət, məzuniyyət, payroll və recruitment sətirləri.
// appDomainHr.jsx bu modulu köhnə idxallar üçün yenidən ixrac edir və yalnız HR React komponentlərini saxlayır.
import { normalize } from "../../services/format.js";
import { total } from "../utils/aggregate.js";
import { currentBusinessDate } from "./businessDate.ts";
import { workingDaysInMonth } from "./workCalendar.ts";

type Row = Record<string, any>;

export interface LeaveUsage {
  approved: number;
  pending: number;
}

export interface PayrollTax {
  gross: number;
  incomeTax: number;
  employeeSocial: number;
  employeeUnemployment: number;
  employeeMedical: number;
  totalDeductions: number;
  net: number;
  employerSocial: number;
  employerUnemployment: number;
  employerMedical: number;
  employerCost: number;
}

export interface HrDocumentRow {
  key: string;
  title: string;
  threshold: number;
  complete: boolean;
  status: string;
  progress: number;
}

const roundMoney = (value: number) => Math.round(Number(value || 0) * 100) / 100;

/**
 * KPI rows per employee, with the seller bonuses they earned. Orders are counted once per sale (bonus rows are
 * one per payment), bonuses keep their cents like the Bonuslar page, and a seller with bonuses but no HR card
 * still gets a row: leaving them out made the KPI payout fund smaller than the bonuses owed.
 */
// An empty KPI on the card means KPI does not apply to that person (founders, treasurer...). Such people are left
// out of KPI averages and shown as "KPI tətbiq olunmur" instead of 0% "Hədəfdən aşağı".
export function hasKpi(employee: Row = {}): boolean {
  return employee.kpi !== null && employee.kpi !== undefined && employee.kpi !== "" && Number.isFinite(Number(employee.kpi));
}

export function averageKpi(employees: Row[] = []): number {
  const rated = employees.filter(hasKpi);
  return rated.length ? rated.reduce((sum, employee) => sum + Number(employee.kpi), 0) / rated.length : 0;
}

export function buildKpiEmployeeScoreRows(employees: Row[] = [], salesBonuses: Row[] = []): Row[] {
  const bonusBySeller = salesBonuses.reduce((map: Map<string, { name: string; orders: Set<string>; paid: number; bonus: number }>, row) => {
    const key = normalize(row.seller);
    if (!key) return map;
    const current = map.get(key) || { name: String(row.seller), orders: new Set<string>(), paid: 0, bonus: 0 };
    current.orders.add(String(row.orderId ?? row.id));
    current.paid += Number(row.paid || 0);
    current.bonus += Number(row.bonusAmount || 0);
    map.set(key, current);
    return map;
  }, new Map());

  const employeeRows = buildHrEmployeeRecords(employees).map((employee) => {
    const key = normalize(employee.name);
    const sellerBonus = bonusBySeller.get(key);
    bonusBySeller.delete(key);
    const performanceBonus = Number(employee.bonus || 0);
    const salesBonus = roundMoney(sellerBonus?.bonus || 0);
    const payoutAmount = roundMoney(performanceBonus + salesBonus);

    return {
      ...employee,
      kpi: hasKpi(employee) ? Number(employee.kpi) : null,
      salesOrders: sellerBonus?.orders.size || 0,
      salesPaid: roundMoney(sellerBonus?.paid || 0),
      salesBonus,
      performanceBonus,
      payoutAmount,
      payoutStatus: payoutAmount > 0 ? "Ödənişə hazır" : !hasKpi(employee) ? "KPI tətbiq olunmur" : Number(employee.kpi) < 95 ? "Hədəfdən aşağı" : "İzləmə",
    };
  });
  const sellersWithoutCard = [...bonusBySeller.values()].map((seller) => ({
    id: `seller:${seller.name}`,
    employeeKey: `seller:${seller.name}`,
    name: seller.name,
    initials: seller.name.slice(0, 2).toUpperCase(),
    department: "HR kartı yoxdur",
    position: "Satıcı",
    kpi: null,
    salesOrders: seller.orders.size,
    salesPaid: roundMoney(seller.paid),
    salesBonus: roundMoney(seller.bonus),
    performanceBonus: 0,
    payoutAmount: roundMoney(seller.bonus),
    payoutStatus: "HR kartı yoxdur",
  }));
  return [...employeeRows, ...sellersWithoutCard];
}

export function getKpiPeriodKey(date: unknown = currentBusinessDate): string {
  return String(date || currentBusinessDate).slice(0, 7);
}

// `activity` (modules/hr/hrActivity.ts) carries what the daily HR records say for the current month. When it is
// given, attendance, leave use and the payroll status come from those records instead of fields typed on the card.
export function buildHrEmployeeRecords(employees: Row[], leaveRequests: Row[] = [], activity: Map<string, Row> | null = null): Row[] {
  const leaveUsage = buildHrLeaveUsageMap(leaveRequests);
  return employees.map((employee) => {
    const recorded = activity ? activity.get(getEmployeeKey(employee)) || activity.get(String(employee.id || "")) || null : null;
    const salary = Number(employee.salary || 0);
    const kpi = Number(employee.kpi || 0);
    const bonus = kpi >= 105 ? Math.round(salary * 0.14) : kpi >= 95 ? Math.round(salary * 0.07) : 0;
    const payrollTax = calculatePayrollTax2026(salary + bonus);
    const tax = payrollTax.incomeTax;
    const social = payrollTax.employeeSocial + payrollTax.employeeUnemployment + payrollTax.employeeMedical;
    const netSalary = payrollTax.net;
    const documentReviewRequired = Boolean(employee.documentReviewRequired || employee.hrStatus === "Məlumat gözləyir");
    const documentsComplete = documentReviewRequired ? Number(employee.documentsComplete || 0) : 100;
    const attendanceRate = activity ? Number(recorded?.attendanceRate || 0) : Number(employee.attendanceRate || 0);
    const lateDays = Number(employee.lateDays || 0);
    const employeeKey = getEmployeeKey(employee);
    const leave = leaveUsage.get(employeeKey) || leaveUsage.get(employee.name) || { approved: 0, pending: 0 };
    const baseLeaveBalance = Number(employee.leaveBalance || 0);
    const approvedLeave = Number(leave.approved || 0) + Number(recorded?.approvedLeaveDays || 0);
    const usedLeave = Number(employee.usedLeave || 0) + approvedLeave;
    const leaveBalance = Math.max(0, baseLeaveBalance - approvedLeave);
    const documentHealth = getHrDocumentHealth({ ...employee, documentsComplete });
    const payrollStatus = activity
      ? recorded?.payrollStatus || "Hesablanmayıb"
      : employee.payrollPaidAt
        ? "Ödənildi"
        : documentHealth.missingCount > 0
          ? "Sənəd gözləyir"
          : employee.payrollStatus || "Hesablama hazırdır";

    return {
      ...employee,
      employeeKey,
      level: getEmployeeLevel(employee),
      managerName: getEmployeeManagerName(employee, employees),
      hireDate: employee.hireDate || "",
      workMode: employee.workMode || "Təyin edilməyib",
      shift: employee.shift || "Təyin edilməyib",
      employmentType: employee.employmentType || "Təyin edilməyib",
      leaveBalance,
      leaveBaseBalance: baseLeaveBalance,
      usedLeave,
      pendingLeaveDays: Number(leave.pending || 0) + Number(recorded?.pendingLeaveDays || 0),
      attendanceRate,
      lateDays,
      documentsComplete,
      documentRows: documentHealth.documents,
      documentStatus: documentHealth.status,
      missingDocumentCount: documentHealth.missingCount,
      skills: Array.isArray(employee.skills) ? employee.skills : [],
      nextReview: employee.nextReview || "",
      bonus,
      tax,
      social,
      employerSocial: payrollTax.employerSocial,
      employerUnemployment: payrollTax.employerUnemployment,
      employerCost: payrollTax.employerCost,
      netSalary: recorded?.payrollNet != null ? Number(recorded.payrollNet) : netSalary,
      payrollStatus,
      payrollPeriod: activity ? recorded?.period || "" : employee.payrollPeriod || baseFinanceDate.slice(0, 7),
      payrollPaidAt: activity ? recorded?.payrollPaidAt || "" : employee.payrollPaidAt || "",
      hrStatus: employee.hrStatus || "Stabil",
    };
  });
}

export function buildHrLeaveUsageMap(leaveRequests: Row[] = []): Map<string, LeaveUsage> {
  return leaveRequests.reduce((map: Map<string, LeaveUsage>, request) => {
    const key = request.employeeId || request.employeeName;
    if (!key) return map;
    const current = map.get(key) || { approved: 0, pending: 0 };
    if (request.status === "Təsdiq edildi") current.approved += Number(request.days || 0);
    if (request.status === "Təsdiq gözləyir") current.pending += Number(request.days || 0);
    map.set(key, current);
    if (request.employeeName && request.employeeName !== key) {
      const byName = map.get(request.employeeName) || { approved: 0, pending: 0 };
      if (request.status === "Təsdiq edildi") byName.approved += Number(request.days || 0);
      if (request.status === "Təsdiq gözləyir") byName.pending += Number(request.days || 0);
      map.set(request.employeeName, byName);
    }
    return map;
  }, new Map());
}

// Payroll amounts are kept in qəpik (0.01 ₼); EPSILON keeps 12.505 from rounding down to 12.50.
const toQepik = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function calculatePayrollTax2026(grossValue: unknown): PayrollTax {
  const amount = Number(grossValue ?? 0);
  if (!Number.isFinite(amount)) throw new Error('Invalid payroll amount');
  const gross = Math.max(0, toQepik(amount));
  const incomeTax = toQepik(
    gross <= 2500
      ? Math.max(0, (gross - 200) * 0.03)
      : gross <= 8000
        ? 75 + (gross - 2500) * 0.1
        : 625 + (gross - 8000) * 0.14);
  const employeeSocial = toQepik(gross <= 200 ? gross * 0.03 : 6 + (gross - 200) * 0.1);
  const employerSocial = toQepik(
    gross <= 200
      ? gross * 0.22
      : gross <= 8000
        ? 44 + (gross - 200) * 0.15
        : 44 + 7800 * 0.15 + (gross - 8000) * 0.11);
  const employeeUnemployment = toQepik(gross * 0.005);
  const employerUnemployment = toQepik(gross * 0.005);
  // Mandatory health insurance (icbari tibbi sığorta), paid by the employee and the employer alike:
  // 2% of the part up to 8000 ₼ and 0.5% of the part above.
  const medical = toQepik(gross <= 8000 ? gross * 0.02 : 160 + (gross - 8000) * 0.005);
  const employeeMedical = medical;
  const employerMedical = medical;
  const totalDeductions = toQepik(incomeTax + employeeSocial + employeeUnemployment + employeeMedical);

  return {
    gross,
    incomeTax,
    employeeSocial,
    employeeUnemployment,
    employeeMedical,
    totalDeductions,
    net: Math.max(0, toQepik(gross - totalDeductions)),
    employerSocial,
    employerUnemployment,
    employerMedical,
    employerCost: toQepik(gross + employerSocial + employerUnemployment + employerMedical),
  };
}

export function getEmployeeKey(employee: Row = {}): string {
  return employee.id || `EMP-${normalize(employee.name)}`;
}

export function getHrDocumentHealth(record: Row = {}): { documents: HrDocumentRow[]; missingCount: number; status: string } {
  const documents = getHrDocumentRows(record);
  const missing = documents.filter((document) => !document.complete);
  return {
    documents,
    missingCount: missing.length,
    status:
      missing.length === 0
        ? "Tamam"
        : missing.some((document) => document.status === "Yenilənməlidir")
          ? "Yenilənməlidir"
          : "Təsdiq gözləyir",
  };
}

export function getEmployeeLevel(employee: Row): string {
  if (employee.level) return employee.level;

  const position = normalize(employee.position);
  if (position.includes("direktor")) return "Rəhbərlik";
  if (position.includes("baş") || position.includes("rəhbər")) return "Şöbə rəhbəri";
  return "Komanda üzvü";
}

export function getEmployeeManagerName(employee: Row, employees: Row[]): string {
  const savedManager = getEmployeeManager(employee, employees);
  if (savedManager) return savedManager.name;
  if (employee.managerName !== undefined) return employee.managerName;

  const position = normalize(employee.position);
  if (position.includes("direktor") || position.includes("baş") || position.includes("rəhbər")) return "";

  const departmentLead = employees.find((item) => {
    if (item.name === employee.name || item.department !== employee.department) return false;
    const leadPosition = normalize(item.position);
    return leadPosition.includes("baş") || leadPosition.includes("rəhbər");
  });

  return departmentLead?.name || "";
}

export const baseFinanceDate: string = currentBusinessDate;

export function getEmployeeManager(employee: Row, employees: Row[] = []): Row | null {
  const employeeKey = getEmployeeKey(employee);
  const byId = employee.managerId
    ? employees.find((item) => getEmployeeKey(item) === employee.managerId)
    : null;
  if (byId && getEmployeeKey(byId) !== employeeKey) return byId;

  const byName = employee.managerName
    ? employees.find((item) => item.name === employee.managerName && getEmployeeKey(item) !== employeeKey)
    : null;
  return byName || null;
}

export function getHrDocumentRows(employee: Row = {}): HrDocumentRow[] {
  const score = Math.max(0, Math.min(100, Number(employee.documentsComplete || 0)));
  const rows = [
    { key: "identity", title: "Şəxsiyyət/FİN", threshold: 25 },
    { key: "contract", title: "Əmək müqaviləsi", threshold: 60 },
    { key: "job", title: "Vəzifə təlimatı", threshold: 80 },
    { key: "policy", title: "NDA / daxili qaydalar", threshold: 100 },
  ];

  return rows.map((row) => {
    const complete = score >= row.threshold;
    const critical = !complete && row.threshold <= 60;
    return {
      ...row,
      complete,
      status: complete ? "Tamam" : critical ? "Yenilənməlidir" : "Təsdiq gözləyir",
      progress: Math.min(100, Math.round((score / row.threshold) * 100)),
    };
  });
}

export function buildHrStructure(employees: Row[], departmentRecords: Row[] = []): Row[] {
  const normalizedEmployees = employees.map((employee): Row => ({
    ...employee,
    managerName: getEmployeeManagerName(employee, employees),
    level: getEmployeeLevel(employee),
  }));
  const departmentNames = [...new Set(normalizedEmployees.map((employee) => employee.department || "Şöbəsiz"))].sort((a, b) =>
    a.localeCompare(b, "az"),
  );

  const structures = departmentNames.map((department) => {
    const departmentRows = normalizedEmployees.filter((employee) => (employee.department || "Şöbəsiz") === department);
    const departmentNames = new Set(departmentRows.map((employee) => employee.name));
    const byManager = new Map<string, Row[]>();

    departmentRows.forEach((employee) => {
      const manager = departmentNames.has(employee.managerName) ? employee.managerName : "";
      const children = byManager.get(manager) || [];
      children.push(employee);
      byManager.set(manager, children);
    });

    const buildNode = (employee: Row, visited = new Set<string>()): Row => {
      if (visited.has(employee.name)) {
        return { ...employee, children: [] };
      }
      const nextVisited = new Set(visited);
      nextVisited.add(employee.name);
      const children = (byManager.get(employee.name) || [])
        .filter((child) => child.name !== employee.name)
        .sort((a, b) => a.name.localeCompare(b.name, "az"))
        .map((child) => buildNode(child, nextVisited));

      return { ...employee, children };
    };

    return {
      department,
      parentDepartment: departmentRows.map((employee) => getDepartmentParentName(employee)).find(Boolean) || "",
      leadCount: departmentRows.filter((employee) => isHrLeadershipLevel(employee.level)).length,
      salary: total(departmentRows, "salary"),
      avgKpi: Math.round(averageKpi(departmentRows)),
      roots: (byManager.get("") || []).sort((a, b) => a.name.localeCompare(b.name, "az")).map((employee) => buildNode(employee)),
      count: departmentRows.length,
    };
  });

  const structuresByDepartment = new Map<string, Row>(structures.map((department) => [department.department, department]));
  departmentRecords.forEach((record) => {
    const department = String(record.name || "").trim();
    if (!department) return;

    const existing = structuresByDepartment.get(department);
    if (existing) {
      existing.parentDepartment = String(record.parentDepartment || existing.parentDepartment || "").trim();
      return;
    }

    structuresByDepartment.set(department, {
      department,
      parentDepartment: String(record.parentDepartment || "").trim(),
      leadCount: 0,
      salary: 0,
      avgKpi: 0,
      roots: [],
      count: 0,
    });
  });

  return [...structuresByDepartment.values()].sort((left, right) => left.department.localeCompare(right.department, "az"));
}

export function isHrLeadershipLevel(level: unknown): boolean {
  const text = normalize(level);
  return text.includes("rəhb") || text.includes("lider") || text.includes("direktor");
}

// Department figures only. The page used to add its own advice here (open a vacancy when a department had
// fewer than two people or KPI under 90, an 8% salary forecast, rotating made-up roles); none of it came from data.
export function buildHrPlanningRows(structure: Row[], vacancies: Row[] = []): Row[] {
  return structure.map((department) => ({
    department: department.department,
    headcount: department.count,
    leaders: department.leadCount,
    avgKpi: department.avgKpi,
    salaryFund: Number(department.salary || 0),
    openVacancies: vacancies.filter((vacancy) => vacancy.department === department.department
      && !["Bağlanıb", "Ləğv edilib"].includes(String(vacancy.status || ""))).length,
  }));
}

export function buildHrLeaveRows(records: Row[], leaveRequests: Row[] = []): Row[] {
  const recordByKey = new Map<string, Row>(records.map((record) => [getEmployeeKey(record), record]));
  return leaveRequests.map((request) => {
    const employee = recordByKey.get(request.employeeId) || records.find((record) => record.name === request.employeeName);
    return {
      id: request.id,
      employee: employee?.name || request.employeeName || "Əməkdaş silinib",
      department: employee?.department || request.department || "—",
      type: request.type,
      from: request.from,
      to: request.to,
      days: Number(request.days || 0),
      balance: Math.max(0, Number(employee?.leaveBalance || 0)),
      pendingDays: Number(employee?.pendingLeaveDays || 0),
      approver: request.approver || employee?.managerName || "HR",
      status: request.status || "Təsdiq gözləyir",
      decidedAt: request.decidedAt || "",
    };
  });
}

// Only vacancies someone created; departments are no longer given invented "planned" vacancies.
export function buildHrRecruitmentRows(vacancies: Row[] = []): Row[] {
  return vacancies.map((vacancy): Row => ({
    ...vacancy,
    candidates: Number(vacancy.candidates || 0),
    stage: vacancy.stage || "Namizəd gözlənilir",
    status: vacancy.status || "Aktiv vakansiya",
  }));
}

export const hrPlatformTabs = ["Komanda", "İş vaxtı", "Məzuniyyət", "Payroll", "Recruitment"];
// Tab keys stay in the URL (?tab=Payroll); this is what the page shows.
export const hrPlatformTabLabels: Record<string, string> = { Payroll: "Əmək haqqı", Recruitment: "İşə qəbul" };

export function buildHrDepartmentTree(structure: Row[] = []): Row[] {
  const nodes = new Map<string, Row>();
  const ensureNode = (department: string, parentDepartment = "", source: Row | null = null) => {
    if (!department) return null;
    const current = nodes.get(department) || {
      id: department,
      department,
      parentDepartment,
      children: [],
      isVirtual: !source,
      count: 0,
      leadCount: 0,
      salary: 0,
      avgKpi: 0,
    };
    if (source) {
      Object.assign(current, {
        ...source,
        id: department,
        parentDepartment: source.parentDepartment || parentDepartment,
        children: current.children || [],
        isVirtual: false,
      });
    }
    nodes.set(department, current);
    return current;
  };

  structure.forEach((department) => {
    const parentDepartment = department.parentDepartment || "";
    ensureNode(department.department, parentDepartment, department);
    if (parentDepartment) ensureNode(parentDepartment);
  });

  const roots: Row[] = [];
  nodes.forEach((node) => {
    node.children = [];
  });
  nodes.forEach((node) => {
    const parent = node.parentDepartment && nodes.get(node.parentDepartment);
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  });
  const sortNodes = (items: Row[]): Row[] => items
    .sort((a, b) => a.department.localeCompare(b.department, "az"))
    .map((node) => ({ ...node, children: sortNodes(node.children) }));
  return sortNodes(roots);
}

export function getHrDepartmentIds(nodes: Row[] = [], ids: string[] = []): string[] {
  nodes.forEach((node) => {
    ids.push(node.id);
    getHrDepartmentIds(node.children, ids);
  });
  return ids;
}

export function getHrDepartmentScope(departmentTree: Row[], selectedDepartment: string | null | undefined): Set<string> | null {
  if (!selectedDepartment || selectedDepartment === "all") return null;
  const collect = (nodes: Row[]): Set<string> | null => {
    for (const node of nodes) {
      if (node.id === selectedDepartment) {
        const names = new Set<string>();
        const visit = (current: Row) => {
          names.add(current.department);
          current.children.forEach(visit);
        };
        visit(node);
        return names;
      }
      const nested = collect(node.children);
      if (nested) return nested;
    }
    return null;
  };
  return collect(departmentTree) || new Set([selectedDepartment]);
}

export function buildHrReportingForest(employees: Row[] = [], departmentScope: Set<string> | null = null): Row[] {
  const normalizedEmployees = employees.map((employee): Row => ({
    ...employee,
    employeeKey: getEmployeeKey(employee),
    manager: getEmployeeManager(employee, employees),
    managerName: getEmployeeManagerName(employee, employees),
    level: getEmployeeLevel(employee),
  }));
  const rowsByKey = new Map(normalizedEmployees.map((employee) => [employee.employeeKey, employee]));
  const childrenByManager = new Map<string, Row[]>();
  normalizedEmployees.forEach((employee) => {
    const managerKey = employee.manager ? getEmployeeKey(employee.manager) : "";
    const children = childrenByManager.get(managerKey) || [];
    children.push(employee);
    childrenByManager.set(managerKey, children);
  });

  const buildNode = (employee: Row, visited = new Set<string>()): Row | null => {
    if (visited.has(employee.employeeKey)) return { ...employee, children: [] };
    const nextVisited = new Set(visited);
    nextVisited.add(employee.employeeKey);
    const children = (childrenByManager.get(employee.employeeKey) || [])
      .filter((child) => child.employeeKey !== employee.employeeKey)
      .sort((a, b) => a.name.localeCompare(b.name, "az"))
      .map((child) => buildNode(child, nextVisited));
    const isInScope = !departmentScope || departmentScope.has(employee.department);
    if (!isInScope && children.length === 0) return null;
    return { ...employee, children: children.filter(Boolean), isInScope };
  };

  const roots: Row[] = normalizedEmployees
    .filter((employee) => !employee.manager || !rowsByKey.has(getEmployeeKey(employee.manager)))
    .sort((a, b) => a.name.localeCompare(b.name, "az"))
    .map((employee) => buildNode(employee))
    .filter(Boolean) as Row[];

  const nestedKeys = new Set<string>();
  const collectKeys = (node: Row) => {
    nestedKeys.add(node.employeeKey);
    node.children.forEach(collectKeys);
  };
  roots.forEach(collectKeys);
  normalizedEmployees.forEach((employee) => {
    if (!nestedKeys.has(employee.employeeKey)) {
      const node = buildNode(employee);
      if (node) roots.push(node);
    }
  });
  return roots;
}

export function getHrDepartmentLead(department: Row): Row | null {
  const roots: Row[] = department.roots || [];
  return roots.find((employee) => isHrLeadershipLevel(employee.level)) || roots[0] || null;
}

export function getHrDraft(employee: Row | null | undefined, employees: Row[]): Row {
  return {
    department: employee?.department || "",
    departmentParent: employee ? getDepartmentParentName(employee) : "",
    position: employee?.position || "",
    managerName: employee ? getEmployeeManagerName(employee, employees) : "",
    managerId: employee && getEmployeeManager(employee, employees) ? getEmployeeKey(getEmployeeManager(employee, employees)!) : "",
    level: employee ? getEmployeeLevel(employee) : "Komanda üzvü",
  };
}

export function getDepartmentParentName(employee: Row = {}): string {
  if (employee.departmentParent) return employee.departmentParent;
  const parts = String(employee.department || "")
    .split(/\s*(?:\/|>|›)\s*/)
    .filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join(" / ") : "";
}

export const hrLevelOptions = ["Rəhbərlik", "Şöbə rəhbəri", "Komanda lideri", "Komanda üzvü", "Təcrübəçi"];

// ---- Daily HR records (employee_events): attendance, closed payroll lines and per-employee activity ----
// What the daily HR records (employee_events) say about each employee for one month (buildHrActivity).
// The HR page used to show a second, older set of figures typed on the employee card (attendance rate,
// a "paid" flag per employee, leave requests in another table). These come from the same records the
// İş vaxtı / Məzuniyyət / Əmək haqqı tabs write, so the profile and the tabs agree.

// Monthly attendance and salary norm: working days of the five-day week. Non-working holidays and the days off
// they transfer to are excluded (workCalendar.ts); counting them made a full March 2026 (Novruz, Ramazan) look
// like 14 of 22 days (~64%) and cut the salary by the same share.
export function workDaysInMonth(year: number, month: number): number {
  return workingDaysInMonth(year, month);
}
type Attendance = {
  employee_id: string; start_date?: string; status?: string; amount?: number;
  payload?: { hours?: number };
};

// The panel uses an eight-hour day. Overtime is not ordinary salary attendance.
export function attendanceForPeriod(rows: Attendance[], period: string) {
  const days = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (row.status !== 'approved' || !row.start_date?.startsWith(period + '-')) continue;
    const hours = Number(row.payload?.hours ?? row.amount ?? 0);
    if (!Number.isFinite(hours) || hours <= 0) continue;
    const dates = days.get(row.employee_id) || new Map<string, number>();
    dates.set(row.start_date, Math.max(dates.get(row.start_date) || 0, Math.min(8, hours)));
    days.set(row.employee_id, dates);
  }
  return new Map([...days].map(([id, dates]) => {
    const hours = [...dates.values()].reduce((sum, value) => sum + value, 0);
    return [id, { days: hours / 8, hours }];
  }));
}

type Calculation = {
  gross: number; net: number; incomeTax: number; socialEmployee: number;
  unemploymentEmployee: number | null; medicalEmployee: number | null;
  employerCost: number | null; totalDeductions: number;
};
export function closedPayrollSnapshot(posted: {
  amount?: number;
  payload?: { calculation?: Calculation; gross?: number; net?: number; incomeTax?: number; social?: number };
}): Calculation {
  if (posted.payload?.calculation) return posted.payload.calculation;
  // Legacy records lack some deductions and employer costs. Never invent them using today's salary.
  const payload = posted.payload || {};
  const gross = Number(payload.gross ?? 0);
  const net = Number(payload.net ?? posted.amount ?? 0);
  return {
    gross, net, incomeTax: Number(payload.incomeTax ?? 0),
    socialEmployee: Number(payload.social ?? 0),
    unemploymentEmployee: null, medicalEmployee: null, employerCost: null,
    totalDeductions: Math.round((gross - net) * 100) / 100,
  };
}

type HrEvent = {
  id?: string; employee_id: string; event_type?: string; status?: string;
  start_date?: string | null; end_date?: string | null; amount?: number; payload?: Record<string, any> | null;
};
type HrEmployee = { id: string; record_key?: string | null };

export type HrActivity = {
  period: string;
  attendanceDays: number;
  attendanceRate: number;
  approvedLeaveDays: number;
  pendingLeaveDays: number;
  payrollStatus: "Ödənildi" | "Bağlanıb, ödənilməyib" | "Hesablanmayıb";
  payrollNet: number | null;
  payrollPaidAt: string;
};

// Annual leave is what the card's leave balance counts down; unpaid, sick and study leave do not use it.
export const ANNUAL_LEAVE_KIND = "Əmək məzuniyyəti";

export function leaveEventDays(row: HrEvent): number {
  if (!row.start_date) return 0;
  if (!row.end_date) return 1;
  const days = Math.round((new Date(row.end_date).getTime() - new Date(row.start_date).getTime()) / 86400000) + 1;
  return Number.isFinite(days) && days > 0 ? days : 0;
}

export function isAnnualLeave(row: HrEvent): boolean {
  return (row.payload?.kind || ANNUAL_LEAVE_KIND) === ANNUAL_LEAVE_KIND;
}

/**
 * Activity per employee for `period` (YYYY-MM), keyed by employees.id and by record_key, because the
 * employee cards in the app are addressed by record_key while employee_events point at employees.id.
 */
export function buildHrActivity(
  { employees = [], attendance = [], leave = [], payroll = [], period }:
  { employees?: HrEmployee[]; attendance?: HrEvent[]; leave?: HrEvent[]; payroll?: HrEvent[]; period: string },
): Map<string, HrActivity> {
  const [year, month] = period.split("-").map(Number);
  const norm = workDaysInMonth(year, month);
  const attendanceMap = attendanceForPeriod(attendance as unknown as Attendance[], period);
  const year4 = period.slice(0, 4);
  const result = new Map<string, HrActivity>();
  for (const employee of employees) {
    const worked = attendanceMap.get(employee.id) || { days: 0, hours: 0 };
    const ownLeave = leave.filter((row) => row.employee_id === employee.id && isAnnualLeave(row)
      && String(row.start_date || "").startsWith(year4));
    const posted = payroll.find((row) => row.employee_id === employee.id && row.payload?.period === period);
    const activity: HrActivity = {
      period,
      attendanceDays: worked.days,
      attendanceRate: norm ? Math.round((worked.days / norm) * 100) : 0,
      approvedLeaveDays: ownLeave.filter((row) => row.status === "approved").reduce((sum, row) => sum + leaveEventDays(row), 0),
      pendingLeaveDays: ownLeave.filter((row) => row.status === "draft").reduce((sum, row) => sum + leaveEventDays(row), 0),
      payrollStatus: posted?.status === "paid" ? "Ödənildi" : posted ? "Bağlanıb, ödənilməyib" : "Hesablanmayıb",
      payrollNet: posted ? closedPayrollSnapshot(posted as any).net : null,
      payrollPaidAt: posted?.status === "paid" ? String(posted.payload?.paid_at || "").slice(0, 10) : "",
    };
    result.set(employee.id, activity);
    if (employee.record_key && employee.record_key !== employee.id) result.set(employee.record_key, activity);
  }
  return result;
}
