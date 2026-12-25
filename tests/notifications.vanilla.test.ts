import { describe, expect, it } from "vitest";
import { NotificationStore } from "../src/core/notifications.js";
import { createNotificationHistoryDrawer, createToastHost } from "../src/vanilla/index.js";

describe("Notifications (Vanilla)", () => {
  it("renders Style A2 toasts, coalescing badge, countdown rail, and zero title=", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const host = createToastHost({ store, showCountdown: true, density: "compact" });

    host.show({
      tone: "warning",
      title: "Rate Limited",
      message: "Waiting 5 s.",
      coalesceKey: "rate",
      count: 2,
    });

    expect(host.element.querySelector(".fui-toast-card")).not.toBeNull();
    expect(host.element.querySelector(".fui-toast-count")?.textContent).toBe("×2");
    expect(host.element.querySelector(".fui-toast-countdown")).not.toBeNull();
    expect(host.element.querySelectorAll("[title]")).toHaveLength(0);

    host.clear();
    expect(host.element.querySelectorAll(".fui-toast-card")).toHaveLength(0);
    host.destroy();
  });

  it("wires bell badge and slide-over history drawer with Missed filter and zero title=", () => {
    const store = new NotificationStore({ exitMs: 0 });
    const bellBox = document.createElement("div");
    document.body.appendChild(bellBox);

    const drawer = createNotificationHistoryDrawer({
      store,
      bellContainer: bellBox,
      titleBarHeight: 44,
    });

    store.recordMissed({ tone: "error", title: "Failed Task", message: "Exit 1." });
    expect(bellBox.querySelector(".fui-notif-bell-badge")?.textContent).toBe("1");

    drawer.open();
    expect(drawer.drawerElement.hidden).toBe(false);
    expect(drawer.drawerElement.querySelector(".fui-notif-missed-badge")?.textContent).toBe(
      "Missed",
    );
    expect(drawer.drawerElement.querySelectorAll("[title]")).toHaveLength(0);
    expect(bellBox.querySelectorAll("[title]")).toHaveLength(0);

    drawer.destroy();
    bellBox.remove();
  });
});
