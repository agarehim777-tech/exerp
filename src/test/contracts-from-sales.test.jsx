import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildContractRows } from "../modules/contracts/contractRows.ts";
import { ContractsPage } from "../modules/contracts/ContractsPage.jsx";

afterEach(cleanup);
// Müqavilələr listed only the old business_contracts collection, which the current sales flow never writes: new
// sales and credits (SF-1006 / IN-1007) were missing and a cancelled sale's contract stayed active.
const orders = [
  { id: "o1", orderNo: "SF-1006", contractId: "IN-1007", paymentMethod: "Kredit", customer: "Məhəmməd Hüsyenov", customerId: "c1", amount: 800, date: "2026-11-23", status: "Təsdiqlənib", productLines: [{ product: "Sonia G5", qty: 1 }] },
  { id: "o2", orderNo: "SF-1007", paymentMethod: "Nağd", customer: "Aysel", customerId: "c2", amount: 300, date: "2026-12-02", status: "Təhvil verilib", productLines: [{ product: "Masa", qty: 2 }, { product: "Stul", qty: 4 }] },
  { id: "o3", orderNo: "SF-1008", paymentMethod: "Kart", customer: "Orxan", customerId: "c3", amount: 150, date: "2026-12-03", status: "Ləğv edilib", productLines: [] },
];
const customers = [{ id: "c1", name: "Məhəmməd Hüsyenov", fin: "676ERED" }];
const contracts = [
  { id: "MQ-1", customer: "Köhnə", product: "Xidmət", amount: 50, status: "İmzalanıb" },
  { id: "IN-1007", customer: "Dublikat", amount: 800, status: "Hazırlanır" },
  { id: "MQ-2", orderId: "o2", customer: "Bağlı", amount: 300, status: "Hazırlanır" },
];

it("builds contracts from every sale and keeps only unlinked manual ones", () => {
  const rows = buildContractRows({ orders, customers, contracts });
  expect(rows.map((row) => [row.number, row.kind, row.status])).toEqual([
    ["SF-1008", "Satış müqaviləsi", "Ləğv edilib"],
    ["SF-1007", "Satış müqaviləsi", "İcra olunub"],
    ["IN-1007", "Kredit satış müqaviləsi", "Qüvvədədir"],
    ["MQ-1", "Əl ilə yaradılmış", "İmzalanıb"],
  ]);
  expect(rows.find((row) => row.number === "IN-1007")).toMatchObject({ fin: "676ERED", product: "Sonia G5", amount: 800 });
  expect(rows.find((row) => row.number === "SF-1007").product).toBe("Masa × 2 +1");
});

it("filters, searches and prints a sale contract", () => {
  const onExport = vi.fn();
  render(<ContractsPage orders={orders} customers={customers} contracts={contracts} onExport={onExport} />);
  expect(screen.getByText("Qüvvədə olan müqavilə")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Müqavilə statusu"), { target: { value: "Qüvvədədir" } });
  expect(screen.getByText("IN-1007")).toBeTruthy();
  expect(screen.queryByText("SF-1007")).toBeNull();
  fireEvent.change(screen.getByLabelText("Müqavilə statusu"), { target: { value: "Hamısı" } });
  fireEvent.change(screen.getByLabelText("Müqavilə axtarışı"), { target: { value: "676ered" } });
  expect(screen.getAllByRole("button", { name: "PDF" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "PDF" }));
  expect(onExport.mock.calls[0][0]).toMatchObject({ id: "IN-1007", customer: "Məhəmməd Hüsyenov", fin: "676ERED", product: "Sonia G5", amount: 800 });
});
