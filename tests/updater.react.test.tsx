import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UpdaterSnapshot } from "../src/core/updater.js";
import { TitleBarUpdateButton, WhatsNewAboutCard, WhatsNewAboutRow } from "../src/react/index.js";

function makeSnapshot(overrides: Partial<UpdaterSnapshot> = {}): UpdaterSnapshot {
  return {
    phase: "available",
    mode: "download",
    copyKind: "installed",
    canSelfUpdate: true,
    blockedReason: null,
    currentVersion: "0.3.0",
    targetVersion: "0.4.0",
    releaseDate: "2026-12-26",
    notes: "### Features\n\n- **Auto** - Quiet updates.",
    sizeBytes: 10_000_000,
    downloadedBytes: 4_300_000,
    sourceLabel: "Signed Installer",
    lastCheckedAt: "2026-12-26T00:00:00Z",
    errorMessage: null,
    errorDetail: null,
    lastResult: null,
    ...overrides,
  };
}

describe("WhatsNewAboutRow / WhatsNewAboutCard", () => {
  it("stays backward-compatible when updater prop is omitted", () => {
    render(
      <WhatsNewAboutRow
        appName="Tsundoku"
        version="0.3.0"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
      />,
    );
    expect(screen.getByText("v0.3.0")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Automatic Updates" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check Now" })).not.toBeInTheDocument();
  });

  it("renders Unified Card with segmented control, copy badge, and phase actions", () => {
    const onChangeMode = vi.fn();
    const onCheckNow = vi.fn();
    const onDownloadAndInstall = vi.fn();
    const onViewUpdate = vi.fn();

    render(
      <WhatsNewAboutCard
        appName="Tsundoku"
        version="0.3.0"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({ copyKind: "portable", sourceLabel: "Signed Portable Zip" }),
          idleActivityDetail: "no active downloads",
          onCheckNow,
          onViewUpdate,
          onDownloadAndInstall,
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onChangeMode,
        }}
      />,
    );

    expect(screen.getByText("v0.3.0")).toBeInTheDocument();
    expect(screen.getByText("Portable")).toBeInTheDocument();
    expect(screen.getByText("Tsundoku v0.4.0 is available")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Download" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("radio", { name: "Auto" }));
    expect(onChangeMode).toHaveBeenCalledWith("auto");

    fireEvent.click(screen.getByRole("button", { name: "Check Now" }));
    expect(onCheckNow).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "View Update" }));
    expect(onViewUpdate).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Download & Install" }));
    expect(onDownloadAndInstall).toHaveBeenCalledOnce();
  });

  it("disables Download and Auto and clamps selection on read-only copies", () => {
    render(
      <WhatsNewAboutCard
        appName="Hodoku"
        version="0.1.21"
        autoOpen={false}
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            canSelfUpdate: false,
            mode: "auto",
            blockedReason: "Folder C:\\Program Files\\Hodoku is not writable.",
          }),
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onOpenReleasePage: () => {},
          onChangeMode: () => {},
        }}
      />,
    );

    expect(screen.getByText("Read-Only")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Manual" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "Notify" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Download" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Auto" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Release Page" })).toBeInTheDocument();
  });

  it("renders dynamic idleTimeoutSecs copy in ready banner and Auto mode description", () => {
    render(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.0"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            phase: "ready",
            mode: "auto",
            idleTimeoutSecs: 45,
          }),
          idleActivityDetail: "Google Drive sync",
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onChangeMode: () => {},
        }}
      />,
    );

    expect(
      screen.getByText("Will install on next launch, or quietly after 45s unfocused."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Downloads in the background and restarts quietly after 45s unfocused once Google Drive sync is idle (never steals focus).",
      ),
    ).toBeInTheDocument();
  });

  it("renders orphaned install recovery actions, download progress, and failure fallback", () => {
    const onSwitchToPortable = vi.fn();
    const onRepairInstallation = vi.fn();

    const { rerender } = render(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.3"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            copyKind: "orphanedInstall",
            canSelfUpdate: false,
            phase: "upToDate",
            blockedReason: "This folder has an uninstaller, but Windows no longer lists it as installed.",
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
        }}
      />,
    );

    expect(screen.getByText("Repair Needed")).toBeInTheDocument();
    expect(screen.getByText("Installation registration is missing.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch to Portable" }));
    expect(onSwitchToPortable).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Repair Install" }));
    expect(onRepairInstallation).toHaveBeenCalledOnce();

    rerender(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.3"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            copyKind: "orphanedInstall",
            canSelfUpdate: false,
            phase: "downloading",
            targetVersion: "0.1.3",
            downloadedBytes: 5_000_000,
            sizeBytes: 10_000_000,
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
        }}
      />,
    );
    expect(screen.getAllByText("Downloading v0.1.3…")).toHaveLength(2);

    rerender(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.3"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            copyKind: "orphanedInstall",
            canSelfUpdate: false,
            phase: "failed",
            errorMessage: "Couldn't download the installer to repair this installation.",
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
        }}
      />,
    );
    expect(screen.getByRole("button", { name: "Switch to Portable" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRepairInstallation).toHaveBeenCalledTimes(2);
  });
});

describe("TitleBarUpdateButton (Option B)", () => {
  it("hides on upToDate and checking, and renders icon+dot, %, Restart, and failed states", () => {
    const onClick = vi.fn();
    const { rerender, container } = render(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "upToDate" })} onClick={onClick} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "checking" })} onClick={onClick} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "available" })} onClick={onClick} />,
    );
    expect(screen.getByRole("button", { name: /v0\.4\.0 available/i })).toBeInTheDocument();
    expect(container.querySelector(".fui-titlebar-update-dot")).not.toBeNull();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "downloading" })} onClick={onClick} />,
    );
    expect(screen.getByText("43%")).toBeInTheDocument();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "ready" })} onClick={onClick} />,
    );
    const restartBtn = screen.getByRole("button", { name: "Restart" });
    fireEvent.click(restartBtn);
    expect(onClick).toHaveBeenCalledOnce();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "failed" })} onClick={onClick} />,
    );
    expect(screen.getByRole("button", { name: "Update failed" })).toBeInTheDocument();
  });
});
