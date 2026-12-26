import { ICONS } from "../core/icons.js";
import {
  NotificationStore,
  filterNotificationHistory,
  formatNotificationTime,
  type NotificationDensity,
  type NotificationHistoryEntry,
  type NotificationHistoryFilter,
  type NotificationInput,
  type NotificationRecord,
  type NotificationSource,
  type NotificationTone,
} from "../core/notifications.js";
import { attachTooltipHost } from "../core/tooltip.js";

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

const TONE_LABELS: Record<NotificationTone, string> = {
  info: "Info",
  success: "Success",
  warning: "Warning",
  error: "Error",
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

function toCssLength(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}

export interface VanillaToastHostOptions {
  store?: NotificationStore;
  container?: HTMLElement;
  bottomOffset?: number | string;
  density?: NotificationDensity;
  showCountdown?: boolean;
  sound?: boolean;
  reducedMotion?: boolean;
  keepHistory?: boolean;
  maxVisible?: number;
  maxHistory?: number;
  manageTooltips?: boolean;
}

export interface VanillaToastHostHandle {
  store: NotificationStore;
  element: HTMLDivElement;
  show: (input: NotificationInput, source?: NotificationSource) => number;
  dismiss: (id: number) => void;
  clear: () => void;
  updateOptions: (partial: Partial<Omit<VanillaToastHostOptions, "store" | "container">>) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic Style A2 toast stack renderer sharing `NotificationStore`
 * and `.fui-toast-*` tokens with `@fuzen/ui/react`.
 */
export function createToastHost(options: VanillaToastHostOptions = {}): VanillaToastHostHandle {
  const ownsStore = !options.store;
  const store =
    options.store ??
    new NotificationStore({
      sound: options.sound ?? false,
      reducedMotion: options.reducedMotion ?? false,
      keepHistory: options.keepHistory ?? true,
      maxVisible: options.maxVisible ?? 5,
      maxHistory: options.maxHistory ?? 50,
    });

  let showCountdown = options.showCountdown ?? true;
  let reducedMotion = options.reducedMotion ?? false;
  let density: NotificationDensity = options.density ?? "compact";

  const root = el("div", "fui-toast-stack");
  root.setAttribute("aria-live", "polite");
  root.setAttribute("aria-relevant", "additions text");
  root.dataset.fuiToastDensity = density;
  if (reducedMotion) root.dataset.fuiReducedMotion = "true";
  if (options.bottomOffset !== undefined) {
    root.style.setProperty("--fui-toast-bottom", toCssLength(options.bottomOffset));
  }

  const parent = options.container ?? document.body;
  parent.appendChild(root);

  const detachTooltips = options.manageTooltips ? attachTooltipHost(root) : null;

  let countdownTimer: ReturnType<typeof setInterval> | null = null;
  const fillNodes = new Map<number, HTMLDivElement>();

  const stopCountdownLoop = () => {
    if (countdownTimer !== null) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  };

  const syncCountdownLoop = (toasts: readonly NotificationRecord[], paused: boolean) => {
    const needsLoop =
      showCountdown &&
      !reducedMotion &&
      !paused &&
      toasts.some((toast) => !toast.leaving && !toast.actionBusy && toast.ttlMs !== null);
    if (!needsLoop) {
      stopCountdownLoop();
      return;
    }
    if (countdownTimer !== null) return;
    countdownTimer = setInterval(() => {
      const now = Date.now();
      const snap = store.getSnapshot();
      for (const toast of snap.toasts) {
        const fill = fillNodes.get(toast.id);
        if (!fill) continue;
        const ratio = store.getCountdownRatio(toast, now);
        if (ratio !== null) {
          fill.style.transform = `scaleX(${ratio.toFixed(3)})`;
        }
      }
    }, 80);
  };

  const render = () => {
    const snap = store.getSnapshot();
    const now = Date.now();
    fillNodes.clear();
    root.replaceChildren();

    for (const toast of snap.toasts) {
      const slot = el("div", "fui-toast-slot");
      if (toast.leaving) slot.dataset.leaving = "true";
      slot.addEventListener("mouseenter", () => {
        if (!toast.leaving) store.setPaused(true);
      });
      slot.addEventListener("mouseleave", () => store.setPaused(false));

      const innerSlot = el("div", "fui-toast-slot-inner");
      const card = el("div", "fui-toast-card");
      card.dataset.tone = toast.tone;
      if (toast.cardStyle === "milestone") card.dataset.cardStyle = "milestone";
      card.setAttribute("role", toast.tone === "error" ? "alert" : "status");
      card.addEventListener("click", () => store.dismiss(toast.id));
      card.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          store.dismiss(toast.id);
        }
      });

      const inner = el("div", "fui-toast-inner");
      inner.appendChild(svgSpan(TONE_ICONS[toast.tone], "fui-toast-lead-icon"));

      const content = el("div", "fui-toast-content");
      const titleRow = el("div", "fui-toast-title-row");
      titleRow.appendChild(el("div", "fui-toast-card-title", toast.title));
      if (toast.badge) {
        titleRow.appendChild(el("span", "fui-toast-badge", toast.badge));
      }
      if (toast.count > 1) {
        const badge = el(
          "span",
          toast.revision > 0 ? "fui-toast-count fui-toast-count-bump" : "fui-toast-count",
          `×${toast.count}`,
        );
        titleRow.appendChild(badge);
      }
      content.appendChild(titleRow);

      if (toast.message) {
        content.appendChild(el("div", "fui-toast-message", toast.message));
      }
      if (toast.detail) {
        content.appendChild(el("div", "fui-toast-detail", toast.detail));
      }
      if (toast.chips && toast.chips.length > 0) {
        const chipsRow = el("div", "fui-toast-chips");
        for (const chip of toast.chips) {
          const chipEl = el("span", "fui-toast-chip");
          if (chip.tone && chip.tone !== "neutral") chipEl.dataset.chipTone = chip.tone;
          chipEl.appendChild(el("span", "fui-toast-chip-value", String(chip.value)));
          chipEl.appendChild(el("span", undefined, chip.label));
          chipsRow.appendChild(chipEl);
        }
        content.appendChild(chipsRow);
      }
      if (toast.action) {
        const actionRow = el("div", "fui-toast-action-row");
        const button = el(
          "button",
          toast.action.variant === "danger"
            ? "fui-toast-action-btn fui-toast-action-btn--danger"
            : "fui-toast-action-btn",
        );
        button.type = "button";
        button.disabled = toast.actionBusy;
        if (toast.actionBusy) {
          button.appendChild(svgSpan(ICONS.loader, "fui-spin"));
        } else if (toast.action.label === "Undo") {
          button.appendChild(svgSpan(ICONS.undo));
        }
        button.appendChild(el("span", undefined, toast.action.label));
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          void store.runAction(toast.id);
        });
        actionRow.appendChild(button);
        content.appendChild(actionRow);
      }
      inner.appendChild(content);

      const closeButton = el("button", "fui-toast-close");
      closeButton.type = "button";
      closeButton.setAttribute("aria-label", "Dismiss");
      closeButton.dataset.tooltip = "Dismiss";
      closeButton.appendChild(svgSpan(ICONS.close));
      closeButton.addEventListener("click", (event) => {
        event.stopPropagation();
        store.dismiss(toast.id);
      });
      inner.appendChild(closeButton);
      card.appendChild(inner);

      const ratio = store.getCountdownRatio(toast, now);
      if (showCountdown && ratio !== null) {
        const track = el("div", "fui-toast-countdown");
        track.setAttribute("aria-hidden", "true");
        const fill = el("div", "fui-toast-countdown-fill");
        fill.style.transform = `scaleX(${ratio.toFixed(3)})`;
        fillNodes.set(toast.id, fill);
        track.appendChild(fill);
        card.appendChild(track);
      }

      innerSlot.appendChild(card);
      slot.appendChild(innerSlot);
      root.appendChild(slot);
    }

    syncCountdownLoop(snap.toasts, snap.paused);
  };

  const unsubscribe = store.subscribe(render);
  render();

  return {
    store,
    element: root,
    show: (input, source) => store.push(input, source),
    dismiss: (id) => store.dismiss(id),
    clear: () => store.clear(),
    updateOptions(partial) {
      if (partial.showCountdown !== undefined) showCountdown = partial.showCountdown;
      if (partial.reducedMotion !== undefined) {
        reducedMotion = partial.reducedMotion;
        if (reducedMotion) root.dataset.fuiReducedMotion = "true";
        else delete root.dataset.fuiReducedMotion;
      }
      if (partial.density !== undefined) {
        density = partial.density;
        root.dataset.fuiToastDensity = density;
      }
      if (partial.bottomOffset !== undefined) {
        root.style.setProperty("--fui-toast-bottom", toCssLength(partial.bottomOffset));
      }
      store.configure({
        sound: partial.sound,
        reducedMotion: partial.reducedMotion,
        keepHistory: partial.keepHistory,
        maxVisible: partial.maxVisible,
        maxHistory: partial.maxHistory,
      });
      render();
    },
    destroy() {
      stopCountdownLoop();
      unsubscribe();
      detachTooltips?.();
      root.remove();
      if (ownsStore) store.destroy();
    },
  };
}

