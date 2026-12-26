import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_TOAST_TTL_MS,
  playNotificationSound,
  type NotificationAppIdentity,
  type NotificationDensity,
} from "../../core/notifications.js";
import { attachTooltipHost } from "../../core/tooltip.js";
import { ToastCard } from "../../react/ToastCard.js";
import {
  dismissOverlayNotification,
  getOverlayConfig,
  getOverlayNotifications,
  hideOverlayWindow,
  openOverlayNotification,
  resizeOverlayWindow,
  watchOverlayConfig,
  watchOverlayNotifications,
  type OverlayConfig,
  type OverlayNotification,
} from "../notificationsHost.js";

export interface ToastOverlayProps {
  /** Fallback app identity if none is configured on the Rust plugin builder. */
  defaultApp?: NotificationAppIdentity;
  density?: NotificationDensity;
  reducedMotion?: boolean;
  /** Set true if the overlay WebView does not already call `attachTooltipHost()`. */
  manageTooltips?: boolean;
}

interface OverlayEntry {
  item: OverlayNotification;
  ttlMs: number | null;
  remainingMs: number | null;
  startedAt: number | null;
}

/**
 * Mount inside the transparent `?window=fuzen-toasts` WebView window created by
 * `tauri-plugin-fuzen-notifications`. Renders Style A2 desktop cards with
 * `Avatar + Tone Dot`, hover-pausable `2 px` countdown rails, dynamic
 * `ResizeObserver` sizing, click-to-open, and right-click/× silent dismiss.
 */
