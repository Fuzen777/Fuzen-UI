import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { ThemeChoice } from "../src/core/index.js";
import { ThemeButton, TitleBar } from "../src/tauri/react/index.js";
import { mountTitleBar, type MountedTitleBar } from "../src/tauri/vanilla/index.js";

interface TitleBarDemoProps {
  renderer: "react" | "vanilla";
  /** One bar over the whole width, or a piece above a sidebar and one above the content. */
  layout: "row" | "split";
  height: number;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
}

export function applyTheme(theme: ThemeChoice) {
  document.documentElement.style.colorScheme = theme === "auto" ? "light dark" : theme;
}

const SEARCH_STYLE: CSSProperties = {
  width: 260,
  height: 28,
  borderRadius: 8,
  border: "1px solid var(--fui-border)",
  background: "var(--fui-control)",
  color: "var(--fui-fg-muted)",
};

const appName = <span style={{ padding: "0 16px", fontSize: 13, fontWeight: 600 }}>Fuzen UI</span>;
const search = (
  <button type="button" style={SEARCH_STYLE}>
    Search
  </button>
);

/** The title bar with sample content, as an app would fill it. */
export function TitleBarDemo({ renderer, layout, height, theme, onThemeChange }: TitleBarDemoProps) {
  const split = layout === "split";
  const content = renderer === "vanilla" ? (
    <VanillaBar key={`${layout}-${height}`} height={height} split={split} theme={theme} onThemeChange={onThemeChange} />
  ) : (
    <TitleBar
      height={height}
      left={split ? <span style={{ paddingLeft: 12 }}>Library</span> : appName}
      center={split ? undefined : search}
      right={<ThemeButton theme={theme} onChange={onThemeChange} />}
    />
  );
  if (!split) return content;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "240px minmax(0, 1fr)" }}>
      <TitleBar height={height} left={appName} windowControls={false} />
      {content}
    </div>
  );
}

function slot(content: ReactNode): HTMLElement {
  const element = document.createElement("div");
  createRoot(element).render(content);
  return element;
}

function VanillaBar({ height, split, theme, onThemeChange }: Omit<TitleBarDemoProps, "renderer" | "layout"> & { split: boolean }) {
  const bar = useRef<HTMLElement>(null);
  const mounted = useRef<MountedTitleBar>(null);
  const change = useRef(onThemeChange);
  useEffect(() => {
    change.current = onThemeChange;
  }, [onThemeChange]);
  useEffect(() => {
    if (!bar.current) return;
    const handle = mountTitleBar(bar.current, {
      height,
      left: slot(split ? <span style={{ paddingLeft: 12 }}>Library</span> : appName),
      center: split ? undefined : slot(search),
      themeButton: { theme: "auto", onChange: (next) => change.current(next) },
    });
    mounted.current = handle;
    return () => handle.destroy();
  }, [height, split]);
  useEffect(() => mounted.current?.setTheme(theme), [theme]);
  return <header ref={bar} />;
}
