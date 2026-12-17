import { describe, expect, it } from "vitest";
import { applyDensity, DENSITY_KEY, readDensity } from "../shared/hooks/useDensity.js";

const storage = (value) => ({ getItem: (key) => (key === DENSITY_KEY ? value : null) });

describe("table density", () => {
  it("reads the saved choice and falls back to comfortable", () => {
    expect(readDensity(storage("compact"))).toBe("compact");
    expect(readDensity(storage("comfortable"))).toBe("comfortable");
    expect(readDensity(storage(null))).toBe("comfortable");
    expect(readDensity(storage("something-else"))).toBe("comfortable");
    expect(readDensity({ getItem: () => { throw new Error("blocked"); } })).toBe("comfortable");
  });

  it("marks <html> only in compact mode", () => {
    const root = { dataset: {} };
    applyDensity("compact", root);
    expect(root.dataset.density).toBe("compact");
    applyDensity("comfortable", root);
    expect(root.dataset).not.toHaveProperty("density");
  });
});
