import { ICONS } from "../../core/icons.js";
import {
  DEFAULT_TOAST_TTL_MS,
  playNotificationSound,
  type NotificationAppIdentity,
  type NotificationDensity,
  type NotificationTone,
} from "../../core/notifications.js";
import { attachTooltipHost } from "../../core/tooltip.js";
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

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgSpan(svg: string, className?: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  span.style.display = "inline-flex";
  span.innerHTML = svg;
  return span;
}

export interface VanillaToastOverlayOptions {
  defaultApp?: NotificationAppIdentity;
  density?: NotificationDensity;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
}

export interface MountedToastOverlay {
  element: HTMLDivElement;
  destroy: () => void;
}

interface CardTimer {
  revision: number;
  ttlMs: number | null;
  remainingMs: number | null;
  startedAt: number | null;
  fill?: HTMLDivElement;
}

/**
 * Vanilla DOM counterpart of `<ToastOverlay />` for non-React Tauri overlay WebViews.
 */
export function mountToastOverlay(
  container: HTMLElement,
  options: VanillaToastOverlayOptions = {},
): MountedToastOverlay {
  let items: OverlayNotification[] = [];
  let config: OverlayConfig = {
    corner: "br",
    showCountdown: true,
    sound: false,
    overlayUrl: "index.html?window=fuzen-toasts",
  };
  let paused = false;
  let lastSoundKey = "";
  let lastReportedHeight: number | null = null;
  const timers = new Map<number, CardTimer>();

  const root = el("div", "fui-toast-overlay-root");
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "Notifications");
  root.setAttribute("aria-live", "polite");
  root.dataset.fuiToastDensity = options.density ?? "compact";
  if (options.reducedMotion) root.dataset.fuiReducedMotion = "true";
  container.appendChild(root);

  const detachTooltips = options.manageTooltips !== false ? attachTooltipHost(root) : null;

  root.addEventListener("mouseenter", () => {
    const now = Date.now();
    paused = true;
    for (const timer of timers.values()) {
      if (timer.ttlMs !== null && timer.remainingMs !== null && timer.startedAt !== null) {
        timer.remainingMs = Math.max(0, timer.remainingMs - Math.max(0, now - timer.startedAt));
        timer.startedAt = null;
      }
    }
  });
  root.addEventListener("mouseleave", () => {
    const now = Date.now();
    paused = false;
    for (const timer of timers.values()) {
      if (timer.ttlMs !== null && timer.remainingMs !== null && timer.startedAt === null) {
        timer.startedAt = now;
      }
    }
  });

  const reportHeight = () => {
    if (items.length === 0) return;
    const height = Math.ceil(root.getBoundingClientRect().height);
    if (height > 0 && height !== lastReportedHeight) {
      lastReportedHeight = height;
      void resizeOverlayWindow(height);
    }
  };

  const resizeObserver =
    typeof ResizeObserver !== "undefined" ? new ResizeObserver(reportHeight) : null;
  resizeObserver?.observe(root);

  const syncTimers = (incoming: readonly OverlayNotification[], playSound: boolean) => {
    const now = Date.now();
    const alive = new Set(incoming.map((item) => item.id));
    for (const id of [...timers.keys()]) {
      if (!alive.has(id)) timers.delete(id);
    }
    const newest = incoming[incoming.length - 1];
    for (const item of incoming) {
      const ttl = item.ttlMs === undefined ? DEFAULT_TOAST_TTL_MS : item.ttlMs;
      const existing = timers.get(item.id);
      if (!existing || existing.revision !== item.revision) {
        timers.set(item.id, {
          revision: item.revision,
          ttlMs: ttl,
          remainingMs: ttl,
          startedAt: ttl !== null && !paused ? now : null,
        });
        const shouldPlaySound =
          item.sound === "completion" ||
          item.sound === "default" ||
          (item.sound === undefined && playSound);
        if (shouldPlaySound && newest && newest.id === item.id) {
          const soundKey = `${item.id}:${item.revision}`;
          if (lastSoundKey !== soundKey) {
            lastSoundKey = soundKey;
            playNotificationSound(item.tone, item.sound, playSound);
          }
        }
      }
    }
    items = [...incoming];
    render();
    if (items.length === 0) {
      paused = false;
      lastReportedHeight = null;
      void hideOverlayWindow();
    } else {
      reportHeight();
    }
  };

  const render = () => {
    const now = Date.now();
    root.replaceChildren();
    for (const item of items) {
      const card = el("div", "fui-toast-card");
      card.dataset.tone = item.tone;
      if (item.cardStyle === "milestone") card.dataset.cardStyle = "milestone";
      card.dataset.variant = "desktop";
      card.setAttribute("role", item.tone === "error" ? "alert" : "status");
      card.addEventListener("click", () => void openOverlayNotification(item.id, item.target));
      card.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        void dismissOverlayNotification(item.id);
      });

      const inner = el("div", "fui-toast-inner");
      const app = item.app ?? config.app ?? options.defaultApp;
      if (app) {
        const avatar = el("div", "fui-toast-avatar");
        avatar.dataset.tooltip = app.name;
        if (app.iconSvg) {
          avatar.appendChild(svgSpan(app.iconSvg));
        } else {
          const fallback = el(
            "span",
            "fui-toast-avatar-fallback",
            (app.shortName ?? app.name).slice(0, 2).toUpperCase() || "?",
          );
          fallback.setAttribute("aria-hidden", "true");
          avatar.appendChild(fallback);
        }
        const dot = el("span", "fui-toast-avatar-dot");
        dot.setAttribute("aria-hidden", "true");
        avatar.appendChild(dot);
        inner.appendChild(avatar);
      } else {
        inner.appendChild(svgSpan(TONE_ICONS[item.tone], "fui-toast-lead-icon"));
      }

      const content = el("div", "fui-toast-content");
      const titleRow = el("div", "fui-toast-title-row");
      titleRow.appendChild(el("div", "fui-toast-card-title", item.title));
      if (item.badge) {
        titleRow.appendChild(el("span", "fui-toast-badge", item.badge));
      }
      if (item.count > 1) {
        titleRow.appendChild(
          el(
            "span",
            item.revision > 0 ? "fui-toast-count fui-toast-count-bump" : "fui-toast-count",
            `×${item.count}`,
          ),
        );
      }
      content.appendChild(titleRow);
      if (item.message) content.appendChild(el("div", "fui-toast-message", item.message));
      if (item.detail) content.appendChild(el("div", "fui-toast-detail", item.detail));
      if (item.chips && item.chips.length > 0) {
        const chipsRow = el("div", "fui-toast-chips");
        for (const chip of item.chips) {
          const chipEl = el("span", "fui-toast-chip");
          if (chip.tone && chip.tone !== "neutral") chipEl.dataset.chipTone = chip.tone;
          chipEl.appendChild(el("span", "fui-toast-chip-value", String(chip.value)));
          chipEl.appendChild(el("span", undefined, chip.label));
          chipsRow.appendChild(chipEl);
        }
        content.appendChild(chipsRow);
      }
      if (item.target) {
        const appLabel = app?.shortName ?? app?.name;
        content.appendChild(
          el(
            "div",
            "fui-toast-open-cue",
            appLabel
              ? `Click to open in ${appLabel} › ${item.target.label} · Right-click to dismiss`
              : `Click to open in ${item.target.label} · Right-click to dismiss`,
          ),
        );
      }
      inner.appendChild(content);

      const closeBtn = el("button", "fui-toast-close");
      closeBtn.type = "button";
      closeBtn.setAttribute("aria-label", "Dismiss");
      closeBtn.dataset.tooltip = "Dismiss";
      closeBtn.appendChild(svgSpan(ICONS.close));
      closeBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        void dismissOverlayNotification(item.id);
      });
      inner.appendChild(closeBtn);
      card.appendChild(inner);

      const timer = timers.get(item.id);
      if (config.showCountdown && timer && timer.ttlMs !== null && timer.remainingMs !== null) {
        const remaining =
          paused || timer.startedAt === null
            ? timer.remainingMs
            : Math.max(0, timer.remainingMs - Math.max(0, now - timer.startedAt));
        const track = el("div", "fui-toast-countdown");
        track.setAttribute("aria-hidden", "true");
        const fill = el("div", "fui-toast-countdown-fill");
        fill.style.transform = `scaleX(${Math.max(0, Math.min(1, remaining / timer.ttlMs)).toFixed(3)})`;
        timer.fill = fill;
        track.appendChild(fill);
        card.appendChild(track);
      }

      root.appendChild(card);
    }
  };

  const interval = window.setInterval(() => {
    if (paused || items.length === 0) return;
    const now = Date.now();
    for (const item of items) {
      const timer = timers.get(item.id);
      if (!timer || timer.ttlMs === null || timer.remainingMs === null || timer.startedAt === null) {
        continue;
      }
      const remaining = timer.remainingMs - (now - timer.startedAt);
      if (remaining <= 0) {
        timer.remainingMs = 0;
        timer.startedAt = null;
        void dismissOverlayNotification(item.id);
      } else if (config.showCountdown && timer.fill) {
        timer.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, remaining / timer.ttlMs)).toFixed(3)})`;
      }
    }
  }, 80);

  let active = true;
  void Promise.all([getOverlayConfig(), getOverlayNotifications()]).then(([cfg, initial]) => {
    if (!active) return;
    config = cfg;
    syncTimers(initial, cfg.sound);
  });
  const stopList = watchOverlayNotifications((next) => {
    if (active) syncTimers(next, config.sound);
  });
  const stopCfg = watchOverlayConfig((next) => {
    if (!active) return;
    config = next;
    render();
  });

  return {
    element: root,
    destroy() {
      active = false;
      window.clearInterval(interval);
      resizeObserver?.disconnect();
      stopList();
      stopCfg();
      detachTooltips?.();
      root.remove();
    },
  };
}
