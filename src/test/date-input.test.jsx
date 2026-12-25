import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Input } from "../shared/ui/primitives.tsx";
import { formatDateFieldValue } from "../services/date.js";

describe("date fields read dd.mm.yyyy", () => {
  it("formats ISO dates and leaves anything else empty", () => {
    expect(formatDateFieldValue("2026-12-18")).toBe("18.12.2026");
    expect(formatDateFieldValue("")).toBe("");
    expect(formatDateFieldValue("2026-12")).toBe("");
    expect(formatDateFieldValue(undefined)).toBe("");
  });

  it("keeps the native date field and shows the Azerbaijani format", () => {
    const seen = [];
    const onChange = vi.fn((event) => seen.push(event.target.value));
    render(<Input type="date" aria-label="Tarix" value="2026-01-05" onChange={onChange} />);
    const input = screen.getByLabelText("Tarix");
    expect(input).toHaveAttribute("type", "date");
    expect(input).toHaveValue("2026-01-05");
    expect(input.parentElement.querySelector(".ui-date-text")).toHaveAttribute("data-date", "05.01.2026");
    fireEvent.change(input, { target: { value: "2026-02-03" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(["2026-02-03"]);
  });

  it("shows date and time fields the same way", () => {
    const { rerender } = render(<Input type="datetime-local" aria-label="Vaxt" value="" onChange={() => {}} />);
    const text = () => screen.getByLabelText("Vaxt").parentElement.querySelector(".ui-date-text");
    expect(text()).toHaveAttribute("data-date", "gg.aa.iiii, ss:dd");
    rerender(<Input type="datetime-local" aria-label="Vaxt" value="2026-12-25T09:30" onChange={() => {}} />);
    expect(text()).toHaveAttribute("data-date", "25.12.2026, 09:30");
  });

  it("follows typing when the field is uncontrolled", () => {
    render(<Input type="date" aria-label="Tarix" defaultValue="" />);
    const text = () => screen.getByLabelText("Tarix").parentElement.querySelector(".ui-date-text");
    expect(text()).toHaveAttribute("data-date", "gg.aa.iiii");
    fireEvent.change(screen.getByLabelText("Tarix"), { target: { value: "2026-03-09" } });
    expect(text()).toHaveAttribute("data-date", "09.03.2026");
  });

  it("keeps a wrapping label's name to the label text", () => {
    render(<label><span>Başlanma tarixi</span><Input type="date" value="2026-01-05" onChange={() => {}} /></label>);
    expect(screen.getByLabelText("Başlanma tarixi")).toHaveAttribute("type", "date");
  });

  it("shows the native segments while typing and the formatted text after a click", () => {
    render(<Input type="date" aria-label="Tarix" value="2026-01-05" onChange={() => {}} />);
    const input = screen.getByLabelText("Tarix");
    fireEvent.pointerDown(input);
    expect(input).toHaveAttribute("data-pointer");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).not.toHaveAttribute("data-pointer");
  });

  it("leaves other input types untouched", () => {
    render(<Input aria-label="Ad" defaultValue="x" />);
    expect(screen.getByLabelText("Ad").parentElement).not.toHaveClass("ui-date");
  });
});
