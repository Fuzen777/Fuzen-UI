/**
 * Pure zero-dependency notification store, types, burst coalescing, hover pause,
 * async action state machine, history ring buffer, and opt-in Web Audio chime.
 */

export type NotificationTone = "info" | "success" | "warning" | "error";

export type NotificationSource = "in-app" | "desktop" | "dnd";

export type NotificationCorner = "br" | "tr" | "bl" | "tl";

export type DesktopNotificationMode = "custom" | "native" | "off";

export type NotificationHistoryFilter = "all" | "unread" | "issues" | "missed";

export type NotificationDensity = "compact" | "comfortable";

export type NotificationCoalesceScope = "key" | "key-and-title";

export interface NotificationActionError {
  title: string;
  message?: string;
  detail?: string;
  retryLabel?: string;
}

export interface NotificationAction {
  label: string;
  variant?: "secondary" | "danger";
  /** Return a Promise to show an inline busy spinner and pause timers until settled. */
  onClick: () => void | Promise<void>;
  /** Optional error mapper when an async action rejects; morphs the card into a sticky Error toast. */
  describeError?: (error: unknown) => NotificationActionError;
}

export interface NotificationAppIdentity {
  id: string;
  name: string;
  shortName?: string;
  iconSvg?: string;
}

export interface NotificationTarget {
  id: string;
  label: string;
}

export interface NotificationInput {
  tone: NotificationTone;
  title: string;
  message?: string;
  /** Optional muted secondary line (error cause, skipped summary, path, etc.). */
  detail?: string;
  /** Logical category key for 1 s burst coalescing. */
  coalesceKey?: string;
  /** Whether coalescing matches `coalesceKey` alone or `coalesceKey` + `title`. Defaults to `"key"`. */
  coalesceScope?: NotificationCoalesceScope;
  /** Coalesced count increment (defaults to 1). */
  count?: number;
  coalescedCopy?: (count: number) => { title: string; message?: string; detail?: string };
  /** Auto-dismiss delay in ms. Defaults to 5000 (9000 with action); null = sticky until dismissed. */
  ttlMs?: number | null;
  action?: NotificationAction;
  /** Desktop-only metadata for click-to-focus routing and Avatar + Tone Dot identity. */
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  /** Whether to append this notification into the History buffer. Defaults to `true`. */
  recordHistory?: boolean;
}

export interface NotificationRecord {
  id: number;
  tone: NotificationTone;
  title: string;
  message?: string;
  detail?: string;
  coalesceKey?: string;
  coalesceScope: NotificationCoalesceScope;
  count: number;
  revision: number;
  coalescedCopy?: (count: number) => { title: string; message?: string; detail?: string };
  ttlMs: number | null;
  remainingMs: number | null;
  startedAt: number | null;
  action?: NotificationAction;
  actionBusy: boolean;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  leaving: boolean;
  read: boolean;
  source: NotificationSource;
  createdAt: number;
  updatedAt: number;
}

export interface NotificationHistoryEntry {
  id: number;
  tone: NotificationTone;
  title: string;
  message?: string;
  detail?: string;
  count: number;
  read: boolean;
  source: NotificationSource;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  createdAt: number;
  updatedAt: number;
}

export interface NotificationSnapshot {
  toasts: readonly NotificationRecord[];
  history: readonly NotificationHistoryEntry[];
  paused: boolean;
  unreadCount: number;
}

export interface NotificationStoreOptions {
  maxVisible?: number;
  maxHistory?: number;
  coalesceWindowMs?: number;
  exitMs?: number;
  sound?: boolean;
  reducedMotion?: boolean;
  keepHistory?: boolean;
  now?: () => number;
  setTimeoutFn?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void;
  playSoundFn?: (tone: NotificationTone) => void;
}

export const DEFAULT_TOAST_TTL_MS = 5000;
export const DEFAULT_ACTION_TOAST_TTL_MS = 9000;
export const DEFAULT_COALESCE_WINDOW_MS = 1000;
export const DEFAULT_MAX_VISIBLE_TOASTS = 5;
export const DEFAULT_MAX_HISTORY = 50;
export const TOAST_EXIT_MS = 240;

let sharedAudioContext: AudioContext | null = null;

