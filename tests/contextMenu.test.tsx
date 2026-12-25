import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachNativeContextMenuGuard,
  computeContextMenuPosition,
  computeSubmenuPosition,
  isEditableContextTarget,
} from "../src/core/contextMenu.js";
import { ContextMenuProvider, useContextMenu, type ReactContextMenuEntry } from "../src/react/ContextMenu.js";
import { createContextMenu } from "../src/vanilla/contextMenu.js";

afterEach(() => {
  cleanup();
});

describe("contextMenu positioning", () => {
  it("keeps the pointer anchor when the menu fits inside the viewport", () => {
    expect(
      computeContextMenuPosition({ x: 120, y: 150 }, { width: 220, height: 180 }, { width: 1024, height: 768 }),
    ).toEqual({ left: 120, top: 150 });
  });

  it("slides the menu inside right and bottom edges with minimum inset", () => {
    expect(
      computeContextMenuPosition({ x: 950, y: 720 }, { width: 220, height: 180 }, { width: 1024, height: 768 }),
    ).toEqual({ left: 796, top: 580 });

    expect(
      computeContextMenuPosition({ x: -10, y: -5 }, { width: 220, height: 180 }, { width: 1024, height: 768 }),
    ).toEqual({ left: 8, top: 8 });
  });

  it("opens submenu to the right when room exists and flips left when overflowing", () => {
    const right = computeSubmenuPosition(
      { left: 100, top: 100, right: 320, bottom: 132, width: 220, height: 32 },
      { width: 200, height: 120 },
      { width: 1024, height: 768 },
    );
    expect(right.side).toBe("right");
    expect(right.left).toBe(316);

    const left = computeSubmenuPosition(
      { left: 780, top: 690, right: 1000, bottom: 722, width: 220, height: 32 },
      { width: 200, height: 120 },
      { width: 1024, height: 768 },
    );
    expect(left.side).toBe("left");
    expect(left.left).toBe(584);
    expect(left.top).toBe(640);
  });
});

describe("attachNativeContextMenuGuard", () => {
  it("recognizes editable targets and blocks non-editable controls", () => {
    const textInput = document.createElement("input");
    textInput.type = "text";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const textarea = document.createElement("textarea");
    const button = document.createElement("button");
    const optIn = document.createElement("div");
    optIn.setAttribute("data-fui-allow-native-context-menu", "");

    document.body.append(textInput, checkbox, textarea, button, optIn);

    expect(isEditableContextTarget(textInput)).toBe(true);
    expect(isEditableContextTarget(textarea)).toBe(true);
    expect(isEditableContextTarget(checkbox)).toBe(false);
    expect(isEditableContextTarget(button)).toBe(false);
    expect(isEditableContextTarget(optIn)).toBe(true);

    const detach = attachNativeContextMenuGuard({ allowEditable: true, allowDevShiftClick: true });

    const onBtn = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    button.dispatchEvent(onBtn);
    expect(onBtn.defaultPrevented).toBe(true);

    const onInput = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    textInput.dispatchEvent(onInput);
    expect(onInput.defaultPrevented).toBe(false);

    const onCheckbox = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    checkbox.dispatchEvent(onCheckbox);
    expect(onCheckbox.defaultPrevented).toBe(true);

    const onShiftBtn = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, shiftKey: true });
    button.dispatchEvent(onShiftBtn);
    expect(onShiftBtn.defaultPrevented).toBe(false);

    detach();
    textInput.remove();
    checkbox.remove();
    textarea.remove();
    button.remove();
    optIn.remove();
  });
});

function TestHarness({
  firstItems,
  secondItems,
}: {
  firstItems: readonly ReactContextMenuEntry[];
  secondItems: readonly ReactContextMenuEntry[];
}) {
  const { openContextMenu } = useContextMenu();
  return (
    <div>
      <button
        type="button"
        onContextMenu={(e) => openContextMenu(e, firstItems)}
      >
        First Target
      </button>
      <button
        type="button"
        onContextMenu={(e) => openContextMenu(e, secondItems)}
      >
        Second Target
      </button>
    </div>
  );
}

describe("React ContextMenuProvider", () => {
  it("opens, replaces existing menu, navigates via keyboard, stays open on pointer leave, and closes on Escape/outside", () => {
    const onSkip = vi.fn();
    const onDelete = vi.fn();
    const firstItems: ReactContextMenuEntry[] = [
      { type: "heading", label: "This Period" },
      { id: "skip", label: "Skip This Period", onSelect: onSkip },
      { type: "separator" },
      { id: "del", label: "Delete Rule", danger: true, onSelect: onDelete },
    ];
    const secondItems: ReactContextMenuEntry[] = [
      { id: "edit", label: "Edit Entry…" },
    ];

    render(
      <ContextMenuProvider suppressNativeMenu allowEditableNativeMenu>
        <TestHarness firstItems={firstItems} secondItems={secondItems} />
      </ContextMenuProvider>,
    );

    const first = screen.getByText("First Target");
    const second = screen.getByText("Second Target");

    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    const menu = screen.getByRole("menu");
    expect(screen.getByText("Skip This Period")).toBeInTheDocument();
    const delBtn = screen.getByRole("menuitem", { name: "Delete Rule" });
    expect(delBtn.getAttribute("data-danger")).toBe("true");

    // Pointer leaving the menu must never close it.
    fireEvent.mouseLeave(menu);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    // Keyboard Down -> Skip, Down -> Delete, Enter -> invoke Delete & close
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "Enter" });
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();

    // Opening a second menu replaces the first cleanly.
    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    expect(screen.getByText("Skip This Period")).toBeInTheDocument();
    fireEvent.contextMenu(second, { clientX: 120, clientY: 140 });
    expect(screen.queryByText("Skip This Period")).toBeNull();
    expect(screen.getByText("Edit Entry…")).toBeInTheDocument();

    // Escape closes.
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    // Outside pointerdown closes.
    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();

    // Keyboard Down + Enter invokes first item.
    fireEvent.contextMenu(first, { clientX: 80, clientY: 90 });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Enter" });
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

describe("Vanilla createContextMenu", () => {
  it("opens, runs selected item, closes on Escape, and cleans up on destroy", () => {
    const onSelect = vi.fn();
    const menu = createContextMenu({ density: "compact" });

    menu.open({ x: 40, y: 50 }, [
      { id: "run", label: "Run Action", onSelect },
    ]);
    expect(menu.isOpen()).toBe(true);
    const panel = document.querySelector(".fui-menu") as HTMLDivElement;
    expect(panel).not.toBeNull();
    expect(panel.dataset.fuiMenuDensity).toBe("compact");

    fireEvent.keyDown(panel, { key: "ArrowDown" });
    fireEvent.keyDown(panel, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(menu.isOpen()).toBe(false);

    menu.open({ x: 40, y: 50 }, [{ id: "stay", label: "Stay" }]);
    const openPanel = document.querySelector(".fui-menu") as HTMLDivElement;
    fireEvent.keyDown(openPanel, { key: "Escape" });
    expect(menu.isOpen()).toBe(false);

    menu.open({ x: 40, y: 50 }, [{ id: "bye", label: "Bye" }]);
    menu.destroy();
    expect(document.querySelector(".fui-menu")).toBeNull();
  });
});
