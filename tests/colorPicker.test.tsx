import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ColorPickerPopover } from "../src/react/index.js";

function makeAnchor() {
  const anchor = document.createElement("button");
  anchor.textContent = "Color";
  vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue({
    x: 40,
    y: 40,
    left: 40,
    top: 40,
    right: 68,
    bottom: 68,
    width: 28,
    height: 28,
    toJSON: () => ({}),
  });
  document.body.appendChild(anchor);
  return anchor;
}

describe("ColorPickerPopover (React)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("renders portaled dialog with single swatch by default, no footer, and zero title= attributes", () => {
    const anchor = makeAnchor();
    render(
      <ColorPickerPopover
        anchor={anchor}
        value="#236e98"
        onPreview={() => {}}
        onCommit={() => {}}
        onClose={() => {}}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Custom Color" });
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.querySelectorAll("[title]")).toHaveLength(0);
    expect(dialog.querySelector(".fui-cp-swatch-single")).not.toBeNull();
    expect(dialog.querySelector(".fui-cp-swatch-split")).toBeNull();
    expect(dialog.querySelector(".fui-cp-footer")).toBeNull();
    expect(dialog.querySelector(".fui-cp-sv")?.parentElement).toBe(dialog);
    expect(screen.getByLabelText("Hex Color")).toHaveValue("236E98");
  });

  it("renders split swatch when previewColor or previewSwatchProps is provided", () => {
    const anchor = makeAnchor();
    const { rerender } = render(
      <ColorPickerPopover
        anchor={anchor}
        value="#ffe600"
        previewColor="oklch(from #ffe600 0.50 min(c, 0.14) h)"
        onPreview={() => {}}
        onCommit={() => {}}
        onClose={() => {}}
      />,
    );

    expect(document.querySelector(".fui-cp-swatch-split")).not.toBeNull();
    expect(document.querySelector(".fui-cp-swatch-single")).toBeNull();

    rerender(
      <ColorPickerPopover
        anchor={anchor}
        value="#ffe600"
        previewSwatchProps={{ "data-accent": "custom", className: "bg-accent-fill" }}
        onPreview={() => {}}
        onCommit={() => {}}
        onClose={() => {}}
      />,
    );

    const applied = document.querySelector(".fui-cp-swatch-half--applied");
    expect(applied).toHaveAttribute("data-accent", "custom");
    expect(applied).toHaveClass("bg-accent-fill");
  });

  it("supports keyboard navigation on SV and hue sliders and pointer drag preview/commit", () => {
    const anchor = makeAnchor();
    const onPreview = vi.fn();
    const onCommit = vi.fn();

    render(
      <ColorPickerPopover
        anchor={anchor}
        value="#155dfc"
        onPreview={onPreview}
        onCommit={onCommit}
        onClose={() => {}}
      />,
    );

    const sv = screen.getByRole("slider", { name: "Saturation and Brightness" });
    vi.spyOn(sv, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 100,
      width: 200,
      height: 100,
      toJSON: () => ({}),
    });

    fireEvent.keyDown(sv, { key: "Home" });
    expect(onCommit).toHaveBeenLastCalledWith("#ffffff");
    fireEvent.keyDown(sv, { key: "End" });
    expect(onCommit).toHaveBeenCalledTimes(2);

    const hue = screen.getByRole("slider", { name: "Hue" });
    fireEvent.keyDown(hue, { key: "Home" });
    expect(onCommit).toHaveBeenLastCalledWith("#ff0000");
    fireEvent.keyDown(hue, { key: "ArrowRight", shiftKey: true });
    expect(hue).toHaveAttribute("aria-valuenow", "15");
    fireEvent.keyDown(hue, { key: "End" });
    expect(hue).toHaveAttribute("aria-valuenow", "360");

    onPreview.mockClear();
    onCommit.mockClear();
    fireEvent.pointerDown(sv, { clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(sv, { clientX: 0, clientY: 100, pointerId: 1 });
    expect(onPreview).toHaveBeenLastCalledWith("#000000");
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.pointerUp(sv, { clientX: 0, clientY: 100, pointerId: 1 });
    expect(onCommit).toHaveBeenLastCalledWith("#000000");
  });

  it("switches mutually exclusively between HEX, RGB, and HSL and supports channel nudging", () => {
    const anchor = makeAnchor();
    const onCommit = vi.fn();

    render(
      <ColorPickerPopover
        anchor={anchor}
        value="#236e98"
        onPreview={() => {}}
        onCommit={onCommit}
        onClose={() => {}}
      />,
    );

    const hexWrap = screen.getByLabelText("Hex Color").closest(".fui-cp-field")!;
    expect(hexWrap).not.toHaveAttribute("hidden");

    fireEvent.click(screen.getByRole("button", { name: "RGB" }));
    expect(hexWrap).toHaveAttribute("hidden");
    const redInput = screen.getByLabelText("Red");
    expect(redInput).toHaveValue("35");
    fireEvent.keyDown(redInput, { key: "ArrowUp", shiftKey: true });
    expect(redInput).toHaveValue("45");
    expect(onCommit).toHaveBeenLastCalledWith("#2d6e98");

    fireEvent.click(screen.getByRole("button", { name: "HSL" }));
    expect(redInput.closest(".fui-cp-channels")).toHaveAttribute("hidden");
    expect(screen.getByRole("textbox", { name: "Hue" })).toBeVisible();
    expect(hexWrap).toHaveAttribute("hidden");
  });

  it("marks invalid hex and channel values and reverts on blur", () => {
    const anchor = makeAnchor();
    const onCommit = vi.fn();

    render(
      <ColorPickerPopover
        anchor={anchor}
        value="#236e98"
        onPreview={() => {}}
        onCommit={onCommit}
        onClose={() => {}}
      />,
    );

    const hexInput = screen.getByLabelText("Hex Color");
    const hexField = hexInput.closest(".fui-cp-field")!;
    fireEvent.change(hexInput, { target: { value: "236g98" } });
    expect(hexField).toHaveAttribute("data-invalid", "true");
    fireEvent.blur(hexInput);
    expect(hexField).not.toHaveAttribute("data-invalid");
    expect(hexInput).toHaveValue("236E98");
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "RGB" }));
    const redInput = screen.getByLabelText("Red");
    const redField = redInput.closest(".fui-cp-field")!;
    fireEvent.change(redInput, { target: { value: "999" } });
    expect(redField).toHaveAttribute("data-invalid", "true");
    fireEvent.blur(redInput);
    expect(redField).not.toHaveAttribute("data-invalid");
    expect(redInput).toHaveValue("35");
  });

  it("copies active format and supports smart paste via button and direct input paste", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const anchor = makeAnchor();
    const onCommit = vi.fn();
    let clip = "rgb(230, 0, 118)";
    const readClip = vi.fn(async () => {
      if (clip === "__REJECT__") throw new Error("Denied");
      return clip;
    });

    render(
      <ColorPickerPopover
        anchor={anchor}
        value="#236e98"
        onPreview={() => {}}
        onCommit={onCommit}
        onClose={() => {}}
        onReadClipboard={readClip}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy Hex" }));
    expect(writeText).toHaveBeenCalledWith("#236e98");

    const pasteBtn = screen.getByRole("button", { name: "Paste Color" });
    fireEvent.click(pasteBtn);
    await waitFor(() => expect(onCommit).toHaveBeenLastCalledWith("#e60076"));
    expect(pasteBtn).toHaveAttribute("data-state", "success");

    clip = "not a color";
    fireEvent.click(pasteBtn);
    await waitFor(() => expect(pasteBtn).toHaveAttribute("data-state", "error"));
    expect(pasteBtn).toHaveAttribute("data-tooltip", "No Color in Clipboard");

    clip = "__REJECT__";
    fireEvent.click(pasteBtn);
    await waitFor(() =>
      expect(pasteBtn).toHaveAttribute("data-tooltip", "Clipboard Unavailable — Use Ctrl+V"),
    );

    const hexInput = screen.getByLabelText("Hex Color");
    fireEvent.paste(hexInput, {
      clipboardData: { getData: () => "hsl(120 100% 50%)" },
    });
    expect(onCommit).toHaveBeenLastCalledWith("#00ff00");
  });

  it("renders optional presets, No Color clear dot, and Reset footer when provided", () => {
    const anchor = makeAnchor();
    const onCommit = vi.fn();
    const onClear = vi.fn();

    render(
      <ColorPickerPopover
        anchor={anchor}
        value="#155dfc"
        presets={[
          { label: "Blue", hex: "#155dfc" },
          { label: "Rose", hex: "#e11d48" },
        ]}
        allowClear
        onClear={onClear}
        resetValue="#236e98"
        onPreview={() => {}}
        onCommit={onCommit}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("radio", { name: "Rose" }));
    expect(onCommit).toHaveBeenLastCalledWith("#e11d48");

    fireEvent.click(screen.getByRole("radio", { name: "No Color" }));
    expect(onClear).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onCommit).toHaveBeenLastCalledWith("#236e98");
  });

  it("closes on Escape and outside click, ignoring clicks inside panel or anchor", () => {
    const anchor = makeAnchor();
    const onClose = vi.fn();

    render(
      <ColorPickerPopover
        anchor={anchor}
        value="#236e98"
        onPreview={() => {}}
        onCommit={() => {}}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Custom Color" });
    fireEvent.mouseDown(dialog);
    fireEvent.mouseDown(anchor);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
