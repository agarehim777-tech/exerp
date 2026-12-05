import { describe, expect, it } from "vitest";
import { SalesOrderModal } from "../modules/sales/components/SalesOrderModal.jsx";
import { buildSalesProductOptions } from "../modules/sales/services/salesOrderForm.ts";

describe("SalesOrderModals.jsx bridge", () => {
  it("re-exports the sales modal and the product option builder for existing importers", async () => {
    // Same dynamic import components/modals/CreateModal.jsx uses for its lazy() modals.
    const bridge = await import("../modules/sales/components/SalesOrderModals.jsx");
    expect(bridge.SalesOrderModal).toBe(SalesOrderModal);
    expect(bridge.buildSalesProductOptions).toBe(buildSalesProductOptions);
    expect(typeof SalesOrderModal).toBe("function");
  });
});
