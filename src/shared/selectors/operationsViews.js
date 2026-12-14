import { useMemo } from "react";
import { buildProductionPlanRows, buildProjectRoiRows } from "../lib/appHelpers.jsx";

// Project ROI and production plan rows.
export function useOperationsViews({ state, projects, projectOrders }) {
  const projectRoiRows = useMemo(
    () =>
      buildProjectRoiRows({
        projects,
        orders: projectOrders,
        expenses: state.expenses,
        products: state.products || [],
        warehouseStock: state.warehouseStock || {},
        strictLinks: true,
      }),
    [projects, projectOrders, state.expenses, state.products, state.warehouseStock],
  );
  const productionRows = useMemo(
    () => buildProductionPlanRows(state.productionPlans || [], state.stock, state.warehouseStock, state.products || [], state.warehouses),
    [state.productionPlans, state.stock, state.warehouseStock, state.products, state.warehouses],
  );
  return { projectRoiRows, productionRows };
}
