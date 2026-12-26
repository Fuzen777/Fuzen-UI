import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastOverlay } from "../src/tauri/react/ToastOverlay.js";

const mockInvoke = vi.fn();
const mockListen = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

describe("ToastOverlay IPC hygiene", () => {
  let resizeCallback: ResizeObserverCallback | null = null;
  let observedHeight = 96;
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

  beforeEach(() => {
    vi.useFakeTimers();
    mockInvoke.mockReset();
    mockListen.mockReset();
    resizeCallback = null;
    observedHeight = 96;

    mockListen.mockResolvedValue(() => {});
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "br",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [
          {
            id: 7,
            tone: "info",
            title: "Build Ready",
            message: "Finished.",
            count: 1,
            revision: 0,
            ttlMs: 160,
          },
        ];
      }
      return undefined;
    });

    globalThis.ResizeObserver = class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };

    HTMLElement.prototype.getBoundingClientRect = function mockRect() {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: observedHeight,
        right: 360,
        width: 360,
        height: observedHeight,
        toJSON: () => ({}),
      } as DOMRect;
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.ResizeObserver = originalResizeObserver;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it("invokes dismiss_notification only once when TTL expires without backend echo", async () => {
    render(<ToastOverlay manageTooltips={false} />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(800);
    });

    const dismissCalls = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|dismiss_notification",
    );
    expect(dismissCalls).toHaveLength(1);
    expect(dismissCalls[0]).toEqual([
      "plugin:fuzen-notifications|dismiss_notification",
      { id: 7 },
    ]);
  });

  it("deduplicates resize_overlay IPC calls for unchanged heights", async () => {
    render(<ToastOverlay manageTooltips={false} />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(resizeCallback).not.toBeNull();
    act(() => {
      resizeCallback!([], {} as ResizeObserver);
      resizeCallback!([], {} as ResizeObserver);
    });

    observedHeight = 148;
    act(() => {
      resizeCallback!([], {} as ResizeObserver);
      resizeCallback!([], {} as ResizeObserver);
    });

    const resizeCalls = mockInvoke.mock.calls.filter(
      ([cmd]) => cmd === "plugin:fuzen-notifications|resize_overlay",
    );
    expect(resizeCalls).toEqual([
      ["plugin:fuzen-notifications|resize_overlay", { height: 96 }],
      ["plugin:fuzen-notifications|resize_overlay", { height: 148 }],
    ]);
  });

  it("renders milestone card metadata and plays completion chime once even when config.sound is false", async () => {
    const startMock = vi.fn();
    const stopMock = vi.fn();
    const connectMock = vi.fn();
    const originalAudioContext = globalThis.AudioContext;
    globalThis.AudioContext = class MockAudioContext {
      currentTime = 0;
      state = "running";
      destination = {};
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: connectMock,
          start: startMock,
          stop: stopMock,
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: connectMock,
        };
      }
      resume() {
        return Promise.resolve();
      }
    } as unknown as typeof AudioContext;

    let changedHandler: ((event: { payload: unknown }) => void) | null = null;
    mockListen.mockImplementation(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
      if (eventName === "fuzen-notifications://changed") {
        changedHandler = handler;
      }
      return () => {};
    });

    const milestoneItem = {
      id: 42,
      tone: "success",
      title: "Koma Work Cycle",
      message: "Completed 2 tasks.",
      cardStyle: "milestone",
      badge: "Cycle Done",
      chips: [
        { label: "Done", value: 2, tone: "success" },
        { label: "Left", value: 0, tone: "neutral" },
      ],
      sound: "completion",
      count: 1,
      revision: 0,
      ttlMs: null,
    };

    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "plugin:fuzen-notifications|get_overlay_config") {
        return {
          corner: "br",
          showCountdown: true,
          sound: false,
          overlayUrl: "index.html?window=fuzen-toasts",
        };
      }
      if (cmd === "plugin:fuzen-notifications|get_notifications") {
        return [milestoneItem];
      }
      return undefined;
    });

    try {
      const { container } = render(<ToastOverlay manageTooltips={false} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      const card = container.querySelector(".fui-toast-card") as HTMLElement;
      expect(card).not.toBeNull();
      expect(card.dataset.cardStyle).toBe("milestone");
      expect(card.querySelector(".fui-toast-badge")?.textContent).toBe("Cycle Done");
      expect(card.querySelectorAll(".fui-toast-chip")).toHaveLength(2);
      expect(card.querySelector(".fui-toast-countdown")).toBeNull();
      expect(startMock).toHaveBeenCalledTimes(3);

      // Re-emitting the same id:revision snapshot must not replay the chime.
      act(() => {
        changedHandler?.({ payload: [milestoneItem] });
      });
      expect(startMock).toHaveBeenCalledTimes(3);
    } finally {
      globalThis.AudioContext = originalAudioContext;
    }
  });
});
