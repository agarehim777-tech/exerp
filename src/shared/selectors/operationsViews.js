import { useMemo } from "react";
import { buildProductionPlanRows, buildProjectRoiRows } from "../lib/appHelpers.jsx";

// Project ROI and production plan rows. deliveryCosts: order id -> cost booked at delivery (useDeliveryCosts).
export function useOperationsViews({ state, deliveryCosts }) {
  const projectRoiRows = useMemo(
    () =>
      buildProjectRoiRows({
        projects: state.projects || [],
        orders: state.orders,
        expenses: state.expenses,
        products: state.products || [],
        warehouseStock: state.warehouseStock || {},
        deliveryCosts,
      }),
    [state.projects, state.orders, state.expenses, state.products, state.warehouseStock, deliveryCosts],
  );
  const productionRows = useMemo(
    () => buildProductionPlanRows(state.productionPlans || [], state.stock, state.warehouseStock, state.products || [], state.warehouses),
    [state.productionPlans, state.stock, state.warehouseStock, state.products, state.warehouses],
  );
  return { projectRoiRows, productionRows };
}
