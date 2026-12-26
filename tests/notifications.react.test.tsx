import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotificationStore } from "../src/core/notifications.js";
import {
  NotificationBell,
  NotificationHistoryDrawer,
  ToastCard,
  ToastProvider,
  WhatsNewFallbackToast,
  useToast,
} from "../src/react/index.js";

function Trigger() {
  const { show } = useToast();
  return (
    <button
      type="button"
      onClick={() =>
        show({
          tone: "warning",
          title: "VeryLongUnbrokenFilename_WithoutSpaces_2026_FLAC",
          message: "Check required before download.",
          count: 3,
          ttlMs: 5000,
        })
      }
    >
      Fire Toast
    </button>
  );
}

describe("Notifications (React)", () => {
  it("renders Style A2 stack in ToastProvider with countdown rail, custom offset, and zero title=", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const { container } = render(
      <ToastProvider store={store} bottomOffset={72} density="compact" showCountdown>
        <Trigger />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Fire Toast" }));
    const stack = document.body.querySelector(".fui-toast-stack") as HTMLElement;
    expect(stack).not.toBeNull();
    expect(stack.style.getPropertyValue("--fui-toast-bottom")).toBe("72px");
    expect(stack.dataset.fuiToastDensity).toBe("compact");
    expect(screen.getByText("×3")).toBeInTheDocument();
    expect(stack.querySelector(".fui-toast-countdown")).not.toBeNull();
    expect(stack.querySelectorAll("[title]")).toHaveLength(0);
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    act(() => store.clear());
  });

  it("renders desktop Avatar + Tone Dot card with click-to-open and right-click silent dismiss", () => {
    const onOpen = vi.fn();
    const onContextDismiss = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <ToastCard
        variant="desktop"
        tone="error"
        title="Build Failed"
        message="Exit code 2."
        app={{ id: "tcc", name: "Terminal Control Center", shortName: "TCC" }}
        target={{ id: "runs", label: "Runs" }}
        countdownRatio={null}
        onOpen={onOpen}
        onContextDismiss={onContextDismiss}
        onDismiss={onDismiss}
      />,
    );

    const card = screen.getByRole("alert");
    expect(card.querySelector(".fui-toast-avatar-dot")).not.toBeNull();
    expect(card.querySelector(".fui-toast-countdown")).toBeNull();
    expect(card.querySelector(".fui-toast-open-cue")?.textContent).toContain("TCC › Runs");
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledTimes(1);

    fireEvent.contextMenu(card);
    expect(onContextDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("keeps WhatsNewFallbackToast API compatible on top of ToastCard", () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <WhatsNewFallbackToast
        currentVersion="0.4.1"
        previousVersion="0.4.0"
        onOpenWhatsNew={onOpen}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText("Updated to v0.4.1")).toBeInTheDocument();
    expect(screen.getByText("See what changed since v0.4.0.")).toBeInTheDocument();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "What's New" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders NotificationBell 99+ cap and NotificationHistoryDrawer filters, confirm clear, and Escape", () => {
    const onToggle = vi.fn();
    const onClose = vi.fn();
    const onClearAll = vi.fn();
    const onMarkAllRead = vi.fn();
    const { container } = render(
      <>
        <NotificationBell unreadCount={120} open onClick={onToggle} />
        <NotificationHistoryDrawer
          open
          titleBarHeight={56}
          entries={[
            {
              id: 1,
              tone: "warning",
              title: "DND Alert",
              message: "Suppressed in fullscreen.",
              count: 1,
              read: false,
              source: "dnd",
              app: { id: "tsundoku", name: "Tsundoku", shortName: "Tsundoku" },
              target: { id: "pending", label: "Pending" },
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            {
              id: 2,
              tone: "success",
              title: "Sync Complete",
              count: 1,
              read: true,
              source: "in-app",
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
          ]}
          onClose={onClose}
          onClearAll={onClearAll}
          onMarkAllRead={onMarkAllRead}
        />
      </>,
    );

    expect(screen.getByText("99+")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    // Filter to Missed chip (shows only DND entry)
    fireEvent.click(screen.getByRole("button", { name: "Missed" }));
    expect(screen.getByText("DND Alert")).toBeInTheDocument();
    expect(screen.queryByText("Sync Complete")).not.toBeInTheDocument();

    // Mark All Read
    fireEvent.click(screen.getByRole("button", { name: "Mark All Read" }));
    expect(onMarkAllRead).toHaveBeenCalledTimes(1);

    // Inline 2-step Clear All
    fireEvent.click(screen.getByRole("button", { name: "Clear All" }));
    expect(onClearAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Clear" }));
    expect(onClearAll).toHaveBeenCalledTimes(1);

    // Escape closes drawer
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders milestone ToastCard, ToastProvider onSelect routing, and drawer badge/chips", () => {
    const onSelect = vi.fn();
    const store = new NotificationStore({ exitMs: 0 });
    function MilestoneTrigger() {
      const { show } = useToast();
      return (
        <button
          type="button"
          onClick={() =>
            show({
              tone: "warning",
              title: "Koma Work Cycle",
              message: "One task deferred for review.",
              cardStyle: "milestone",
              badge: "Needs Attention",
              chips: [
                { label: "Done", value: 1, tone: "success" },
                { label: "Deferred", value: 1, tone: "warning" },
              ],
              ttlMs: null,
              target: { id: "project:koma", label: "Koma" },
            })
          }
        >
          Trigger Milestone
        </button>
      );
    }

    const { container } = render(
      <ToastProvider store={store} onSelect={onSelect}>
        <MilestoneTrigger />
        <NotificationHistoryDrawer
          open
          entries={[
            {
              id: 1,
              tone: "warning",
              title: "Koma Work Cycle",
              cardStyle: "milestone",
              badge: "Needs Attention",
              chips: [{ label: "Deferred", value: 1, tone: "warning" }],
              count: 1,
              read: false,
              source: "dnd",
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
          ]}
          onClose={() => {}}
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger Milestone" }));
    const card = document.body.querySelector(".fui-toast-card") as HTMLElement;
    expect(card.dataset.cardStyle).toBe("milestone");
    expect(card.dataset.tone).toBe("warning");
    expect(card.querySelector(".fui-toast-badge")?.textContent).toBe("Needs Attention");
    expect(card.querySelectorAll(".fui-toast-chip")).toHaveLength(2);
    expect(card.querySelector(".fui-toast-countdown")).toBeNull();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);
    expect(document.body.querySelector(".fui-notif-tone-chip")?.textContent).toBe(
      "Needs Attention",
    );

    fireEvent.click(card);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].target).toEqual({ id: "project:koma", label: "Koma" });
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });
});
