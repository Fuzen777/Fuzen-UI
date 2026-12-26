import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  attachTooltipHost,
  NotificationStore,
  parseChangelog,
  releasesBetween,
  type ColorPreset,
  type ThemeChoice,
  type UpdateMode,
  type UpdateOfferPhase,
  type UpdaterPhase,
  type UpdaterSnapshot,
  type WhatsNewMode,
} from "../src/core/index.js";
import {
  ColorPickerPopover,
  NotificationBell,
  NotificationHistoryDrawer,
  TitleBarUpdateButton,
  ToastCard,
  ToastProvider,
  WhatsNewAboutCard,
  WhatsNewFallbackToast,
  WhatsNewModal,
  useToast,
} from "../src/react/index.js";
import {
  createNotificationHistoryDrawer,
  createToastHost,
  mountColorPickerPopover,
  mountWhatsNewModal,
} from "../src/vanilla/index.js";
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

const SAMPLE_PRESETS: readonly ColorPreset[] = [
  { label: "Slate", hex: "#64748b" },
  { label: "Blue", hex: "#155dfc" },
  { label: "Indigo", hex: "#236e98" },
  { label: "Cyan", hex: "#0891b2" },
  { label: "Teal", hex: "#167570" },
  { label: "Emerald", hex: "#059669" },
  { label: "Green", hex: "#2f7536" },
  { label: "Lime", hex: "#65a30d" },
  { label: "Amber", hex: "#d97706" },
  { label: "Orange", hex: "#ea580c" },
  { label: "Red", hex: "#dc2626" },
  { label: "Rose", hex: "#e11d48" },
  { label: "Violet", hex: "#7c3aed" },
];

type PickerDemoKind = "accent" | "presets" | "reset";

function ColorPickerDemo({
  renderer,
  reducedMotion,
}: {
  renderer: "react" | "vanilla";
  reducedMotion: boolean;
}) {
  const [active, setActive] = useState<PickerDemoKind | null>(null);
  const [activeAnchor, setActiveAnchor] = useState<HTMLElement | null>(null);
  const [accentHex, setAccentHex] = useState("#236e98");
  const [taxonomyHex, setTaxonomyHex] = useState("#155dfc");
  const [taxonomyCleared, setTaxonomyCleared] = useState(false);
  const [resetHex, setResetHex] = useState("#236e98");

  const togglePicker = (kind: PickerDemoKind, element: HTMLButtonElement) => {
    if (active === kind) {
      setActive(null);
      setActiveAnchor(null);
    } else {
      setActive(kind);
      setActiveAnchor(element);
    }
  };

  useEffect(() => {
    if (renderer !== "vanilla" || !active || !activeAnchor) return;
    const handle = mountColorPickerPopover({
      anchor: activeAnchor,
      value: active === "accent" ? accentHex : active === "presets" ? taxonomyHex : resetHex,
      previewColor:
        active === "accent" ? `oklch(from ${accentHex} 0.50 min(c, 0.14) h)` : undefined,
      presets: active === "presets" ? SAMPLE_PRESETS : undefined,
      allowClear: active === "presets",
      isCleared: active === "presets" ? taxonomyCleared : false,
      onClear: () => setTaxonomyCleared(true),
      resetValue: active === "reset" ? "#236e98" : undefined,
      reducedMotion,
      onPreview: (hex) => {
        if (active === "accent") setAccentHex(hex);
        else if (active === "presets") {
          setTaxonomyCleared(false);
          setTaxonomyHex(hex);
        } else setResetHex(hex);
      },
      onCommit: (hex) => {
        if (active === "accent") setAccentHex(hex);
        else if (active === "presets") {
          setTaxonomyCleared(false);
          setTaxonomyHex(hex);
        } else setResetHex(hex);
      },
      onClose: () => {
        setActive(null);
        setActiveAnchor(null);
      },
    });
    return () => handle.destroy();
  }, [renderer, active, activeAnchor, accentHex, taxonomyHex, taxonomyCleared, resetHex, reducedMotion]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Color Picker Popover</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button
          type="button"
          className="fui-btn fui-btn-secondary fui-btn-sm"
          aria-haspopup="dialog"
          aria-expanded={active === "accent"}
          onClick={(event) => togglePicker("accent", event.currentTarget)}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: 4,
              background: accentHex,
              border: "1px solid var(--fui-border)",
              display: "inline-block",
            }}
          />
          <span>Normalized Accent ({accentHex.toUpperCase()})</span>
        </button>

        <button
          type="button"
          className="fui-btn fui-btn-secondary fui-btn-sm"
          aria-haspopup="dialog"
          aria-expanded={active === "presets"}
          onClick={(event) => togglePicker("presets", event.currentTarget)}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: 9999,
              background: taxonomyCleared ? "transparent" : taxonomyHex,
              border: taxonomyCleared
                ? "1px dashed var(--fui-fg-muted)"
                : "1px solid var(--fui-border)",
              display: "inline-block",
            }}
          />
          <span>Presets + Clear ({taxonomyCleared ? "None" : taxonomyHex.toUpperCase()})</span>
        </button>

        <button
          type="button"
          className="fui-btn fui-btn-secondary fui-btn-sm"
          aria-haspopup="dialog"
          aria-expanded={active === "reset"}
          onClick={(event) => togglePicker("reset", event.currentTarget)}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: 4,
              background: resetHex,
              border: "1px solid var(--fui-border)",
              display: "inline-block",
            }}
          />
          <span>Standalone Reset ({resetHex.toUpperCase()})</span>
        </button>
      </div>

      {renderer === "react" && active && activeAnchor && (
        <ColorPickerPopover
          anchor={activeAnchor}
          value={active === "accent" ? accentHex : active === "presets" ? taxonomyHex : resetHex}
          previewColor={
            active === "accent" ? `oklch(from ${accentHex} 0.50 min(c, 0.14) h)` : undefined
          }
          presets={active === "presets" ? SAMPLE_PRESETS : undefined}
          allowClear={active === "presets"}
          isCleared={active === "presets" ? taxonomyCleared : false}
          onClear={() => setTaxonomyCleared(true)}
          resetValue={active === "reset" ? "#236e98" : undefined}
          reducedMotion={reducedMotion}
          onPreview={(hex) => {
            if (active === "accent") setAccentHex(hex);
            else if (active === "presets") {
              setTaxonomyCleared(false);
              setTaxonomyHex(hex);
            } else setResetHex(hex);
          }}
          onCommit={(hex) => {
            if (active === "accent") setAccentHex(hex);
            else if (active === "presets") {
              setTaxonomyCleared(false);
              setTaxonomyHex(hex);
            } else setResetHex(hex);
          }}
          onClose={() => {
            setActive(null);
            setActiveAnchor(null);
          }}
        />
      )}
    </div>
  );
}

