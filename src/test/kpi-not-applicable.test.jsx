import { expect, it } from 'vitest';
import { averageKpi, buildKpiEmployeeScoreRows, buildHrEmployeeRecords, hasKpi } from '../shared/lib/hrDomain.ts';
import { getKpiActualValue } from '../shared/lib/kpiHelpers.ts';

const team = [
  { id: 'E1', name: 'Rəna', department: 'Satış', salary: 1000, kpi: 100 },
  { id: 'E2', name: 'Orxan', department: 'Satış', salary: 1000, kpi: 90 },
  { id: 'E3', name: 'Təsisçi', department: 'Rəhbərlik', salary: 0, kpi: null },
  { id: 'E4', name: 'Xəzinədar', department: 'Maliyyə', salary: 800, kpi: '' },
];

it('treats an empty KPI as "does not apply", not as 0%', () => {
  expect(team.map(hasKpi)).toEqual([true, true, false, false]);
  expect(averageKpi(team)).toBe(95);
  expect(getKpiActualValue('companyKpi', { employees: team })).toBe(95);
  expect(getKpiActualValue('highPerformers', { employees: team })).toBe(50);
  const rows = buildKpiEmployeeScoreRows(team, [{ seller: 'Kənar satıcı', orderId: 'O1', paid: 100, bonusAmount: 2 }]);
  expect(rows.find((row) => row.id === 'E3')).toEqual(expect.objectContaining({ kpi: null, payoutStatus: 'KPI tətbiq olunmur' }));
  expect(rows.find((row) => row.id === 'E2')).toEqual(expect.objectContaining({ kpi: 90, payoutStatus: 'Hədəfdən aşağı' }));
  expect(rows.find((row) => row.name === 'Kənar satıcı').kpi).toBeNull();
});

it('keeps the performance bonus rule unchanged (no KPI means no bonus, as with 0 before)', () => {
  const records = buildHrEmployeeRecords([{ id: 'X', name: 'A', salary: 1000, kpi: null }, { id: 'Y', name: 'B', salary: 1000, kpi: 0 }, { id: 'Z', name: 'C', salary: 1000, kpi: 100 }]);
  expect(records.map((row) => row.bonus)).toEqual([0, 0, 70]);
});

it('creates new employees without a made-up 85% KPI', async () => {
  const { readFileSync } = await import('node:fs');
  expect(readFileSync('src/shared/state/recordCreationActions.js', 'utf8')).toMatch(/kpi: values\.kpi === "" \|\| values\.kpi == null \? null : Number\(values\.kpi\)/);
  expect(readFileSync('src/config/createConfig.js', 'utf8')).not.toMatch(/name: "kpi"[^}]*value: "85"/);
});
