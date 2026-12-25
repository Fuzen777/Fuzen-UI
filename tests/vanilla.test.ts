import { describe, expect, it, vi } from "vitest";
import { parseChangelog } from "../src/core/index.js";
import {
  createWhatsNewAboutRow,
  createWhatsNewFallbackToast,
  mountColorPickerPopover,
  mountWhatsNewModal,
} from "../src/vanilla/index.js";

const releases = parseChangelog(`
## 0.9.0 · 2026-12-20

### Features

- **Format Toolbar** - Filters toolbar actions for Steam and Nexus. <!-- icon: sliders-horizontal -->

### Fixed

- **Rail Fix**: Renders as full-width left-rail when all items are labeled. <!-- icon: wrench -->

### Improved

- **Quote Gap**: Keeps single-line spacing on export.
- Plain unlabeled improvement bullet.
`);

describe("Vanilla renderers", () => {
  it("mounts modal with Icon + Divider headers, left-rail cards, fallback rows, inline icons, Escape, and zero title=", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onClose = vi.fn();

    const handle = mountWhatsNewModal(host, {
      mode: "post-update",
      appName: "Markdown BBCode",
      currentVersion: "0.9.0",
      previousVersion: "0.8.3",
      releases,
      onClose,
    });

    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(host.querySelectorAll("[title]")).toHaveLength(0);
    expect(host.querySelectorAll(".fui-kind-heading-icon")).toHaveLength(3);
    expect(host.querySelectorAll(".fui-group-rule")).toHaveLength(3);
    expect(host.querySelectorAll(".fui-feature-grid--single .fui-feature-card")).toHaveLength(1);
    expect(host.querySelectorAll(".fui-rail-grid--single .fui-rail-card")).toHaveLength(1);
    expect(host.querySelectorAll(".fui-item-icon")).toHaveLength(2);
    const row = host.querySelector(".fui-note-content");
    expect(row?.textContent).toBe("Quote Gap - Keeps single-line spacing on export.");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    handle.destroy();
    expect(host.childElementCount).toBe(0);
    host.remove();
  });

  it("supports About row toggle and fallback toast actions", () => {
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    const onDismiss = vi.fn();

    const about = createWhatsNewAboutRow({
      appName: "Markdown BBCode",
      version: "0.9.0",
      hasUnseen: true,
      autoOpen: true,
      onOpenWhatsNew: onOpen,
      onToggleAutoOpen: onToggle,
    });
    const sw = about.querySelector('[role="switch"]') as HTMLButtonElement;
    sw.click();
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(onToggle).toHaveBeenCalledWith(false);

    const toast = createWhatsNewFallbackToast({
      currentVersion: "0.9.0",
      previousVersion: "0.8.3",
      onOpenWhatsNew: onOpen,
      onDismiss,
    });
    (toast.querySelector(".fui-btn-secondary") as HTMLButtonElement).click();
    (toast.querySelector('[aria-label="Dismiss"]') as HTMLButtonElement).click();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders expanded Recap drawer with labeled/unlabeled tiles and dynamic History filter chips", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const majorReleases = parseChangelog(`
## 1.0.0 · 2026-12-21
### Recap
- **Unified Dialog** - One modal across modes.
- Unlabeled legacy recap item.
### Upgrading
- **Re-Sign In** - Reconnect your account once.
`);

    const handle = mountWhatsNewModal(host, {
      mode: "history",
      appName: "Markdown BBCode",
      currentVersion: "1.0.0",
      releases: majorReleases,
      onClose: () => {},
    });

    const chips = [...host.querySelectorAll(".fui-filter-chip")].map((node) => node.textContent?.trim());
    expect(chips).toEqual(["All", "Recap", "Upgrading"]);

    const drawerBtn = host.querySelector(".fui-recap-drawer-head") as HTMLButtonElement;
    expect(drawerBtn.getAttribute("aria-expanded")).toBe("true");
    expect(drawerBtn.querySelector(".fui-group-rule")).toBeNull();
    expect(drawerBtn.querySelector(".fui-kind-heading-icon")).not.toBeNull();
    expect(host.querySelectorAll(".fui-filter-chip-icon")).toHaveLength(2);
    expect(host.querySelectorAll(".fui-recap-card")).toHaveLength(2);
    expect(host.querySelectorAll(".fui-recap-card--unlabeled")).toHaveLength(1);

    drawerBtn.click();
    expect(drawerBtn.getAttribute("aria-expanded")).toBe("false");
    expect(drawerBtn.querySelector(".fui-recap-drawer-toggle")?.textContent).toBe("Expand ▾");

    handle.destroy();
    host.remove();
  });

  it("mounts vanilla ColorPickerPopover with format switching, presets, Escape, update, and destroy", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const onPreview = vi.fn();
    const onCommit = vi.fn();
    const onClose = vi.fn();

    const handle = mountColorPickerPopover({
      anchor,
      value: "#236e98",
      presets: [
        { label: "Indigo", hex: "#236e98" },
        { label: "Rose", hex: "#e11d48" },
      ],
      allowClear: true,
      resetValue: "#155dfc",
      onPreview,
      onCommit,
      onClose,
    });

    expect(handle.element.querySelectorAll("[title]")).toHaveLength(0);
    expect(handle.element.querySelector(".fui-cp-swatch-single")).not.toBeNull();

    const rgbBtn = [...handle.element.querySelectorAll(".fui-cp-seg-btn")].find(
      (btn) => btn.textContent === "RGB",
    ) as HTMLButtonElement;
    rgbBtn.click();
    expect((handle.element.querySelector(".fui-cp-field--hex") as HTMLElement).hidden).toBe(true);

    const roseDot = handle.element.querySelector('[aria-label="Rose"]') as HTMLButtonElement;
    roseDot.click();
    expect(onCommit).toHaveBeenLastCalledWith("#e11d48");

    handle.update({ value: "#00ff00", previewColor: "oklch(0.5 0.14 140)" });
    expect(handle.element.querySelector(".fui-cp-swatch-split")).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    handle.destroy();
    expect(handle.element.isConnected).toBe(false);
    anchor.remove();
  });
});
