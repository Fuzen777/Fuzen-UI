import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  NotificationAppIdentity,
  NotificationCardStyle,
  NotificationChip,
  NotificationCorner,
  NotificationSoundPreset,
  NotificationTarget,
  NotificationTone,
} from "../core/notifications.js";

const PLUGIN = "plugin:fuzen-notifications|";
const CHANGED_EVENT = "fuzen-notifications://changed";
const OPENED_EVENT = "fuzen-notifications://opened";
const MISSED_EVENT = "fuzen-notifications://missed";
const CONFIG_CHANGED_EVENT = "fuzen-notifications://config-changed";

export interface OverlayNotification {
  id: number;
  tone: NotificationTone;
  title: string;
  message?: string;
  detail?: string;
  cardStyle?: NotificationCardStyle;
  badge?: string;
  chips?: NotificationChip[];
  sound?: NotificationSoundPreset;
  count: number;
  revision: number;
  ttlMs?: number | null;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
}

export interface OverlayNotificationInput {
  tone?: NotificationTone;
  title: string;
  message?: string;
  detail?: string;
  cardStyle?: NotificationCardStyle;
  badge?: string;
  chips?: NotificationChip[];
  sound?: NotificationSoundPreset;
  coalesceKey?: string;
  coalesceScope?: "kind" | "kindAndTitle";
  coalescedTitle?: string;
  coalescedMessage?: string;
  count?: number;
  ttlMs?: number | null;
  sticky?: boolean;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
}

export interface OverlayConfig {
  corner: NotificationCorner;
  showCountdown: boolean;
  sound: boolean;
  overlayUrl: string;
  app?: NotificationAppIdentity;
}

const DEFAULT_CONFIG: OverlayConfig = {
  corner: "br",
  showCountdown: true,
  sound: false,
  overlayUrl: "index.html?window=fuzen-toasts",
};

function reportFailure(action: string) {
  return (error: unknown) => console.error(`@fuzen/ui: couldn't ${action}.`, error);
}

/** Fetches the active desktop overlay notification snapshot. */
export async function getOverlayNotifications(): Promise<OverlayNotification[]> {
  if (!isTauri()) return [];
  try {
    return await invoke<OverlayNotification[]>(`${PLUGIN}get_notifications`);
  } catch (error) {
    reportFailure("read overlay notifications")(error);
    return [];
  }
}

/** Pushes a notification to the coordinated desktop overlay plugin. */
export async function pushDesktopNotification(input: OverlayNotificationInput): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    return await invoke<boolean>(`${PLUGIN}push_notification`, { input });
  } catch (error) {
    reportFailure("show desktop notification")(error);
    return false;
  }
}

/** Dismisses one overlay card without focusing the host app. */
export async function dismissOverlayNotification(id: number): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke(`${PLUGIN}dismiss_notification`, { id });
  } catch (error) {
    reportFailure("dismiss desktop notification")(error);
  }
}

/** Dismisses a card, focuses the host window, and emits `opened` with its target. */
export async function openOverlayNotification(
  id: number,
  target?: NotificationTarget,
): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke(`${PLUGIN}open_notification`, { id, target: target ?? null });
  } catch (error) {
    reportFailure("open desktop notification")(error);
  }
}

/** Updates the transparent overlay window height from its `ResizeObserver`. */
export async function resizeOverlayWindow(height: number): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke(`${PLUGIN}resize_overlay`, { height });
  } catch (error) {
    reportFailure("resize notification overlay")(error);
  }
}

/** Hides the overlay window if no active card remains. */
export async function hideOverlayWindow(): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke(`${PLUGIN}hide_overlay`);
  } catch (error) {
    reportFailure("hide notification overlay")(error);
  }
}

/** Reads the current plugin configuration. */
export async function getOverlayConfig(): Promise<OverlayConfig> {
  if (!isTauri()) return { ...DEFAULT_CONFIG };
  try {
    return await invoke<OverlayConfig>(`${PLUGIN}get_overlay_config`);
  } catch (error) {
    reportFailure("read notification config")(error);
    return { ...DEFAULT_CONFIG };
  }
}

/** Updates plugin runtime configuration (corner, countdown, sound, app identity). */
export async function setOverlayConfig(config: OverlayConfig): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke(`${PLUGIN}set_overlay_config`, { config });
  } catch (error) {
    reportFailure("update notification config")(error);
  }
}

/** Listens for overlay stack snapshot updates. */
export function watchOverlayNotifications(
  handler: (notifications: OverlayNotification[]) => void,
): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const pending = listen<OverlayNotification[]>(CHANGED_EVENT, ({ payload }) => {
    if (active) handler(payload);
  });
  pending.catch(reportFailure("watch overlay notifications"));
  return () => {
    active = false;
    void pending.then((unlisten) => unlisten(), () => {});
  };
}

/** Listens for runtime config updates inside the overlay WebView. */
export function watchOverlayConfig(handler: (config: OverlayConfig) => void): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const pending = listen<OverlayConfig>(CONFIG_CHANGED_EVENT, ({ payload }) => {
    if (active) handler(payload);
  });
  pending.catch(reportFailure("watch notification config"));
  return () => {
    active = false;
    void pending.then((unlisten) => unlisten(), () => {});
  };
}

/** Listens for user clicks on desktop overlay cards (for navigation inside the host app). */
export function watchOpenedNotifications(
  handler: (target: NotificationTarget | null) => void,
): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const pending = listen<NotificationTarget | null>(OPENED_EVENT, ({ payload }) => {
    if (active) handler(payload ?? null);
  });
  pending.catch(reportFailure("watch opened notifications"));
  return () => {
    active = false;
    void pending.then((unlisten) => unlisten(), () => {});
  };
}

/** Listens for fullscreen/DND-suppressed notifications so the host can record them as `Missed`. */
export function watchMissedNotifications(
  handler: (notification: OverlayNotificationInput) => void,
): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const pending = listen<OverlayNotificationInput>(MISSED_EVENT, ({ payload }) => {
    if (active) handler(payload);
  });
  pending.catch(reportFailure("watch missed notifications"));
  return () => {
    active = false;
    void pending.then((unlisten) => unlisten(), () => {});
  };
}
