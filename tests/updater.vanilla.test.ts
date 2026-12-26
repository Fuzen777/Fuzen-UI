import { describe, expect, it, vi } from "vitest";
import type { UpdaterSnapshot } from "../src/core/updater.js";
import { createTitleBarUpdateButton, createWhatsNewAboutCard } from "../src/vanilla/index.js";

function sampleSnapshot(overrides: Partial<UpdaterSnapshot> = {}): UpdaterSnapshot {
  return {
    phase: "available",
    mode: "notify",
    copyKind: "portable",
    canSelfUpdate: true,
    blockedReason: null,
    currentVersion: "0.3.0",
    targetVersion: "0.4.0",
    sizeBytes: 2000,
    downloadedBytes: 500,
    sourceLabel: "Signed Portable Zip",
    ...overrides,
  };
}

describe("vanilla updater components", () => {
  it("renders unified card with segmented control and handles read-only disabling", () => {
    const onChangeMode = vi.fn();
    const card = createWhatsNewAboutCard({
      appName: "Markdown BBCode",
      version: "0.3.1",
      autoOpen: true,
      onOpenWhatsNew: () => {},
      onToggleAutoOpen: () => {},
      updater: {
        snapshot: sampleSnapshot({ canSelfUpdate: false, mode: "auto" }),
        onCheckNow: () => {},
        onViewUpdate: () => {},
        onDownloadAndInstall: () => {},
        onCancelDownload: () => {},
        onRestartToUpdate: () => {},
        onRetry: () => {},
        onOpenReleasePage: () => {},
        onChangeMode,
      },
    });

    const radios = Array.from(card.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(radios).toHaveLength(4);
    expect(radios[1]?.getAttribute("aria-checked")).toBe("true");
    expect(radios[2]?.disabled).toBe(true);
    expect(radios[3]?.disabled).toBe(true);
    expect(card.querySelector("[title]")).toBeNull();

    radios[0]?.click();
    expect(onChangeMode).toHaveBeenCalledWith("manual");
  });

  it("renders orphaned install recovery actions in vanilla about card", () => {
    const onSwitchToPortable = vi.fn();
    const onRepairInstallation = vi.fn();
    const card = createWhatsNewAboutCard({
      appName: "Kagen",
      version: "0.1.3",
      autoOpen: true,
      onOpenWhatsNew: () => {},
      onToggleAutoOpen: () => {},
      updater: {
        snapshot: sampleSnapshot({
          copyKind: "orphanedInstall",
          canSelfUpdate: false,
          phase: "upToDate",
        }),
        onCheckNow: () => {},
        onViewUpdate: () => {},
        onDownloadAndInstall: () => {},
        onCancelDownload: () => {},
        onRestartToUpdate: () => {},
        onRetry: () => {},
        onSwitchToPortable,
        onRepairInstallation,
        onChangeMode: () => {},
      },
    });

    expect(card.textContent).toContain("Repair Needed");
    expect(card.textContent).toContain("Installation registration is missing.");
    const buttons = Array.from(card.querySelectorAll("button"));
    buttons.find((b) => b.textContent === "Switch to Portable")?.click();
    buttons.find((b) => b.textContent === "Repair Install")?.click();
    expect(onSwitchToPortable).toHaveBeenCalledOnce();
    expect(onRepairInstallation).toHaveBeenCalledOnce();
  });

  it("updates vanilla TitleBarUpdateButton across phases", () => {
    const onClick = vi.fn();
    const handle = createTitleBarUpdateButton({
      snapshot: sampleSnapshot({ phase: "upToDate" }),
      onClick,
    });
    expect(handle.element.hidden).toBe(true);

    handle.update(sampleSnapshot({ phase: "available" }));
    expect(handle.element.hidden).toBe(false);
    expect(handle.element.querySelector(".fui-titlebar-update-dot")).not.toBeNull();

    handle.update(sampleSnapshot({ phase: "downloading" }));
    expect(handle.element.textContent).toContain("25%");

    handle.update(sampleSnapshot({ phase: "ready" }));
    expect(handle.element.textContent).toContain("Restart");
    handle.element.querySelector("button")?.click();
    expect(onClick).toHaveBeenCalledOnce();

    handle.destroy();
  });
});
