import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildKpiEmployeeScoreRows } from '../shared/lib/hrDomain.ts';
import { buildKpiPeriodSnapshot, buildKpiTargetRows } from '../shared/lib/kpiHelpers.ts';

// Found on the live KPI page: one sale paid three times counted as "3 sifariş", bonuses lost their cents (5 AZN
// instead of 4,50 ₼), a seller without an HR card dropped out of the payout fund (3,00 ₼ instead of 4,50 ₼) and
// the top performer read "undefined% KPI".
const bonuses = [
  { orderId: 'SF-1006', seller: 'Seyidov Fəqan', paid: 20, bonusAmount: 0.4 },
  { orderId: 'SF-1006', seller: 'Seyidov Fəqan', paid: 30, bonusAmount: 0.6 },
  { orderId: 'SF-1006', seller: 'Seyidov Fəqan', paid: 100, bonusAmount: 2 },
  { orderId: 'SF-1006', seller: 'Əliyeva Gülüstan', paid: 20, bonusAmount: 0.2 },
  { orderId: 'SF-1006', seller: 'Əliyeva Gülüstan', paid: 30, bonusAmount: 0.3 },
  { orderId: 'SF-1006', seller: 'Əliyeva Gülüstan', paid: 100, bonusAmount: 1 },
];
const employees = [{ id: 'e1', name: 'Seyidov Fəqan', salary: 1000 }, { id: 'e2', name: 'Ağayev Yusif', salary: 900 }];

it('counts sales once, keeps cents and keeps sellers without an HR card in the payout', () => {
  const rows = buildKpiEmployeeScoreRows(employees, bonuses);
  const seller = rows.find((row) => row.name === 'Seyidov Fəqan');
  expect(seller).toMatchObject({ salesOrders: 1, salesPaid: 150, salesBonus: 3, payoutAmount: 3, payoutStatus: 'Ödənişə hazır', kpi: null });
  expect(rows.find((row) => row.name === 'Əliyeva Gülüstan')).toMatchObject({ salesOrders: 1, salesBonus: 1.5, payoutAmount: 1.5, payoutStatus: 'HR kartı yoxdur' });
  const snapshot = buildKpiPeriodSnapshot({ period: '2026-12', targetRows: [], employeeRows: rows, salesBonuses: bonuses });
  expect(snapshot.payoutAmount).toBe(4.5);
  expect(snapshot.salesBonusTotal).toBe(4.5);
});

it('shows the sales bonus target in money with cents', () => {
  const [row] = buildKpiTargetRows({ targets: [{ id: 't', name: 'Satış bonus fondu', metricKey: 'salesBonus', target: 3000, weight: 35, unit: 'AZN', owner: 'Satış' }], salesBonuses: bonuses });
  expect(row.actual).toBe(4.5);
  const page = readFileSync('src/pages/KpiPage.jsx', 'utf8');
  expect(page).toContain('row.unit === "AZN" ? `${money(row.actual)} / ${money(row.target)}`');
  expect(page).toContain('`${percent(topPerformer.kpi || 0)} KPI`');
  for (const english of ['Top performer', 'Payout et', 'payout planı', '>Period <', 'subtitle={row.metricKey}']) expect(page).not.toContain(english);
});
