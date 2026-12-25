import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { clearRegisteredChangelogIcons, parseChangelog, registerChangelogIcons } from "../src/core/index.js";
import {
  WhatsNewAboutRow,
  WhatsNewFallbackToast,
  WhatsNewModal,
} from "../src/react/index.js";

const releases = parseChangelog(`
## 0.3.0 · 2026-12-20

**Update extension first.**

Main intro copy.

### Features

- **Card One** - First card description. <!-- icon: languages -->
- **Card Two** - Second card description. <!-- icon: unknown-missing-icon -->

### Fixed

- **Rail Fix** - Renders inside a single-item left-rail. <!-- icon: wrench -->

### Improved

- **Row Imp** - Uses hyphen separator when mixed with unlabeled bullets.
- Plain unlabeled improvement bullet.

## 0.2.9 · 2026-12-18

### Features

- **Single Feature** - Full-width bordered feature card.

## 0.2.8 · 2026-12-15

### Features

- Plain unlabeled feature bullet.
`);

describe("WhatsNewModal (React)", () => {
  it("renders Icon + Divider headers, feature cards, B2 left-rail cards, fallback rows, inline icons, and no title=", () => {
    const onClose = vi.fn();
    const onOpenHistory = vi.fn();
    const { container } = render(
      <WhatsNewModal
        mode="post-update"
        appName="Tsundoku"
        repoUrl="https://github.com/Fuzen777/Tsundoku"
        currentVersion="0.3.0"
        previousVersion="0.2.9"
        releases={[releases[0]]}
        onClose={onClose}
        onOpenHistory={onOpenHistory}
      />,
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Card One")).toBeInTheDocument();
    expect(screen.getByText("Update extension first.")).toBeInTheDocument();
    // Icon + Divider headers
    expect(container.querySelectorAll(".fui-kind-heading-icon")).toHaveLength(3);
    expect(container.querySelectorAll(".fui-group-rule")).toHaveLength(3);
    // Built-in icon renders for Card One and Rail Fix; unknown icon omits silently on Card Two
    expect(screen.getByText("Card One").closest(".fui-item-title-row")?.querySelector(".fui-item-icon")).not.toBeNull();
    expect(screen.getByText("Card Two").closest(".fui-item-title-row")).toBeNull();
    // Single-item labeled non-Feature renders as full-width B2 left-rail card
    expect(container.querySelectorAll(".fui-rail-grid--single .fui-rail-card")).toHaveLength(1);
    expect(screen.getByText("Rail Fix").closest(".fui-item-title-row")?.querySelector(".fui-item-icon")).not.toBeNull();
    // Mixed labeled + unlabeled group falls back to hyphen bullet rows ("Label - Definition")
    const row = screen.getByText("Row Imp").closest(".fui-note-content");
    expect(row?.textContent).toBe("Row Imp - Uses hyphen separator when mixed with unlabeled bullets.");
    // Zero native title= attributes
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Full Changelog" }));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders single-item Features full-width and supports icons, registry, and resolveIcon precedence", () => {
    clearRegisteredChangelogIcons();
    registerChangelogIcons({ "custom-reg": '<svg data-testid="reg-svg"></svg>' });
    const iconRelease = parseChangelog(`
## 1.2.0 · 2026-12-25
### Features
- **Solo Feature** - Full-width card. <!-- icon: custom-reg -->
`);

    const { container, rerender } = render(
      <WhatsNewModal
        mode="post-update"
        appName="Koma"
        currentVersion="1.2.0"
        releases={iconRelease}
        onClose={() => {}}
      />,
    );
    expect(container.querySelectorAll(".fui-feature-grid--single .fui-feature-card")).toHaveLength(1);
    expect(container.querySelector('[data-testid="reg-svg"]')).not.toBeNull();

    rerender(
      <WhatsNewModal
        mode="post-update"
        appName="Koma"
        currentVersion="1.2.0"
        releases={iconRelease}
        icons={{ "custom-reg": '<svg data-testid="prop-svg"></svg>' }}
        onClose={() => {}}
      />,
    );
    expect(container.querySelector('[data-testid="prop-svg"]')).not.toBeNull();

    rerender(
      <WhatsNewModal
        mode="post-update"
        appName="Koma"
        currentVersion="1.2.0"
        releases={iconRelease}
        icons={{ "custom-reg": '<svg data-testid="prop-svg"></svg>' }}
        resolveIcon={() => <svg data-testid="resolver-svg" />}
        onClose={() => {}}
      />,
    );
    expect(container.querySelector('[data-testid="resolver-svg"]')).not.toBeNull();
    clearRegisteredChangelogIcons();
  });

  it("renders multi-patch accordion and falls back unlabeled features to list rows", () => {
    render(
      <WhatsNewModal
        mode="post-update"
        appName="Koma"
        currentVersion="0.3.0"
        previousVersion="0.2.7"
        releases={releases}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("3 releases since v0.2.7")).toBeInTheDocument();
    const thirdTrigger = screen.getByRole("button", { name: /v0\.2\.8/i });
    expect(thirdTrigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(thirdTrigger);
    expect(thirdTrigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Plain unlabeled feature bullet.")).toBeInTheDocument();
  });

  it("filters history mode and shows Empty State with Clear Filters", () => {
    render(
      <WhatsNewModal
        mode="history"
        appName="Tsundoku"
        currentVersion="0.3.0"
        releases={releases}
        onClose={() => {}}
      />,
    );

    const search = screen.getByLabelText("Search Versions or Changes");
    fireEvent.change(search, { target: { value: "does-not-exist" } });
    expect(screen.getByText("No Matching Releases")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(screen.getByRole("button", { name: /v0\.3\.0/i })).toBeInTheDocument();
  });

  it("renders all 5 Update Offer phases", () => {
    const onInstall = vi.fn();
    const onCancel = vi.fn();
    const onRetry = vi.fn();

    const { rerender } = render(
      <WhatsNewModal
        mode="offer"
        appName="Tsundoku"
        repoUrl="https://github.com/Fuzen777/Tsundoku"
        currentVersion="0.3.0"
        releases={[releases[0]]}
        offer={{ phase: "available", targetVersion: "0.3.1", releaseDate: "2026-12-24", sizeBytes: 1024 * 1024 * 10 }}
        onClose={() => {}}
        onInstallUpdate={onInstall}
        onCancelDownload={onCancel}
        onRetryUpdate={onRetry}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Install & Restart" }));
    expect(onInstall).toHaveBeenCalledTimes(1);

    rerender(
      <WhatsNewModal
        mode="offer"
        appName="Tsundoku"
        currentVersion="0.3.0"
        releases={[releases[0]]}
        offer={{ phase: "downloading", targetVersion: "0.3.1", releaseDate: "2026-12-24", sizeBytes: 1000, downloadedBytes: 500 }}
        onClose={() => {}}
        onCancelDownload={onCancel}
      />,
    );
    expect(screen.getByText(/50%/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <WhatsNewModal
        mode="offer"
        appName="Tsundoku"
        currentVersion="0.3.0"
        releases={[releases[0]]}
        offer={{ phase: "ready", targetVersion: "0.3.1", releaseDate: "2026-12-24" }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("Signature Verified")).toBeInTheDocument();

    rerender(
      <WhatsNewModal
        mode="offer"
        appName="Tsundoku"
        repoUrl="https://github.com/Fuzen777/Tsundoku"
        currentVersion="0.3.0"
        releases={[releases[0]]}
        offer={{ phase: "portable", targetVersion: "0.3.1", releaseDate: "2026-12-24" }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "Download Release" })).toBeInTheDocument();

    rerender(
      <WhatsNewModal
        mode="offer"
        appName="Tsundoku"
        currentVersion="0.3.0"
        releases={[releases[0]]}
        offer={{ phase: "failed", targetVersion: "0.3.1", releaseDate: "2026-12-24", errorDetail: "HTTP 504" }}
        onClose={() => {}}
        onRetryUpdate={onRetry}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("HTTP 504");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders About row and fallback toast", () => {
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    const onDismiss = vi.fn();

    render(
      <>
        <WhatsNewAboutRow
          appName="Koma"
          version="0.2.0"
          hasUnseen
          autoOpen
          onOpenWhatsNew={onOpen}
          onToggleAutoOpen={onToggle}
        />
        <WhatsNewFallbackToast
          currentVersion="0.2.0"
          previousVersion="0.1.9"
          onOpenWhatsNew={onOpen}
          onDismiss={onDismiss}
        />
      </>,
    );

    expect(screen.getByLabelText("Unseen updates")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Show What's New After Updating" }));
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders expanded Recap Milestone Drawer with Surface Mini-Cards and legacy fallback", () => {
    const majorReleases = parseChangelog(`
## 1.0.0 · 2026-12-21

### Recap

- **Milestone One** - First big highlight.
- Legacy unlabeled highlight line.

### Features

- **Added Thing** - Works cleanly.
`);

    const { container } = render(
      <WhatsNewModal
        mode="post-update"
        appName="Kotodama"
        currentVersion="1.0.0"
        previousVersion="0.9.0"
        releases={majorReleases}
        onClose={() => {}}
      />,
    );

    const drawerToggle = screen.getByRole("button", { name: /Recap.*Major release highlights/i });
    expect(drawerToggle).toHaveAttribute("aria-expanded", "true");
    expect(drawerToggle).toHaveTextContent("Hide ▴");
    // No trailing divider rule inside Recap drawer header
    expect(drawerToggle.querySelector(".fui-group-rule")).toBeNull();
    expect(drawerToggle.querySelector(".fui-kind-heading-icon")).not.toBeNull();
    expect(container.querySelectorAll(".fui-recap-card")).toHaveLength(2);
    expect(container.querySelectorAll(".fui-recap-card--unlabeled")).toHaveLength(1);
    expect(screen.getByText("Milestone One")).toBeInTheDocument();
    expect(screen.getByText("Legacy unlabeled highlight line.")).toBeInTheDocument();

    fireEvent.click(drawerToggle);
    expect(drawerToggle).toHaveAttribute("aria-expanded", "false");
    expect(drawerToggle).toHaveTextContent("Expand ▾");
  });

  it("shows only present category filter chips in History mode", () => {
    const { rerender } = render(
      <WhatsNewModal
        mode="history"
        appName="Tsundoku"
        currentVersion="0.3.0"
        releases={releases}
        onClose={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "All" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Features" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Improved" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fixed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upgrading" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Breaking" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recap" })).not.toBeInTheDocument();
    // Filter chips render icons instead of dots
    expect(screen.getByRole("button", { name: "Features" }).querySelector(".fui-filter-chip-icon")).not.toBeNull();

    const withUpgradeAndRecap = parseChangelog(`
## 1.0.0 · 2026-12-21
### Recap
- **Big Release** - Major update.
### Upgrading
- **Rescan Library** - Run a one-time scan after updating.
`);

    rerender(
      <WhatsNewModal
        mode="history"
        appName="Tsundoku"
        currentVersion="1.0.0"
        releases={withUpgradeAndRecap}
        onClose={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "Recap" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upgrading" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Features" })).not.toBeInTheDocument();
  });
});
