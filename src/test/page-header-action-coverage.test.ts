import { describe, expect, it, vi } from "vitest";
import { pageMeta } from "../config/page-meta.js";
import { hasPageAction } from "../shared/lib/permissionHelpers.ts";
import { createPageHeaderAction } from "../shared/state/pageHeaderAction.ts";

// Live: "Yeni sövdələşmə", "Yeni aktivlik" and "Yeni tapşırıq" were shown in the page header and did nothing.
describe("page header buttons", () => {
  it("never shows a button that does nothing", () => {
    const dead = Object.keys(pageMeta).filter(hasPageAction).filter((active) => {
      const run = vi.fn();
      const deps = new Proxy({}, {
        get: (_target, key) => (key === "active" ? active : key === "requirePermission" ? () => true : run),
      }) as Parameters<typeof createPageHeaderAction>[0];
      createPageHeaderAction(deps).openAction();
      return run.mock.calls.length === 0;
    });
    expect(dead).toEqual([]);
  });
});