/**
 * Plays a gentle two-note Web Audio sine chime for the given notification tone.
 * Safe no-op in environments without Web Audio support.
 */
export function playNotificationChime(tone: NotificationTone): void {
  try {
    const AudioCtx =
      typeof window !== "undefined"
        ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtx) return;
    sharedAudioContext = sharedAudioContext ?? new AudioCtx();
    const now = sharedAudioContext.currentTime;
    const oscillator = sharedAudioContext.createOscillator();
    const gain = sharedAudioContext.createGain();
    const frequencies: Record<NotificationTone, readonly [number, number]> = {
      info: [523.25, 659.25],
      success: [587.33, 880],
      warning: [440, 392],
      error: [329.63, 261.63],
    };
    const [startFreq, endFreq] = frequencies[tone];
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(startFreq, now);
    oscillator.frequency.exponentialRampToValueAtTime(endFreq, now + 0.09);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    oscillator.connect(gain);
    gain.connect(sharedAudioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.24);
  } catch {
    // Ignore audio errors when autoplay is blocked or AudioContext is unavailable.
  }
}

/** Filters notification history entries by the four drawer chips (`All`, `Unread`, `Issues`, `Missed`). */
export function filterNotificationHistory(
  entries: readonly NotificationHistoryEntry[],
  filter: NotificationHistoryFilter,
): NotificationHistoryEntry[] {
  switch (filter) {
    case "unread":
      return entries.filter((entry) => !entry.read);
    case "issues":
      return entries.filter((entry) => entry.tone === "warning" || entry.tone === "error");
    case "missed":
      return entries.filter((entry) => entry.source === "dnd");
    case "all":
    default:
      return [...entries];
  }
}

/** Formats a timestamp as `HH:MM` (24-hour tabular-friendly string). */
export function formatNotificationTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

interface InternalConfig {
  maxVisible: number;
  maxHistory: number;
  coalesceWindowMs: number;
  exitMs: number;
  sound: boolean;
  reducedMotion: boolean;
  keepHistory: boolean;
}

/**
 * Stateful, framework-agnostic notification stack and history store.
 */
export class NotificationStore {
  private nextId = 1;
  private nextHistoryId = 1;
  private config: InternalConfig;
  private readonly now: () => number;
  private readonly setTimeoutFn: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimeoutFn: (handle: ReturnType<typeof setTimeout>) => void;
  private readonly playSoundFn: (tone: NotificationTone) => void;

  private toasts: NotificationRecord[] = [];
  private history: NotificationHistoryEntry[] = [];
  private paused = false;
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  private exitTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private snapshot: NotificationSnapshot;

  constructor(options: NotificationStoreOptions = {}) {
    this.config = {
      maxVisible: Math.max(1, options.maxVisible ?? DEFAULT_MAX_VISIBLE_TOASTS),
      maxHistory: Math.max(0, options.maxHistory ?? DEFAULT_MAX_HISTORY),
      coalesceWindowMs: Math.max(0, options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS),
      exitMs: Math.max(0, options.exitMs ?? TOAST_EXIT_MS),
      sound: options.sound ?? false,
      reducedMotion: options.reducedMotion ?? false,
      keepHistory: options.keepHistory ?? true,
    };
    this.now = options.now ?? (() => Date.now());
    this.setTimeoutFn = options.setTimeoutFn ?? ((cb, ms) => setTimeout(cb, ms));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
    this.playSoundFn = options.playSoundFn ?? playNotificationChime;
    this.snapshot = this.buildSnapshot();
  }

