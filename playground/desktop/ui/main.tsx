/*
  The desktop playground's page. Options, in the address (`--query=renderer=vanilla&layout=split`):
  - `renderer`: `react` (default) or `vanilla`
  - `layout`: `row` (default), or `split` for a piece above a sidebar and one above the content
  - `height`: the bar's height in pixels
  - `part=toasts`: the transparent coordinated notification overlay window
*/
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { attachTooltipHost, type ThemeChoice } from "../../../src/core/index.js";
import { ToastOverlay, pushDesktopNotification } from "../../../src/tauri/react/index.js";
import { applyTheme, TitleBarDemo } from "../../TitleBarDemo.js";
import "../../../src/styles/styles.css";

const options = new URLSearchParams(window.location.search);
const part = options.get("part") ?? "window";

function Page() {
  const [theme, setTheme] = useState<ThemeChoice>("auto");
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
