import { describe, expect, it } from "vitest";
import { normalizeStockMovement } from "../shared/lib/stockMovementNormalization.js";
import { stockMovementSignedQty, stockMovementTone } from "../shared/lib/warehouseDomain.ts";

const row = (movement_type, quantity) => normalizeStockMovement({ id: movement_type, movement_type, quantity });

describe("stock movement sign and badge tone", () => {
  it("shows a counted shortage as a red minus, not a green receipt", () => {
    const shortage = row("adjustment", -3);
    expect(stockMovementSignedQty(shortage)).toBe(-3);
    expect(stockMovementTone(shortage)).toBe("red");
  });

  it("shows a counted surplus as a plus with a neutral warning tone", () => {
    const surplus = row("adjustment", 2);
    expect(stockMovementSignedQty(surplus)).toBe(2);
    expect(stockMovementTone(surplus)).toBe("amber");
  });

  it("keeps receipts positive and issues negative whatever sign the row stored", () => {
    expect(stockMovementSignedQty(row("receipt", 5))).toBe(5);
    expect(stockMovementTone(row("receipt", 5))).toBe("green");
    expect(stockMovementSignedQty(row("delivery", -4))).toBe(-4);
    expect(stockMovementSignedQty(row("write_off", -1))).toBe(-1);
    expect(stockMovementTone(row("transfer_out", -1))).toBe("red");
    expect(stockMovementSignedQty({ move_type: "out", qty: 6 })).toBe(-6);
  });
});
