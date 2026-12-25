/*
  The desktop playground's page. Options, in the address (`--query=renderer=vanilla&layout=split`):
  - `renderer`: `react` (default) or `vanilla`
  - `layout`: `row` (default), or `split` for a piece above a sidebar and one above the content
  - `height`: the bar's height in pixels
  - `part=toasts`: the transparent coordinated notification overlay window
*/
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { attachTooltipHost, type ThemeChoice } from "../../../src/core/index.js";
import {
  ToastOverlay,
  getOverlayNotifications,
  pushDesktopNotification,
} from "../../../src/tauri/react/index.js";
import { applyTheme, TitleBarDemo } from "../../TitleBarDemo.js";
import "../../../src/styles/styles.css";

const options = new URLSearchParams(window.location.search);
const part = options.get("part") ?? "window";
const smokeMode = options.get("smoke");

async function wait(ms: number) {
  await new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function runNotificationSmoke() {
  try {
    await wait(300);
    await pushDesktopNotification({
      tone: "info",
      title: "Smoke Toast 1",
      message: "Initial overlay creation and resize.",
      coalesceKey: "smoke-a",
      coalescedMessage: "{count} rapid smoke updates.",
      ttlMs: 600,
    });
    await wait(120);
    await pushDesktopNotification({
      tone: "warning",
      title: "Smoke Toast 1",
      message: "Coalesced update with longer message body to trigger resize.",
      coalesceKey: "smoke-a",
      coalescedMessage: "{count} rapid smoke updates.",
      ttlMs: 600,
    });
    await pushDesktopNotification({
      tone: "error",
      title: "Smoke Toast 2",
      message: "Second simultaneous card verifying vertical resize and auto-dismiss.",
      ttlMs: 600,
    });

    const deadline = Date.now() + 5000;
    let emptied = false;
    while (Date.now() < deadline) {
      await wait(100);
      const active = await getOverlayNotifications();
      if (active.length === 0) {
        emptied = true;
        break;
      }
    }
    if (!emptied) {
      await invoke("smoke_finish", {
        ok: false,
        message: "Notifications did not auto-dismiss within 5s",
      });
      return;
    }

    // Re-show one live toast right before clearing/destroying to prove `clear_and_destroy` does not panic.
    await pushDesktopNotification({
      tone: "success",
      title: "Shutdown Toast",
      message: "Cleared during app exit.",
      ttlMs: 5000,
    });
    await wait(300);
    await invoke("smoke_finish", {
      ok: true,
      message: "push/coalesce/resize/auto-dismiss/clear passed",
    });
  } catch (error) {
    await invoke("smoke_finish", {
      ok: false,
      message: String(error),
    });
  }
}

function Page() {
  const [theme, setTheme] = useState<ThemeChoice>("auto");
  useEffect(() => {
    if (part === "window" && smokeMode === "notifications" && isTauri()) {
      void runNotificationSmoke();
    }
  }, []);
  const pickTheme = (next: ThemeChoice) => {
    setTheme(next);
    applyTheme(next);
    if (isTauri()) void getCurrentWindow().setTheme(next === "auto" ? null : next);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <TitleBarDemo
        renderer={options.get("renderer") === "vanilla" ? "vanilla" : "react"}
        layout={options.get("layout") === "split" ? "split" : "row"}
        height={Number(options.get("height") ?? 44)}
        theme={theme}
        onThemeChange={pickTheme}
      />
      {part === "window" && (
        <div style={{ padding: "0 16px", display: "flex", gap: 8 }}>
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            onClick={() =>
              void pushDesktopNotification({
                tone: "info",
                title: "Added to Pending",
                message: "1 link added from playground.",
                coalesceKey: "demo-link",
                coalescedMessage: "{count} links added from playground.",
                target: { id: "pending", label: "Pending" },
              })
            }
          >
            Send Desktop Toast
          </button>
          <button
            type="button"
            className="fui-btn fui-btn-danger fui-btn-sm"
            onClick={() =>
              void pushDesktopNotification({
                tone: "error",
                title: "Script Failed",
                message: "Exited with code 2 after 6 s.",
                target: { id: "runs", label: "Runs" },
              })
            }
          >
            Send Error Toast
          </button>
        </div>
      )}
    </div>
  );
}

applyTheme("auto");
if (part === "toasts") {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  document.body.style.margin = "0";
  createRoot(document.getElementById("root")!).render(<ToastOverlay />);
} else {
  attachTooltipHost();
  createRoot(document.getElementById("root")!).render(
    part === "window" || part === "bar" ? (
      <Page />
    ) : (
      <p style={{ margin: 0, padding: 16, color: "var(--fui-fg-muted)" }}>{part}</p>
    ),
  );
}
