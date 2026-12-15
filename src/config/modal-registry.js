export const modalRegistry = Object.freeze({
  warehouse: "warehouse",
  stockIntake: "stockIntake",
  warehouseImport: "warehouseImport",
  purchaseOrder: "purchaseOrder",
  vendors: "vendor",
  vendorDelete: "vendorDelete",
  hr: "employee",
  department: "department",
  vacancy: "vacancy",
  employeeDelete: "employeeDelete",
  product: "product",
  contractPrint: "contractPrint",
  sales: "salesOrder",
  dashboard: "salesOrder",
});

export function resolveModalKind(type) {
  return modalRegistry[type] || "generic";
}
