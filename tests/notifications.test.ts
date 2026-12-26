import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ACTION_TOAST_TTL_MS,
  DEFAULT_TOAST_TTL_MS,
  NotificationStore,
  filterNotificationHistory,
} from "../src/core/notifications.js";

function createFakeClock() {
  let current = 1_000;
  let nextHandle = 1;
  const scheduled = new Map<number, { at: number; cb: () => void }>();

  const now = () => current;
  const setTimeoutFn = (cb: () => void, ms: number) => {
    const handle = nextHandle++;
    scheduled.set(handle, { at: current + ms, cb });
    return handle as unknown as ReturnType<typeof setTimeout>;
  };
  const clearTimeoutFn = (handle: ReturnType<typeof setTimeout>) => {
    scheduled.delete(handle as unknown as number);
  };
  const advance = (ms: number) => {
    const target = current + ms;
    while (true) {
      let nextKey: number | null = null;
      let nextAt = Infinity;
      for (const [key, entry] of scheduled) {
        if (entry.at <= target && entry.at < nextAt) {
          nextAt = entry.at;
          nextKey = key;
        }
      }
      if (nextKey === null) break;
      const entry = scheduled.get(nextKey)!;
      scheduled.delete(nextKey);
      current = entry.at;
      entry.cb();
    }
    current = target;
  };

  return { now, setTimeoutFn, clearTimeoutFn, advance };
}

