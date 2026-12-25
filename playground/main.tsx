import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  attachTooltipHost,
  parseChangelog,
  releasesBetween,
  type ThemeChoice,
  type UpdateOfferPhase,
  type WhatsNewMode,
} from "../src/core/index.js";
import { WhatsNewAboutRow, WhatsNewFallbackToast, WhatsNewModal } from "../src/react/index.js";
import { mountWhatsNewModal } from "../src/vanilla/index.js";
import { TitleBarDemo } from "./TitleBarDemo.js";
import "../src/styles/styles.css";

const SAMPLE_CHANGELOG = `# Changelog

## 1.0.0 · 2026-12-24

**Browser Extension 0.5.13 or newer is required for single torrent notifications.**

Streamlines downloads with border-hugging progress bars and unified toast stacking.

### Recap

- **Unified Design** - Shared layout, semantic colors, and tooltips across apps. <!-- icon: palette -->
- **Faster Sync** - Instant status updates with lower memory overhead. <!-- icon: zap -->

### Upgrading

- **Update Extension** - Install Browser Extension 0.5.13 or newer after updating. <!-- icon: circle-arrow-up -->

### Breaking

- **Legacy Native Host** - Extension builds older than \`0.5.10\` must update first. <!-- icon: file-warning -->

### Features

- **Border-Hugging Progress** - Progress bars sit flush along row bottoms without extra height. <!-- icon: sliders-horizontal -->
- **Progress Bar Height** - Pick Normal (\`4px\`), Medium (\`6px\`), or Tall (\`8px\`) in Settings. <!-- icon: layout-grid -->

### Improved

- **Torrent Row Density** - Dynamic padding keeps status labels clear of taller bars. <!-- icon: arrow-up-down -->

### Fixed

- **Duplicate Magnet Alerts**: Adopted \`.torrent\` files no longer trigger a second toast. <!-- icon: bell -->

## 0.9.9 · 2026-12-18

### Features

- Added plain unlabeled feature bullet to demonstrate automatic fallback to bullet rows.

### Fixed

- **Filter Reset** - Clearing the search box restores the previous filter pill. <!-- icon: funnel -->
`;

const TSUN_ICON = `<svg viewBox="0 0 1024 1024" aria-hidden="true">
  <rect x="64" y="64" width="896" height="896" rx="200" fill="#111111"/>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="none" stroke="#404040" stroke-width="12"/>
  <g fill="none" stroke="#79b4da" stroke-width="60" stroke-linecap="round" stroke-linejoin="round">
    <path d="M512 246 V490 M402 384 L512 494 L622 384"/>
    <rect x="272" y="556" width="480" height="96" rx="22"/>
    <rect x="252" y="688" width="520" height="96" rx="22"/>
  </g>
</svg>`;

const allReleases = parseChangelog(SAMPLE_CHANGELOG);

