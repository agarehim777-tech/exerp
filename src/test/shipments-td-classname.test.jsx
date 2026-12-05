import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Found by the checkJs cleanup: the shipments table cell dropped its className, so tracking numbers never
// got their monospace style.
it("passes the tracking cell's className through", () => {
  const page = readFileSync("src/modules/sales/ShipmentsPage.jsx", "utf8");
  expect(page).toMatch(/const Td = \(\{ children, align, className \}\)/);
  expect(page).toContain('<Td className="u-font-family-monospace u-font-size-12px">');
});