  private buildSnapshot(): NotificationSnapshot {
    const unreadCount = this.history.reduce((total, entry) => total + (entry.read ? 0 : 1), 0);
    return {
      toasts: this.toasts.map((toast) => ({ ...toast })),
      history: this.history.map((entry) => ({ ...entry })),
      paused: this.paused,
      unreadCount,
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private clearTimer(id: number): void {
    const handle = this.timers.get(id);
    if (handle !== undefined) {
      this.clearTimeoutFn(handle);
      this.timers.delete(id);
    }
  }

  private clearExitTimer(id: number): void {
    const handle = this.exitTimers.get(id);
    if (handle !== undefined) {
      this.clearTimeoutFn(handle);
      this.exitTimers.delete(id);
    }
  }

  private scheduleTimer(toast: NotificationRecord): void {
    this.clearTimer(toast.id);
    if (
      toast.leaving ||
      toast.actionBusy ||
      this.paused ||
      toast.ttlMs === null ||
      toast.remainingMs === null
    ) {
      toast.startedAt = null;
      return;
    }
    const delay = Math.max(0, toast.remainingMs);
    toast.startedAt = this.now();
    const handle = this.setTimeoutFn(() => {
      this.timers.delete(toast.id);
      this.dismiss(toast.id);
    }, delay);
    this.timers.set(toast.id, handle);
  }

  private pauseToastClock(toast: NotificationRecord, now: number): void {
    this.clearTimer(toast.id);
    if (toast.startedAt !== null && toast.remainingMs !== null) {
      const elapsed = Math.max(0, now - toast.startedAt);
      toast.remainingMs = Math.max(0, toast.remainingMs - elapsed);
    }
    toast.startedAt = null;
  }

  private appendHistory(entry: Omit<NotificationHistoryEntry, "id">): void {
    if (!this.config.keepHistory || this.config.maxHistory === 0) return;
    this.history.unshift({ id: this.nextHistoryId++, ...entry });
    while (this.history.length > this.config.maxHistory) {
      this.history.pop();
    }
  }

  private updateHistoryForCoalesce(toast: NotificationRecord): void {
    if (!this.config.keepHistory) return;
    const match = this.history.find(
      (entry) =>
        entry.source === toast.source &&
        entry.title === toast.title &&
        Math.abs(toast.updatedAt - entry.updatedAt) <= this.config.coalesceWindowMs,
    );
    if (match) {
      match.count = toast.count;
      match.message = toast.message;
      match.detail = toast.detail;
      match.tone = toast.tone;
      match.updatedAt = toast.updatedAt;
    }
  }

  /** Subscribes to store snapshot updates and returns an unsubscribe function. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Returns the current immutable snapshot (safe for `useSyncExternalStore`). */
  getSnapshot = (): NotificationSnapshot => this.snapshot;

  /** Updates runtime store options cleanly. */
  configure(
    partial: Partial<
      Pick<
        NotificationStoreOptions,
        "sound" | "reducedMotion" | "keepHistory" | "maxVisible" | "maxHistory" | "coalesceWindowMs"
      >
    >,
  ): void {
    if (partial.sound !== undefined) this.config.sound = partial.sound;
    if (partial.reducedMotion !== undefined) this.config.reducedMotion = partial.reducedMotion;
    if (partial.keepHistory !== undefined) this.config.keepHistory = partial.keepHistory;
    if (partial.maxVisible !== undefined) this.config.maxVisible = Math.max(1, partial.maxVisible);
    if (partial.maxHistory !== undefined) {
      this.config.maxHistory = Math.max(0, partial.maxHistory);
      if (this.history.length > this.config.maxHistory) {
        this.history.length = this.config.maxHistory;
      }
    }
    if (partial.coalesceWindowMs !== undefined) {
      this.config.coalesceWindowMs = Math.max(0, partial.coalesceWindowMs);
    }
    this.emit();
  }

  /** Pushes a new notification onto the stack (or coalesces in-place within `coalesceWindowMs`). */
  push(input: NotificationInput, source: NotificationSource = "in-app"): number {
    const now = this.now();
    const added = Math.max(1, input.count ?? 1);
    const scope = input.coalesceScope ?? "key";

    if (input.coalesceKey) {
      const existing = [...this.toasts]
        .reverse()
        .find(
          (item) =>
            !item.leaving &&
            item.coalesceKey === input.coalesceKey &&
            (scope !== "key-and-title" || item.title === input.title) &&
            now - item.updatedAt <= this.config.coalesceWindowMs,
        );
      if (existing) {
        existing.count += added;
        existing.revision += 1;
        existing.tone = input.tone;
        existing.updatedAt = now;
        if (input.action !== undefined) existing.action = input.action;
        if (input.app !== undefined) existing.app = input.app;
        if (input.target !== undefined) existing.target = input.target;
        const copyFn = input.coalescedCopy ?? existing.coalescedCopy;
        if (copyFn) {
          existing.coalescedCopy = copyFn;
          const nextCopy = copyFn(existing.count);
          existing.title = nextCopy.title;
          existing.message = nextCopy.message;
          existing.detail = nextCopy.detail;
        } else {
          existing.title = input.title;
          existing.message = input.message;
          existing.detail = input.detail;
        }
        const resolvedTtl =
          input.ttlMs === undefined ? existing.ttlMs : input.ttlMs;
        existing.ttlMs = resolvedTtl;
        existing.remainingMs = resolvedTtl;
        this.scheduleTimer(existing);
        this.updateHistoryForCoalesce(existing);
        if (this.config.sound) this.playSoundFn(existing.tone);
        this.emit();
        return existing.id;
      }
    }

    const ttlMs =
      input.ttlMs === undefined
        ? input.action
          ? DEFAULT_ACTION_TOAST_TTL_MS
          : DEFAULT_TOAST_TTL_MS
        : input.ttlMs;

    const record: NotificationRecord = {
      id: this.nextId++,
      tone: input.tone,
      title: input.title,
      message: input.message,
      detail: input.detail,
      coalesceKey: input.coalesceKey,
      coalesceScope: scope,
      count: added,
      revision: 0,
      coalescedCopy: input.coalescedCopy,
      ttlMs,
      remainingMs: ttlMs,
      startedAt: null,
      action: input.action,
      actionBusy: false,
      app: input.app,
      target: input.target,
      leaving: false,
      read: false,
      source,
      createdAt: now,
      updatedAt: now,
    };

    this.toasts.push(record);
    this.evictOverflow();
    this.scheduleTimer(record);

    if (input.recordHistory !== false) {
      this.appendHistory({
        tone: record.tone,
        title: record.title,
        message: record.message,
        detail: record.detail,
        count: record.count,
        read: false,
        source,
        app: record.app,
        target: record.target,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (this.config.sound) this.playSoundFn(record.tone);
    this.emit();
    return record.id;
  }

  private evictOverflow(): void {
    while (this.toasts.filter((toast) => !toast.leaving).length > this.config.maxVisible) {
      const oldestNonSticky = this.toasts.find((toast) => !toast.leaving && toast.ttlMs !== null);
      const victim = oldestNonSticky ?? this.toasts.find((toast) => !toast.leaving);
      if (!victim) break;
      this.removeImmediately(victim.id);
    }
  }

  private removeImmediately(id: number): void {
    this.clearTimer(id);
    this.clearExitTimer(id);
    this.toasts = this.toasts.filter((toast) => toast.id !== id);
    if (!this.toasts.some((toast) => !toast.leaving)) {
      this.paused = false;
    }
  }

  /** Records an alert suppressed during fullscreen or Do Not Disturb directly into History as `Missed`. */
  recordMissed(input: NotificationInput): void {
    const now = this.now();
    this.appendHistory({
      tone: input.tone,
      title: input.title,
      message: input.message,
      detail: input.detail,
      count: Math.max(1, input.count ?? 1),
      read: false,
      source: "dnd",
      app: input.app,
      target: input.target,
      createdAt: now,
      updatedAt: now,
    });
    this.emit();
  }

  /** Dismisses a single toast smoothly (or immediately under Reduced Motion). */
  dismiss(id: number): void {
    const toast = this.toasts.find((item) => item.id === id);
    if (!toast || toast.leaving) return;
    this.clearTimer(id);
    toast.startedAt = null;

    if (this.config.reducedMotion || this.config.exitMs === 0) {
      this.removeImmediately(id);
      this.emit();
      return;
    }

    toast.leaving = true;
    // If no active non-leaving toast remains, clear pause right away so future toasts never stall.
    if (!this.toasts.some((item) => !item.leaving)) {
      this.paused = false;
    }
    this.emit();

    const handle = this.setTimeoutFn(() => {
      this.exitTimers.delete(id);
      this.toasts = this.toasts.filter((item) => item.id !== id);
      if (!this.toasts.some((item) => !item.leaving)) {
        this.paused = false;
      }
      this.emit();
    }, this.config.exitMs);
    this.exitTimers.set(id, handle);
  }

  /** Clears all active toasts and resets hover pause. */
  clear(): void {
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    for (const id of [...this.exitTimers.keys()]) this.clearExitTimer(id);
    this.toasts = [];
    this.paused = false;
    this.emit();
  }

  /** Pauses or resumes every active timed toast in the stack. */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    const now = this.now();
    for (const toast of this.toasts) {
      if (toast.leaving || toast.actionBusy) continue;
      if (paused) {
        this.pauseToastClock(toast, now);
      } else {
        this.scheduleTimer(toast);
      }
    }
    this.emit();
  }

  /** Runs a toast's action with async spinner and failure-to-sticky-error morph support. */
  async runAction(id: number): Promise<void> {
    const toast = this.toasts.find((item) => item.id === id && !item.leaving);
    const action = toast?.action;
    if (!toast || !action || toast.actionBusy) return;

    const now = this.now();
    let result: void | Promise<void>;
    try {
      result = action.onClick();
    } catch (error) {
      this.handleActionFailure(toast, action, error);
      return;
    }

    if (!(result instanceof Promise)) {
      this.dismiss(id);
      return;
    }

    toast.actionBusy = true;
    this.pauseToastClock(toast, now);
    this.emit();

    try {
      await result;
      this.dismiss(id);
    } catch (error) {
      const current = this.toasts.find((item) => item.id === id && !item.leaving);
      if (!current) return;
      this.handleActionFailure(current, action, error);
    }
  }

  private handleActionFailure(
    toast: NotificationRecord,
    originalAction: NotificationAction,
    error: unknown,
  ): void {
    if (!originalAction.describeError) {
      this.dismiss(toast.id);
      return;
    }
    const described = originalAction.describeError(error);
    toast.actionBusy = false;
    toast.tone = "error";
    toast.title = described.title;
    toast.message = described.message;
    toast.detail = described.detail;
    toast.ttlMs = null;
    toast.remainingMs = null;
    toast.startedAt = null;
    toast.updatedAt = this.now();
    toast.action = {
      label: described.retryLabel ?? "Retry",
      variant: "danger",
      onClick: originalAction.onClick,
      describeError: originalAction.describeError,
    };
    this.clearTimer(toast.id);
    this.emit();
  }

  /** Returns the `[0, 1]` remaining countdown ratio, or `null` for sticky/unbounded toasts. */
  getCountdownRatio(toast: NotificationRecord, now: number = this.now()): number | null {
    if (toast.ttlMs === null || toast.ttlMs <= 0 || toast.remainingMs === null) {
      return null;
    }
    if (toast.leaving) return 0;
    if (this.paused || toast.actionBusy || toast.startedAt === null) {
      return Math.max(0, Math.min(1, toast.remainingMs / toast.ttlMs));
    }
    const remaining = Math.max(0, toast.remainingMs - Math.max(0, now - toast.startedAt));
    return Math.max(0, Math.min(1, remaining / toast.ttlMs));
  }

  /** Marks one history entry read. */
  markRead(id: number): void {
    const entry = this.history.find((item) => item.id === id);
    if (!entry || entry.read) return;
    entry.read = true;
    this.emit();
  }

  /** Marks every history entry read. */
  markAllRead(): void {
    let changed = false;
    for (const entry of this.history) {
      if (!entry.read) {
        entry.read = true;
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /** Removes a single entry from history. */
  removeHistory(id: number): void {
    const next = this.history.filter((item) => item.id !== id);
    if (next.length === this.history.length) return;
    this.history = next;
    this.emit();
  }

  /** Clears all entries from history. */
  clearHistory(): void {
    if (this.history.length === 0) return;
    this.history = [];
    this.emit();
  }

  /** Returns the number of unread history entries. */
  getUnreadCount(): number {
    return this.snapshot.unreadCount;
  }

  /** Returns history entries filtered for the drawer chips. */
  filterHistory(filter: NotificationHistoryFilter): NotificationHistoryEntry[] {
    return filterNotificationHistory(this.history, filter);
  }

  /** Disposes all pending timers and listeners. */
  destroy(): void {
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    for (const id of [...this.exitTimers.keys()]) this.clearExitTimer(id);
    this.listeners.clear();
  }
}