describe("NotificationStore", () => {
  it("coalesces matching keys within the 1s window and supports key-and-title scope", () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      exitMs: 0,
    });

    const id1 = store.push({
      tone: "info",
      title: "Added to Pending",
      message: "1 link added.",
      coalesceKey: "pending",
      coalescedCopy: (count) => ({
        title: "Added to Pending",
        message: `${count} links added.`,
      }),
    });
    clock.advance(400);
    const id2 = store.push({
      tone: "info",
      title: "Added to Pending",
      message: "ignored",
      coalesceKey: "pending",
      count: 3,
    });
    expect(id2).toBe(id1);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    expect(store.getSnapshot().toasts[0].count).toBe(4);
    expect(store.getSnapshot().toasts[0].revision).toBe(1);
    expect(store.getSnapshot().toasts[0].message).toBe("4 links added.");

    // key-and-title scope keeps distinct titles separate.
    store.push({
      tone: "warning",
      title: "DRM Protected",
      coalesceKey: "ext",
      coalesceScope: "key-and-title",
    });
    clock.advance(200);
    store.push({
      tone: "warning",
      title: "Left to Browser",
      coalesceKey: "ext",
      coalesceScope: "key-and-title",
    });
    expect(store.getSnapshot().toasts).toHaveLength(3);

    // After the 1s window expires, matching key opens a new card.
    clock.advance(1200);
    const id3 = store.push({
      tone: "info",
      title: "Added to Pending",
      coalesceKey: "pending",
    });
    expect(id3).not.toBe(id1);
    expect(store.getSnapshot().toasts).toHaveLength(4);
  });

  it("evicts oldest non-sticky toast beyond maxVisible", () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      maxVisible: 5,
      exitMs: 0,
    });

    store.push({ tone: "error", title: "Sticky Error", ttlMs: null });
    for (let i = 1; i <= 5; i++) {
      store.push({ tone: "info", title: `Item ${i}` });
    }
    const titles = store.getSnapshot().toasts.map((t) => t.title);
    expect(titles).toEqual(["Sticky Error", "Item 2", "Item 3", "Item 4", "Item 5"]);
  });

  it("pauses all timers on hover, tracks countdown ratios, and clears pause on dismiss", () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      exitMs: 0,
    });

    const id = store.push({ tone: "info", title: "Saved" });
    expect(DEFAULT_TOAST_TTL_MS).toBe(5000);
    clock.advance(2000);
    const midRatio = store.getCountdownRatio(store.getSnapshot().toasts[0], clock.now());
    expect(midRatio).toBeCloseTo(0.6, 2);

    store.setPaused(true);
    clock.advance(10_000);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    expect(store.getCountdownRatio(store.getSnapshot().toasts[0], clock.now())).toBeCloseTo(0.6, 2);

    // Dismissing the hovered toast immediately clears pause so future toasts don't stall.
    store.dismiss(id);
    expect(store.getSnapshot().paused).toBe(false);

    store.push({ tone: "success", title: "Next" });
    clock.advance(5000);
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });

  it("runs async actions with busy spinner, dismisses on resolve, and morphs to sticky error on reject", async () => {
    const clock = createFakeClock();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      exitMs: 0,
    });

    let resolveOk!: () => void;
    const okId = store.push({
      tone: "info",
      title: "Removed Item",
      action: {
        label: "Undo",
        onClick: () =>
          new Promise<void>((resolve) => {
            resolveOk = resolve;
          }),
      },
    });
    expect(store.getSnapshot().toasts[0].ttlMs).toBe(DEFAULT_ACTION_TOAST_TTL_MS);

    const runOk = store.runAction(okId);
    expect(store.getSnapshot().toasts[0].actionBusy).toBe(true);
    clock.advance(30_000);
    expect(store.getSnapshot().toasts).toHaveLength(1);
    resolveOk();
    await runOk;
    expect(store.getSnapshot().toasts).toHaveLength(0);

    let attempt = 0;
    const failId = store.push({
      tone: "info",
      title: "Moved Work",
      action: {
        label: "Undo",
        onClick: async () => {
          attempt += 1;
          if (attempt === 1) throw new Error("Locked");
        },
        describeError: () => ({
          title: "Undo Failed",
          message: "File is open elsewhere.",
          detail: "Close preview pane and retry.",
        }),
      },
    });
    await store.runAction(failId);
    const failed = store.getSnapshot().toasts[0];
    expect(failed.tone).toBe("error");
    expect(failed.title).toBe("Undo Failed");
    expect(failed.ttlMs).toBeNull();
    expect(failed.action?.label).toBe("Retry");
    expect(failed.action?.variant).toBe("danger");

    await store.runAction(failId);
    expect(store.getSnapshot().toasts).toHaveLength(0);
  });

  it("tracks history buffer, missed DND alerts, unread count, and plays sound only when enabled", () => {
    const clock = createFakeClock();
    const chime = vi.fn();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      playSoundFn: chime,
      maxHistory: 3,
      exitMs: 0,
    });

    store.push({ tone: "info", title: "One" });
    expect(chime).not.toHaveBeenCalled();

    store.configure({ sound: true });
    store.push({ tone: "warning", title: "Two" });
    expect(chime).toHaveBeenCalledWith("warning");

    store.recordMissed({ tone: "error", title: "Three" });
    store.recordMissed({ tone: "success", title: "Four" });
    expect(store.getSnapshot().history).toHaveLength(3);
    expect(store.getUnreadCount()).toBe(3);
    expect(filterNotificationHistory(store.getSnapshot().history, "missed")).toHaveLength(2);
    expect(filterNotificationHistory(store.getSnapshot().history, "issues")).toHaveLength(2);

    store.markAllRead();
    expect(store.getUnreadCount()).toBe(0);
    store.clearHistory();
    expect(store.getSnapshot().history).toHaveLength(0);
  });

  it("preserves milestone metadata and honors per-notification sound presets", () => {
    const clock = createFakeClock();
    const chime = vi.fn();
    const completionChime = vi.fn();
    const store = new NotificationStore({
      now: clock.now,
      setTimeoutFn: clock.setTimeoutFn,
      clearTimeoutFn: clock.clearTimeoutFn,
      playSoundFn: chime,
      playCompletionSoundFn: completionChime,
      sound: false,
      exitMs: 0,
    });

    store.push({
      tone: "success",
      title: "Koma Work Cycle",
      cardStyle: "milestone",
      badge: "Cycle Done",
      chips: [
        { label: "Done", value: 2, tone: "success" },
        { label: "Deferred", value: 1, tone: "warning" },
      ],
      sound: "completion",
      ttlMs: null,
    });
    expect(completionChime).toHaveBeenCalledTimes(1);
    expect(chime).not.toHaveBeenCalled();

    const snap = store.getSnapshot();
    expect(snap.toasts[0].cardStyle).toBe("milestone");
    expect(snap.toasts[0].badge).toBe("Cycle Done");
    expect(snap.toasts[0].chips).toHaveLength(2);
    expect(snap.history[0].cardStyle).toBe("milestone");
    expect(snap.history[0].badge).toBe("Cycle Done");
    expect(snap.history[0].chips).toHaveLength(2);

    store.configure({ sound: true });
    store.push({
      tone: "info",
      title: "Muted Milestone",
      sound: "none",
    });
    expect(chime).not.toHaveBeenCalled();
    expect(completionChime).toHaveBeenCalledTimes(1);
  });
});
