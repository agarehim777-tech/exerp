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