export interface VanillaNotificationHistoryOptions {
  store?: NotificationStore;
  entries?: readonly NotificationHistoryEntry[];
  container?: HTMLElement;
  bellContainer?: HTMLElement;
  titleBarHeight?: number | string;
  reducedMotion?: boolean;
  title?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  onSelect?: (entry: NotificationHistoryEntry) => void;
  onRemove?: (id: number) => void;
  onMarkAllRead?: () => void;
  onClearAll?: () => void;
}

export interface VanillaNotificationHistoryHandle {
  bellElement: HTMLButtonElement | null;
  drawerElement: HTMLElement;
  open: () => void;
  close: () => void;
  toggle: () => void;
  setEntries: (entries: readonly NotificationHistoryEntry[]) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic right slide-over Notification History drawer (and optional title-bar bell).
 */
export function createNotificationHistoryDrawer(
  options: VanillaNotificationHistoryOptions = {},
): VanillaNotificationHistoryHandle {
  const store = options.store ?? null;
  let manualEntries: readonly NotificationHistoryEntry[] = options.entries ?? [];
  let isOpen = false;
  let filter: NotificationHistoryFilter = "all";
  let confirmClear = false;
  let confirmTimer: ReturnType<typeof setTimeout> | null = null;

  const getEntries = (): readonly NotificationHistoryEntry[] =>
    store ? store.getSnapshot().history : manualEntries;

  const parent = options.container ?? document.body;
  const backdrop = el("div", "fui-notif-drawer-backdrop");
  backdrop.hidden = true;
  backdrop.addEventListener("click", () => close());

  const drawer = el("aside", "fui-notif-drawer");
  drawer.hidden = true;
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-label", options.title ?? "Notifications");
  if (options.reducedMotion) drawer.dataset.fuiReducedMotion = "true";
  if (options.titleBarHeight !== undefined) {
    const h = toCssLength(options.titleBarHeight);
    backdrop.style.setProperty("--fui-title-bar-height", h);
    drawer.style.setProperty("--fui-title-bar-height", h);
  }

  let bellButton: HTMLButtonElement | null = null;
  if (options.bellContainer) {
    bellButton = el("button", "fui-notif-bell");
    bellButton.type = "button";
    bellButton.dataset.tooltip = options.title ?? "Notifications";
    bellButton.setAttribute("aria-expanded", "false");
    bellButton.appendChild(svgSpan(ICONS.bell));
    bellButton.addEventListener("click", () => toggle());
    options.bellContainer.appendChild(bellButton);
  }

  const updateBell = (unread: number) => {
    if (!bellButton) return;
    const label = options.title ?? "Notifications";
    bellButton.setAttribute("aria-expanded", String(isOpen));
    bellButton.setAttribute("aria-label", unread > 0 ? `${label} (${unread} unread)` : label);
    bellButton.querySelector(".fui-notif-bell-badge")?.remove();
    if (unread > 0) {
      const badge = el("span", "fui-notif-bell-badge", unread > 99 ? "99+" : String(unread));
      badge.setAttribute("aria-hidden", "true");
      bellButton.appendChild(badge);
    }
  };

  const renderDrawer = () => {
    const entries = getEntries();
    const unread = entries.reduce((total, item) => total + (item.read ? 0 : 1), 0);
    updateBell(unread);

    backdrop.hidden = !isOpen;
    drawer.hidden = !isOpen;
    if (!isOpen) return;

    drawer.replaceChildren();

    const head = el("div", "fui-notif-drawer-head");
    const titleGroup = el("div", "fui-notif-drawer-title-group");
    titleGroup.appendChild(el("h2", "fui-notif-drawer-title", options.title ?? "Notifications"));
    if (unread > 0) {
      titleGroup.appendChild(el("span", "fui-notif-drawer-unread-pill", `${unread} unread`));
    }
    head.appendChild(titleGroup);

    const actions = el("div", "fui-notif-drawer-actions");
    const markAllBtn = el("button", "fui-toast-action-btn", "Mark All Read");
    markAllBtn.type = "button";
    markAllBtn.disabled = unread === 0;
    markAllBtn.addEventListener("click", () => {
      if (store) store.markAllRead();
      options.onMarkAllRead?.();
    });
    actions.appendChild(markAllBtn);

    const clearBtn = el(
      "button",
      confirmClear
        ? "fui-toast-action-btn fui-toast-action-btn--danger"
        : "fui-toast-action-btn",
      confirmClear ? "Confirm Clear" : "Clear All",
    );
    clearBtn.type = "button";
    clearBtn.disabled = entries.length === 0;
    clearBtn.addEventListener("click", () => {
      if (!confirmClear) {
        confirmClear = true;
        renderDrawer();
        if (confirmTimer !== null) clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => {
          confirmClear = false;
          confirmTimer = null;
          renderDrawer();
        }, 3000);
        return;
      }
      if (confirmTimer !== null) {
        clearTimeout(confirmTimer);
        confirmTimer = null;
      }
      confirmClear = false;
      if (store) store.clearHistory();
      options.onClearAll?.();
      renderDrawer();
    });
    actions.appendChild(clearBtn);
    head.appendChild(actions);
    drawer.appendChild(head);

    const filtersBar = el("div", "fui-notif-drawer-filters");
    filtersBar.setAttribute("role", "group");
    filtersBar.setAttribute("aria-label", "Filter Notifications");
    const chips: readonly { id: NotificationHistoryFilter; label: string }[] = [
      { id: "all", label: "All" },
      { id: "unread", label: unread > 0 ? `Unread (${unread})` : "Unread" },
      { id: "issues", label: "Issues" },
      { id: "missed", label: "Missed" },
    ];
    for (const chip of chips) {
      const btn = el("button", "fui-notif-filter-chip", chip.label);
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(filter === chip.id));
      btn.addEventListener("click", () => {
        filter = chip.id;
        renderDrawer();
      });
      filtersBar.appendChild(btn);
    }
    drawer.appendChild(filtersBar);

