import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EmptyState } from "../shared/ui/primitives.tsx";

afterEach(cleanup);

it("shows the title, one line of help and the action for a first-run empty list", () => {
  const onAdd = vi.fn();
  const { container } = render(
    <EmptyState title="Hələ müştəri yoxdur" description="İlk müştərinizi əlavə edərək başlayın."
      action={<button type="button" onClick={onAdd}>+ Yeni müştəri</button>} />,
  );
  expect(screen.getByText("Hələ müştəri yoxdur")).toBeTruthy();
  expect(screen.getByText("İlk müştərinizi əlavə edərək başlayın.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "+ Yeni müştəri" }));
  expect(onAdd).toHaveBeenCalledOnce();
  expect(container.querySelector(".empty-state")?.getAttribute("data-kind")).toBe("empty");
});

it("marks a no-match result as filtered and adds no action unless given", () => {
  const { container } = render(<EmptyState kind="filtered" title="Axtarışa uyğun müştəri yoxdur" compact />);
  const box = container.querySelector(".empty-state");
  expect(box?.getAttribute("data-kind")).toBe("filtered");
  expect(box?.classList.contains("empty-state--compact")).toBe(true);
  expect(container.querySelector(".empty-state-action")).toBeNull();
  expect(container.querySelector(".empty-state-text")).toBeNull();
});