function Playground() {
  const [renderer, setRenderer] = useState<"react" | "vanilla">("react");
  const [mode, setMode] = useState<WhatsNewMode>("post-update");
  const [multi, setMulti] = useState(false);
  const [phase, setPhase] = useState<UpdateOfferPhase>("available");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [open, setOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(true);
  const [showToast, setShowToast] = useState(true);
  const [barTheme, setBarTheme] = useState<ThemeChoice>("dark");
  const [barLayout, setBarLayout] = useState<"row" | "split">("row");
  const [barHeight, setBarHeight] = useState(44);
  const vanillaRef = useRef<HTMLDivElement>(null);

  useEffect(() => attachTooltipHost(), []);

  useEffect(() => {
    document.documentElement.style.colorScheme = theme;
    document.body.style.background = theme === "dark" ? "#111111" : "#f3f3f3";
    document.body.style.color = theme === "dark" ? "#f5f5f5" : "#1b1b1b";
  }, [theme]);

  const activeReleases = useMemo(
    () =>
      mode === "history"
        ? allReleases
        : mode === "offer"
          ? [allReleases[0]]
          : multi
            ? releasesBetween(allReleases, "0.2.8", "0.3.0")
            : [allReleases[0]],
    [mode, multi],
  );

  useEffect(() => {
    if (!open || renderer !== "vanilla" || !vanillaRef.current) return;
    const handle = mountWhatsNewModal(vanillaRef.current, {
      mode,
      appName: "Tsundoku",
      appIcon: TSUN_ICON,
      repoUrl: "https://github.com/Fuzen777/Tsundoku",
      currentVersion: "0.3.0",
      previousVersion: multi ? "0.2.8" : "0.2.9",
      releases: activeReleases,
      reducedMotion,
      offer:
        mode === "offer"
          ? {
              phase,
              targetVersion: "0.3.1",
              releaseDate: "2026-12-24",
              sizeBytes: 28_400_000,
              downloadedBytes: 14_200_000,
              sourceLabel: "GitHub Releases",
              errorDetail: "HTTP 504 · release-asset-timeout",
            }
          : undefined,
      onClose: () => setOpen(false),
      onOpenHistory: () => setMode("history"),
      onInstallUpdate: () => setPhase("downloading"),
      onCancelDownload: () => setPhase("available"),
      onRetryUpdate: () => setPhase("downloading"),
    });
    return () => handle.destroy();
  }, [open, renderer, mode, multi, phase, reducedMotion, activeReleases]);

  return (
    <div style={{ maxWidth: 820, margin: "0 auto", padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
      <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>@fuzen/ui Playground</h1>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setRenderer(renderer === "react" ? "vanilla" : "react")}>
          Renderer: {renderer}
        </button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          Theme: {theme}
        </button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setMode("post-update")}>Post-Update</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setMulti(!multi)}>
          Jump: {multi ? "Multi-Patch" : "Single"}
        </button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setMode("history")}>History</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setMode("offer")}>Offer ({phase})</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setReducedMotion(!reducedMotion)}>
          Motion: {reducedMotion ? "Reduced" : "On"}
        </button>
        <button className="fui-btn fui-btn-primary fui-btn-sm" onClick={() => setOpen(true)}>
          Open Modal
        </button>
      </div>

      <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Title Bar</h2>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setBarLayout(barLayout === "row" ? "split" : "row")}>
          Layout: {barLayout}
        </button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setBarHeight(barHeight === 44 ? 56 : 44)}>
          Height: {barHeight}
        </button>
      </div>
      <div style={{ border: "1px solid var(--fui-border)" }}>
        <TitleBarDemo
          renderer={renderer}
          layout={barLayout}
          height={barHeight}
          theme={barTheme}
          onThemeChange={(next) => {
            setBarTheme(next);
            setTheme(next === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : next);
          }}
        />
      </div>

      <WhatsNewAboutRow
        appName="Tsundoku"
        appIcon={TSUN_ICON}
        version="0.3.0"
        hasUnseen
        autoOpen={autoOpen}
        onOpenWhatsNew={() => setOpen(true)}
        onToggleAutoOpen={setAutoOpen}
      />

      {showToast && (
        <div style={{ maxWidth: 380 }}>
          <WhatsNewFallbackToast
            currentVersion="0.3.0"
            previousVersion="0.2.9"
            onOpenWhatsNew={() => setOpen(true)}
            onDismiss={() => setShowToast(false)}
          />
        </div>
      )}

      {renderer === "react" && (
        <WhatsNewModal
          open={open}
          mode={mode}
          appName="Tsundoku"
          appIcon={TSUN_ICON}
          repoUrl="https://github.com/Fuzen777/Tsundoku"
          currentVersion="0.3.0"
          previousVersion={multi ? "0.2.8" : "0.2.9"}
          releases={activeReleases}
          reducedMotion={reducedMotion}
          offer={
            mode === "offer"
              ? {
                  phase,
                  targetVersion: "0.3.1",
                  releaseDate: "2026-12-24",
                  sizeBytes: 28_400_000,
                  downloadedBytes: 14_200_000,
                  sourceLabel: "GitHub Releases",
                  errorDetail: "HTTP 504 · release-asset-timeout",
                }
              : undefined
          }
          onClose={() => setOpen(false)}
          onOpenHistory={() => setMode("history")}
          onInstallUpdate={() => setPhase("downloading")}
          onCancelDownload={() => setPhase("available")}
          onRetryUpdate={() => setPhase("downloading")}
        />
      )}
      <div ref={vanillaRef} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Playground />
  </StrictMode>,
);