export function ToastOverlay({
  defaultApp,
  density = "compact",
  reducedMotion = false,
  manageTooltips = true,
}: ToastOverlayProps) {
  const [entries, setEntries] = useState<OverlayEntry[]>([]);
  const [config, setConfig] = useState<OverlayConfig>({
    corner: "br",
    showCountdown: true,
    sound: false,
    overlayUrl: "index.html?window=fuzen-toasts",
  });
  const [paused, setPaused] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastSoundKeyRef = useRef<string>("");
  const dismissingIdsRef = useRef<Set<number>>(new Set());
  const lastReportedHeightRef = useRef<number | null>(null);

  const requestDismiss = useCallback((id: number) => {
    if (dismissingIdsRef.current.has(id)) return;
    dismissingIdsRef.current.add(id);
    void dismissOverlayNotification(id);
  }, []);

  const syncEntries = useCallback(
    (incoming: readonly OverlayNotification[], playSound: boolean) => {
      const now = Date.now();
      const aliveIds = new Set(incoming.map((item) => item.id));
      for (const id of [...dismissingIdsRef.current]) {
        if (!aliveIds.has(id)) dismissingIdsRef.current.delete(id);
      }
      if (incoming.length === 0) {
        setPaused(false);
        setEntries([]);
        return;
      }
      const newest = incoming[incoming.length - 1];
      setEntries((prev) => {
        const prevById = new Map(prev.map((entry) => [entry.item.id, entry]));
        return incoming.map((item) => {
          const ttl = item.ttlMs === undefined ? DEFAULT_TOAST_TTL_MS : item.ttlMs;
          const existing = prevById.get(item.id);
          if (existing && existing.item.revision === item.revision) {
            return { ...existing, item };
          }
          if (existing && existing.item.revision !== item.revision) {
            dismissingIdsRef.current.delete(item.id);
          }
          const shouldPlaySound =
            item.sound === "completion" ||
            item.sound === "default" ||
            (item.sound === undefined && playSound);
          if (shouldPlaySound && newest && newest.id === item.id) {
            const soundKey = `${item.id}:${item.revision}`;
            if (lastSoundKeyRef.current !== soundKey) {
              lastSoundKeyRef.current = soundKey;
              playNotificationSound(item.tone, item.sound, playSound);
            }
          }
          return {
            item,
            ttlMs: ttl,
            remainingMs: ttl,
            startedAt: ttl !== null ? now : null,
          };
        });
      });
    },
    [],
  );

  useEffect(() => {
    if (!manageTooltips || !containerRef.current) return;
    return attachTooltipHost(containerRef.current);
  }, [manageTooltips]);

  useEffect(() => {
    let active = true;
    let soundEnabled = false;
    void Promise.all([getOverlayConfig(), getOverlayNotifications()]).then(([cfg, initial]) => {
      if (!active) return;
      soundEnabled = cfg.sound;
      setConfig(cfg);
      syncEntries(initial, cfg.sound);
    });
    const stopList = watchOverlayNotifications((next) => {
      if (active) syncEntries(next, soundEnabled);
    });
    const stopCfg = watchOverlayConfig((next) => {
      if (!active) return;
      soundEnabled = next.sound;
      setConfig(next);
    });
    return () => {
      active = false;
      stopList();
      stopCfg();
    };
  }, [syncEntries]);

  const handlePauseChange = useCallback((nextPaused: boolean) => {
    const now = Date.now();
    setPaused(nextPaused);
    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.ttlMs === null || entry.remainingMs === null) return entry;
        if (nextPaused) {
          if (entry.startedAt === null) return entry;
          return {
            ...entry,
            remainingMs: Math.max(0, entry.remainingMs - Math.max(0, now - entry.startedAt)),
            startedAt: null,
          };
        }
        return entry.startedAt === null ? { ...entry, startedAt: now } : entry;
      }),
    );
  }, []);

  // Tick timers and countdown bars while active and unpaused.
  useEffect(() => {
    if (paused || entries.length === 0) return;
    const handle = window.setInterval(() => {
      const now = Date.now();
      setTickNow(now);
      for (const entry of entries) {
        if (entry.ttlMs === null || entry.remainingMs === null || entry.startedAt === null) {
          continue;
        }
        if (entry.remainingMs - (now - entry.startedAt) <= 0) {
          requestDismiss(entry.item.id);
        }
      }
    }, 80);
    return () => window.clearInterval(handle);
  }, [paused, entries, requestDismiss]);

  useEffect(() => {
    if (entries.length === 0) {
      lastReportedHeightRef.current = null;
      void hideOverlayWindow();
      return;
    }
    const node = containerRef.current;
    if (!node) return;
    const measure = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      if (height > 0 && height !== lastReportedHeightRef.current) {
        lastReportedHeightRef.current = height;
        void resizeOverlayWindow(height);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [entries.length]);

  const computeRatio = (entry: OverlayEntry): number | null => {
    if (entry.ttlMs === null || entry.ttlMs <= 0 || entry.remainingMs === null) {
      return null;
    }
    if (paused || entry.startedAt === null) {
      return Math.max(0, Math.min(1, entry.remainingMs / entry.ttlMs));
    }
    const remaining = Math.max(0, entry.remainingMs - Math.max(0, tickNow - entry.startedAt));
    return Math.max(0, Math.min(1, remaining / entry.ttlMs));
  };

  return (
    <div
      ref={containerRef}
      className="fui-toast-overlay-root"
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      data-fui-toast-density={density}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      onMouseEnter={() => handlePauseChange(true)}
      onMouseLeave={() => handlePauseChange(false)}
    >
      {entries.map((entry) => (
        <ToastCard
          key={entry.item.id}
          variant="desktop"
          tone={entry.item.tone}
          title={entry.item.title}
          message={entry.item.message}
          detail={entry.item.detail}
          cardStyle={entry.item.cardStyle}
          badge={entry.item.badge}
          chips={entry.item.chips}
          count={entry.item.count}
          revision={entry.item.revision}
          app={entry.item.app ?? config.app ?? defaultApp}
          target={entry.item.target}
          showCountdown={config.showCountdown}
          countdownRatio={computeRatio(entry)}
          onOpen={() => {
            if (dismissingIdsRef.current.has(entry.item.id)) return;
            dismissingIdsRef.current.add(entry.item.id);
            void openOverlayNotification(entry.item.id, entry.item.target);
          }}
          onContextDismiss={() => requestDismiss(entry.item.id)}
          onDismiss={() => requestDismiss(entry.item.id)}
        />
      ))}
    </div>
  );
}