    const list = el("div", "fui-notif-drawer-list");
    const filtered = filterNotificationHistory(entries, filter);
    if (filtered.length === 0) {
      const empty = el("div", "fui-notif-empty");
      const iconBox = el("div", "fui-notif-empty-icon");
      iconBox.appendChild(svgSpan(ICONS.bell));
      empty.appendChild(iconBox);
      empty.appendChild(el("h3", "fui-notif-empty-title", options.emptyTitle ?? "All Caught Up"));
      empty.appendChild(
        el(
          "p",
          "fui-notif-empty-desc",
          options.emptyDescription ?? "No notifications match this filter.",
        ),
      );
      list.appendChild(empty);
    } else {
      for (const entry of filtered) {
        const row = el("div", "fui-notif-row");
        row.dataset.unread = entry.read ? "false" : "true";
        row.addEventListener("click", () => {
          if (store) store.markRead(entry.id);
          options.onSelect?.(entry);
        });

        const iconWrap = el("span", "fui-notif-row-icon");
        iconWrap.dataset.tone = entry.tone;
        iconWrap.appendChild(svgSpan(entry.app?.iconSvg ?? TONE_ICONS[entry.tone]));
        row.appendChild(iconWrap);

        const body = el("div", "fui-notif-row-body");
        const top = el("div", "fui-notif-row-top");
        if (!entry.read) {
          const dot = el("span", "fui-notif-unread-dot");
          dot.setAttribute("aria-hidden", "true");
          top.appendChild(dot);
        }
        top.appendChild(el("span", "fui-notif-row-title", entry.title));
        top.appendChild(el("span", "fui-notif-row-time", formatNotificationTime(entry.createdAt)));
        body.appendChild(top);

        if (entry.message) {
          body.appendChild(el("div", "fui-notif-row-msg", entry.message));
        }
        if (entry.chips && entry.chips.length > 0) {
          const chipsRow = el("div", "fui-toast-chips");
          for (const chip of entry.chips) {
            const chipEl = el("span", "fui-toast-chip");
            if (chip.tone && chip.tone !== "neutral") chipEl.dataset.chipTone = chip.tone;
            chipEl.appendChild(el("span", "fui-toast-chip-value", String(chip.value)));
            chipEl.appendChild(el("span", undefined, chip.label));
            chipsRow.appendChild(chipEl);
          }
          body.appendChild(chipsRow);
        }

        const meta = el("div", "fui-notif-row-meta");
        const toneChip = el("span", "fui-notif-tone-chip", entry.badge ?? TONE_LABELS[entry.tone]);
        toneChip.dataset.tone = entry.tone;
        meta.appendChild(toneChip);
        const originParts = [entry.app?.shortName ?? entry.app?.name, entry.target?.label].filter(
          Boolean,
        );
        if (originParts.length > 0) {
          meta.appendChild(el("span", "fui-notif-row-origin", originParts.join(" · ")));
        }
        if (entry.source === "dnd") {
          const missed = el("span", "fui-notif-missed-badge", "Missed");
          missed.dataset.tooltip = "Suppressed during fullscreen or Do Not Disturb";
          meta.appendChild(missed);
        }
        body.appendChild(meta);
        row.appendChild(body);

        const removeBtn = el("button", "fui-toast-close");
        removeBtn.type = "button";
        removeBtn.setAttribute("aria-label", "Remove");
        removeBtn.dataset.tooltip = "Remove";
        removeBtn.appendChild(svgSpan(ICONS.close));
        removeBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          if (store) store.removeHistory(entry.id);
          options.onRemove?.(entry.id);
        });
        row.appendChild(removeBtn);

        list.appendChild(row);
      }
    }
    drawer.appendChild(list);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (isOpen && event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };
  document.addEventListener("keydown", onKeyDown);

  const open = () => {
    isOpen = true;
    renderDrawer();
  };
  const close = () => {
    isOpen = false;
    renderDrawer();
  };
  const toggle = () => {
    isOpen = !isOpen;
    renderDrawer();
  };

  parent.append(backdrop, drawer);
  const unsubscribe = store ? store.subscribe(renderDrawer) : null;
  renderDrawer();

  return {
    bellElement: bellButton,
    drawerElement: drawer,
    open,
    close,
    toggle,
    setEntries(entries) {
      manualEntries = entries;
      renderDrawer();
    },
    destroy() {
      if (confirmTimer !== null) clearTimeout(confirmTimer);
      document.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
      bellButton?.remove();
      backdrop.remove();
      drawer.remove();
    },
  };
}
