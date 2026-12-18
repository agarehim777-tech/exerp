import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AuditDiff from "../modules/settings/AuditDiff.jsx";
import { buildAuditDiff, formatAuditValue } from "../modules/settings/auditFormat.js";

const journalUpdate = {
  action: "UPDATE",
  old_data: { id: "a0480b25-2564-4f38-aa65-99792eabfa46", posted: false, posted_at: null, entry_date: "2026-11-23", description: "Digər mədaxil", source_type: "cash_transaction", updated_at: "2026-12-03T11:16:54.864562+00:00" },
  new_data: { id: "a0480b25-2564-4f38-aa65-99792eabfa46", posted: true, posted_at: "2026-12-03T11:16:54.864562+00:00", entry_date: "2026-11-23", description: "Digər mədaxil", source_type: "cash_transaction", updated_at: "2026-12-03T11:16:54.864562+00:00" },
};

describe("audit changes read as plain text", () => {
  it("formats values without JSON", () => {
    expect(formatAuditValue(true)).toBe("Bəli");
    expect(formatAuditValue(false)).toBe("Xeyr");
    expect(formatAuditValue(null)).toBe("—");
    expect(formatAuditValue("2026-11-23")).toBe("23.11.2026");
    expect(formatAuditValue("cash_transaction")).toBe("Kassa əməliyyatı");
    expect(formatAuditValue("a0480b25-2564-4f38-aa65-99792eabfa46")).toBe("a0480b25…");
    expect(formatAuditValue("2026-12-03T11:16:54.864562+00:00")).toMatch(/^03\.12\.2026, \d{2}:\d{2}$/);
  });

  it("lists only the fields that changed, with readable names", () => {
    const { changed, unchanged } = buildAuditDiff(journalUpdate);
    expect(changed.map((row) => row.label)).toEqual(["Yazılıb", "Yazılma vaxtı"]);
    expect(changed[0]).toMatchObject({ before: "Xeyr", after: "Bəli" });
    expect(unchanged.map((row) => row.field)).toContain("description");
  });

  it("renders a before/after table and keeps the raw record behind a toggle", () => {
    render(<AuditDiff log={journalUpdate} />);
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Əvvəl" })).toBeInTheDocument();
    const row = within(table).getByRole("row", { name: /Yazılıb/ });
    expect(within(row).getByText("Xeyr")).toBeInTheDocument();
    expect(within(row).getByText("Bəli")).toBeInTheDocument();
    expect(screen.getByText("Dəyişməyən sahələr (5)")).toBeInTheDocument();
    expect(screen.getByText("Texniki məlumat")).toBeInTheDocument();
  });

  it("shows one value column for a new record", () => {
    render(<AuditDiff log={{ action: "INSERT", old_data: null, new_data: { name: "Yeni anbar", is_active: true } }} />);
    expect(screen.getByRole("columnheader", { name: "Dəyər" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Əvvəl" })).toBeNull();
    expect(screen.getByRole("row", { name: /Aktivdir/ })).toHaveTextContent("Bəli");
  });
});
