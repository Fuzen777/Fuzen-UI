import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseChangelog } from "../src/core/index.js";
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

- **Card One** - First card description.
- **Card Two** - Second card description.

### Fixed

- **Row Fix** - Uses hyphen separator.

## 0.2.9 · 2026-12-18

### Features

- Plain unlabeled feature bullet.
`);

describe("WhatsNewModal (React)", () => {
  it("renders single post-update release with feature cards, hyphen bullet rows, and no title=", () => {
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
    // Bullet row MUST render as "Label - Definition" (no colon)
    const row = screen.getByText("Row Fix").closest(".fui-note-content");
    expect(row?.textContent).toBe("Row Fix - Uses hyphen separator.");
    // Zero native title= attributes
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Full Changelog" }));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders multi-patch accordion and falls back unlabeled features to list rows", () => {
    render(
      <WhatsNewModal
        mode="post-update"
        appName="Koma"
        currentVersion="0.3.0"
        previousVersion="0.2.8"
        releases={releases}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("2 releases since v0.2.8")).toBeInTheDocument();
    const secondTrigger = screen.getByRole("button", { name: /v0\.2\.9/i });
    expect(secondTrigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(secondTrigger);
    expect(secondTrigger).toHaveAttribute("aria-expanded", "true");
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
    expect(screen.getByRole("button", { name: "Fixed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upgrading" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Breaking" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recap" })).not.toBeInTheDocument();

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