function NotificationsDemo({
  renderer,
  reducedMotion,
  countdown,
  onToggleCountdown,
  sound,
  onToggleSound,
}: {
  renderer: "react" | "vanilla";
  reducedMotion: boolean;
  countdown: boolean;
  onToggleCountdown: () => void;
  sound: boolean;
  onToggleSound: () => void;
}) {
  const { show, clear, recordMissed, history, unreadCount, markRead, markAllRead, removeHistory, clearHistory } =
    useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopPreview, setDesktopPreview] = useState(false);
  const vanillaBoxRef = useRef<HTMLDivElement>(null);
  const vanillaHostRef = useRef<ReturnType<typeof createToastHost> | null>(null);
  const vanillaDrawerRef = useRef<ReturnType<typeof createNotificationHistoryDrawer> | null>(null);

  useEffect(() => {
    if (renderer !== "vanilla" || !vanillaBoxRef.current) return;
    const store = new NotificationStore({ reducedMotion, sound });
    const host = createToastHost({ store, showCountdown: countdown, reducedMotion, sound });
    const drawer = createNotificationHistoryDrawer({
      store,
      bellContainer: vanillaBoxRef.current,
      reducedMotion,
      titleBarHeight: 44,
    });
    vanillaHostRef.current = host;
    vanillaDrawerRef.current = drawer;
    return () => {
      drawer.destroy();
      host.destroy();
      vanillaHostRef.current = null;
      vanillaDrawerRef.current = null;
    };
  }, [renderer, reducedMotion, countdown, sound]);

  const fire = (kind: string) => {
    const push =
      renderer === "vanilla" && vanillaHostRef.current
        ? (input: Parameters<typeof show>[0]) => vanillaHostRef.current!.show(input)
        : (input: Parameters<typeof show>[0]) => show(input);

    if (kind === "info") {
      push({ tone: "info", title: "Queue Saved", message: "Active playback order persisted." });
    } else if (kind === "success") {
      push({ tone: "success", title: "Metadata Updated", message: "3 entries refreshed." });
    } else if (kind === "warning") {
      push({ tone: "warning", title: "Slow Connection", message: "Retrying host in 5 s." });
    } else if (kind === "error") {
      push({
        tone: "error",
        ttlMs: null,
        title: "Restart Failed",
        message: "Couldn't bind local port 8889.",
        detail: "Close the process holding the port, then retry.",
      });
    } else if (kind === "undo-ok") {
      push({
        tone: "info",
        title: "Removed 2 Items",
        message: "Moved out of queue.",
        action: {
          label: "Undo",
          onClick: () => new Promise<void>((resolve) => setTimeout(resolve, 800)),
        },
      });
    } else if (kind === "undo-fail") {
      let attempt = 0;
      push({
        tone: "info",
        title: "Moved Folder",
        message: "Relocated archive to Done.",
        action: {
          label: "Undo",
          onClick: () =>
            new Promise<void>((resolve, reject) =>
              setTimeout(() => {
                attempt += 1;
                if (attempt === 1) reject(new Error("Locked"));
                else resolve();
              }, 750),
            ),
          describeError: () => ({
            title: "Undo Failed",
            message: "Folder is open in File Explorer.",
            detail: "Close Explorer preview pane, then retry.",
          }),
        },
      });
    } else if (kind === "burst") {
      for (let i = 0; i < 4; i++) {
        setTimeout(() => {
          push({
            tone: "success",
            title: "Added to Pending",
            message: "1 link added from clipboard.",
            coalesceKey: "burst-demo",
            coalescedCopy: (count) => ({
              title: "Added to Pending",
              message: `${count} links added from clipboard.`,
            }),
          });
        }, i * 220);
      }
    } else if (kind === "long") {
      push({
        tone: "warning",
        title: "Renamed RJ01234567 — VeryLongUnbrokenArchiveFolderName_WithNoSpaces_2026_Final",
        message: "【超高音質バイノーラル】雨上がりの静かな図書室で過ごす特別な時間_トラック01_完全版_Mastered.flac",
      });
    } else if (kind === "missed") {
      const target =
        renderer === "vanilla" && vanillaHostRef.current ? vanillaHostRef.current.store : null;
      const missedPayload = {
        tone: "warning" as const,
        title: "MediaFire Check Waiting",
        message: "Suppressed while fullscreen was active.",
        app: { id: "tsundoku", name: "Tsundoku", shortName: "Tsundoku", iconSvg: TSUN_ICON },
        target: { id: "downloads", label: "Downloads" },
      };
      if (target) target.recordMissed(missedPayload);
      else recordMissed(missedPayload);
    } else if (kind === "clear") {
      if (renderer === "vanilla" && vanillaHostRef.current) vanillaHostRef.current.clear();
      else clear();
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Notifications (Style A2)</h2>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={onToggleCountdown}>
            Countdown: {countdown ? "On" : "Off"}
          </button>
          <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={onToggleSound}>
            Sound: {sound ? "On" : "Silent"}
          </button>
          <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => setDesktopPreview((v) => !v)}>
            Desktop Card: {desktopPreview ? "Hide" : "Show"}
          </button>
          {renderer === "react" ? (
            <NotificationBell
              unreadCount={unreadCount}
              open={drawerOpen}
              onClick={() => setDrawerOpen((v) => !v)}
            />
          ) : (
            <span ref={vanillaBoxRef} style={{ display: "inline-flex" }} />
          )}
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("info")}>Info</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("success")}>Success</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("warning")}>Warning</button>
        <button className="fui-btn fui-btn-danger fui-btn-sm" onClick={() => fire("error")}>Sticky Error</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("undo-ok")}>Async Undo (OK)</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("undo-fail")}>Async Undo (Fail)</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("burst")}>Burst ×4</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("long")}>Long Text</button>
        <button className="fui-btn fui-btn-secondary fui-btn-sm" onClick={() => fire("missed")}>Record Missed</button>
        <button className="fui-btn fui-btn-ghost fui-btn-sm" onClick={() => fire("clear")}>Clear</button>
      </div>

      {desktopPreview && (
        <div style={{ maxWidth: 360 }}>
          <ToastCard
            variant="desktop"
            tone="warning"
            title="Added to Pending"
            message="3 links queued from clipboard."
            count={3}
            showCountdown={countdown}
            countdownRatio={0.62}
            app={{ id: "tsundoku", name: "Tsundoku", shortName: "Tsundoku", iconSvg: TSUN_ICON }}
            target={{ id: "pending", label: "Pending" }}
            onOpen={() => setDesktopPreview(false)}
            onDismiss={() => setDesktopPreview(false)}
          />
        </div>
      )}

      {renderer === "react" && (
        <NotificationHistoryDrawer
          open={drawerOpen}
          entries={history}
          reducedMotion={reducedMotion}
          onClose={() => setDrawerOpen(false)}
          onSelect={(entry) => markRead(entry.id)}
          onRemove={removeHistory}
          onMarkAllRead={markAllRead}
          onClearAll={clearHistory}
        />
      )}
    </div>
  );
}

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
  const [countdown, setCountdown] = useState(true);
  const [sound, setSound] = useState(false);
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
    <ToastProvider
      showCountdown={countdown}
      sound={sound}
      reducedMotion={reducedMotion}
    >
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

      <UpdaterCardDemo
        autoOpen={autoOpen}
        onToggleAutoOpen={setAutoOpen}
        onOpenWhatsNew={() => setOpen(true)}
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
      <NotificationsDemo
        renderer={renderer}
        reducedMotion={reducedMotion}
        countdown={countdown}
        onToggleCountdown={() => setCountdown((v) => !v)}
        sound={sound}
        onToggleSound={() => setSound((v) => !v)}
      />

      <ColorPickerDemo renderer={renderer} reducedMotion={reducedMotion} />

      <div ref={vanillaRef} />
      </div>
    </ToastProvider>
  );
}

