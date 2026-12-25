import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { filterIconOptions, groupIconOptions, type IconPickerOption } from "../src/core/index.js";
import { IconPickerPopover } from "../src/react/index.js";
import { mountIconPickerPopover } from "../src/vanilla/index.js";

const SAMPLE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>';

const SAMPLE_OPTIONS: IconPickerOption[] = [
  { id: "wallet", label: "Wallet", keywords: ["income", "salary"], group: "Money", svg: SAMPLE_SVG },
  { id: "home", label: "Housing", keywords: ["rent", "mortgage"], group: "Bills", svg: SAMPLE_SVG },
  { id: "zap", label: "Electricity", keywords: ["power", "utility"], group: "Bills", svg: SAMPLE_SVG },
  { id: "car", label: "Car", keywords: ["auto", "fuel"], group: "Transport", svg: SAMPLE_SVG },
];

function makeAnchor() {
  const anchor = document.createElement("button");
  anchor.textContent = "Icon";
  vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue({
    x: 40,
    y: 40,
    left: 40,
    top: 40,
    right: 72,
    bottom: 72,
    width: 32,
    height: 32,
    toJSON: () => ({}),
  });
  document.body.appendChild(anchor);
  return anchor;
}

describe("iconPicker core helpers", () => {
  it("filters by id, label, group, keywords, and multi-token queries", () => {
    expect(filterIconOptions(SAMPLE_OPTIONS, "")).toHaveLength(4);
    expect(filterIconOptions(SAMPLE_OPTIONS, "salary").map((o) => o.id)).toEqual(["wallet"]);
    expect(filterIconOptions(SAMPLE_OPTIONS, "bills power").map((o) => o.id)).toEqual(["zap"]);
    expect(filterIconOptions(SAMPLE_OPTIONS, "CAR").map((o) => o.id)).toEqual(["car"]);
    expect(filterIconOptions(SAMPLE_OPTIONS, "missing")).toEqual([]);
  });

  it("groups options in declaration order and handles ungrouped lists", () => {
    const grouped = groupIconOptions(SAMPLE_OPTIONS);
    expect(grouped.map((g) => g.group)).toEqual(["Money", "Bills", "Transport"]);
    expect(grouped[1]?.items.map((i) => i.id)).toEqual(["home", "zap"]);

    const flat = groupIconOptions([{ id: "a", label: "A" }, { id: "b", label: "B" }]);
    expect(flat).toEqual([{ group: null, items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }]);
  });
});

describe("IconPickerPopover (React)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("renders portaled dialog with search, groups, tooltips, and zero title= attributes", () => {
    const anchor = makeAnchor();
    render(
      <IconPickerPopover
        anchor={anchor}
        options={SAMPLE_OPTIONS}
        value="home"
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Choose Icon" });
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.querySelectorAll("[title]")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Housing" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Housing" })).toHaveAttribute("data-tooltip", "Housing");
    expect(dialog.textContent).toContain("Money");
    expect(dialog.textContent).toContain("Bills");
  });

  it("filters via search, clears search, shows empty state, and supports Enter on single match", () => {
    const anchor = makeAnchor();
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <IconPickerPopover
        anchor={anchor}
        options={SAMPLE_OPTIONS}
        value="wallet"
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    const search = screen.getByLabelText("Search Icons");
    fireEvent.change(search, { target: { value: "mortgage" } });
    expect(screen.getAllByRole("button", { name: /Housing/ })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Wallet" })).toBeNull();

    fireEvent.change(search, { target: { value: "zzzzzz" } });
    expect(screen.getByText("No Matching Icons")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear Search" }));
    expect(search).toHaveValue("");

    fireEvent.change(search, { target: { value: "fuel" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("car");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports custom renderIcon, closeOnSelect=false, keyboard grid arrows, clear, and reset", () => {
    const anchor = makeAnchor();
    const onSelect = vi.fn();
    const onClear = vi.fn();
    const onClose = vi.fn();
    render(
      <IconPickerPopover
        anchor={anchor}
        options={SAMPLE_OPTIONS}
        value="zap"
        closeOnSelect={false}
        allowClear
        resetValue="home"
        renderIcon={(opt) => <span data-testid={`icon-${opt.id}`}>{opt.id}</span>}
        onSelect={onSelect}
        onClear={onClear}
        onClose={onClose}
      />,
    );

    expect(screen.getByTestId("icon-wallet")).toBeInTheDocument();

    const firstCell = screen.getByRole("button", { name: "Wallet" });
    firstCell.focus();
    fireEvent.keyDown(firstCell, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Housing" }));

    fireEvent.click(screen.getByRole("button", { name: "Car" }));
    expect(onSelect).toHaveBeenCalledWith("car");
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "No Icon" }));
    expect(onClear).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onSelect).toHaveBeenCalledWith("home");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("mountIconPickerPopover (Vanilla)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts, filters, selects, and destroys cleanly", () => {
    const anchor = makeAnchor();
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const handle = mountIconPickerPopover({
      anchor,
      options: SAMPLE_OPTIONS,
      value: "wallet",
      onSelect,
      onClose,
    });

    expect(document.body.contains(handle.element)).toBe(true);
    const input = handle.element.querySelector(".fui-ip-search-input") as HTMLInputElement;
    input.value = "rent";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    const cells = handle.element.querySelectorAll<HTMLButtonElement>(".fui-ip-cell");
    expect(cells).toHaveLength(1);
    cells[0]?.click();
    expect(onSelect).toHaveBeenCalledWith("home");
    expect(onClose).toHaveBeenCalledTimes(1);

    handle.destroy();
    expect(document.body.contains(handle.element)).toBe(false);
  });
});
