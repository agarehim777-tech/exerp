// Legacy bridge: the sales modal lives in SalesOrderModal.jsx, and its form helpers in ../services/salesOrderForm.ts.
// components/modals/CreateModal.jsx lazy-imports this file, so keep these exports; change code in those files.
export { SalesOrderModal } from "./SalesOrderModal.jsx";
export { buildSalesProductOptions } from "../services/salesOrderForm.ts";