function UpdaterCardDemo({
  autoOpen,
  onToggleAutoOpen,
  onOpenWhatsNew,
}: {
  autoOpen: boolean;
  onToggleAutoOpen: (next: boolean) => void;
  onOpenWhatsNew: () => void;
}) {
  const [updaterPhase, setUpdaterPhase] = useState<UpdaterPhase>("available");
  const [updateMode, setUpdateMode] = useState<UpdateMode>("download");
  const [canSelfUpdate, setCanSelfUpdate] = useState(true);
  const [lastCheckedAt] = useState(() => new Date(Date.now() - 14 * 60_000).toISOString());
  const snapshot: UpdaterSnapshot = {
    phase: updaterPhase,
    mode: updateMode,
    copyKind: canSelfUpdate ? "portable" : "other",
    canSelfUpdate,
    blockedReason: canSelfUpdate ? null : "Folder C:\\Program Files\\Tsundoku is not writable.",
    currentVersion: "0.3.0",
    targetVersion: updaterPhase === "upToDate" ? null : "0.3.1",
    releaseDate: "2026-12-26",
    sizeBytes: 18_400_000,
    downloadedBytes: 7_900_000,
    sourceLabel: "Signed Portable Zip",
    lastCheckedAt,
    errorMessage: updaterPhase === "failed" ? "Couldn't install v0.3.1. Kept v0.3.0." : null,
    errorDetail: updaterPhase === "failed" ? "Another process held Tsundoku.exe open." : null,
  };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {(["upToDate", "checking", "available", "downloading", "ready", "failed"] as const).map((p) => (
          <button
            key={p}
            type="button"
            className={updaterPhase === p ? "fui-btn fui-btn-primary fui-btn-sm" : "fui-btn fui-btn-secondary fui-btn-sm"}
            onClick={() => setUpdaterPhase(p)}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          className="fui-btn fui-btn-ghost fui-btn-sm"
          onClick={() => setCanSelfUpdate((v) => !v)}
        >
          {canSelfUpdate ? "Writable" : "Read-Only"}
        </button>
        <TitleBarUpdateButton snapshot={snapshot} onClick={onOpenWhatsNew} />
      </div>
      <WhatsNewAboutCard
        appName="Tsundoku"
        appIcon={TSUN_ICON}
        version="0.3.0"
        hasUnseen
        autoOpen={autoOpen}
        onOpenWhatsNew={onOpenWhatsNew}
        onToggleAutoOpen={onToggleAutoOpen}
        updater={{
          snapshot,
          idleActivityDetail: "no active downloads",
          onCheckNow: () => setUpdaterPhase("available"),
          onViewUpdate: onOpenWhatsNew,
          onDownloadAndInstall: () => setUpdaterPhase("downloading"),
          onCancelDownload: () => setUpdaterPhase("available"),
          onRestartToUpdate: () => setUpdaterPhase("upToDate"),
          onRetry: () => setUpdaterPhase("downloading"),
          onOpenReleasePage: onOpenWhatsNew,
          onChangeMode: setUpdateMode,
        }}
      />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Playground />
  </StrictMode>,
);
