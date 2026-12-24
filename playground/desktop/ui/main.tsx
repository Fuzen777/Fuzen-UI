/*
  The desktop playground's page. Options, in the address (`--query=renderer=vanilla&layout=split`):
  - `renderer`: `react` (default) or `vanilla`
  - `layout`: `row` (default), or `split` for a piece above a sidebar and one above the content
  - `height`: the bar's height in pixels
*/
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { attachTooltipHost, type ThemeChoice } from "../../../src/core/index.js";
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
    <TitleBarDemo
      renderer={options.get("renderer") === "vanilla" ? "vanilla" : "react"}
      layout={options.get("layout") === "split" ? "split" : "row"}
      height={Number(options.get("height") ?? 44)}
      theme={theme}
      onThemeChange={pickTheme}
    />
  );
}

applyTheme("auto");
attachTooltipHost();
createRoot(document.getElementById("root")!).render(
  part === "window" || part === "bar" ? <Page /> : <p style={{ margin: 0, padding: 16, color: "var(--fui-fg-muted)" }}>{part}</p>,
);
