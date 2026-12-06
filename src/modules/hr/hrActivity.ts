// What the daily HR records (employee_events) say about each employee for one month.
// The HR page used to show a second, older set of figures typed on the employee card (attendance rate,
// a "paid" flag per employee, leave requests in another table). These come from the same records the
// İş vaxtı / Məzuniyyət / Əmək haqqı tabs write, so the profile and the tabs agree.
import { attendanceForPeriod, closedPayrollSnapshot } from "./payrollSnapshot";
import { workDaysInMonth } from "./payroll.js";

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
  const attendanceMap = attendanceForPeriod(attendance as any, period);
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
