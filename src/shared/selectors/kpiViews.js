import { useMemo } from "react";
import { buildKpiEmployeeScoreRows, buildSalesBonusRows } from "../lib/appDomain.jsx";
import { buildKpiPeriodSnapshot, buildKpiTargetRows } from "../lib/appHelpers.jsx";
import { kpiPeriodView } from "../../services/financialSettlement.js";

// Sales bonuses, KPI scores and the selected KPI period (ledger period when settled, snapshot otherwise).
// Bonuses come from the server bonus ledger (one entry per cash receipt, the Bonuslar page's source) as soon as it
// has entries; the estimate from orders is only the fallback. KPI used the estimate (paid × rate, rounded to whole
// manats) while Bonuslar used the ledger, so the same seller's bonus differed between the two pages.
export function useKpiViews({ state, selectedKpiPeriod, kpiLedger, bonusLedger = null }) {
  const estimatedBonusRows = useMemo(() => buildSalesBonusRows(state.orders), [state.orders]);
  const salesBonusRows = bonusLedger?.entries?.length ? bonusLedger.rows : estimatedBonusRows;
  const kpiEmployeeRows = useMemo(
    () => buildKpiEmployeeScoreRows(state.employees, salesBonusRows),
    [state.employees, salesBonusRows],
  );
  const kpiTargetRows = useMemo(
    () =>
      buildKpiTargetRows({
        targets: state.kpiTargets || [],
        employees: state.employees,
        employeeRows: kpiEmployeeRows,
        salesBonuses: salesBonusRows,
      }),
    [state.kpiTargets, state.employees, kpiEmployeeRows, salesBonusRows],
  );
  const activeKpiPeriod = useMemo(() => {
    const period = selectedKpiPeriod;
    const existing = kpiLedger.data?.periods.find(item => item.period.slice(0, 7) === period);
    if (existing) return kpiPeriodView(existing);
    return buildKpiPeriodSnapshot({
      period,
      targetRows: kpiTargetRows,
      employeeRows: kpiEmployeeRows,
      salesBonuses: salesBonusRows,
    });
  }, [selectedKpiPeriod, kpiLedger.data, kpiTargetRows, kpiEmployeeRows, salesBonusRows]);
  return { salesBonusRows, kpiEmployeeRows, kpiTargetRows, activeKpiPeriod };
}
