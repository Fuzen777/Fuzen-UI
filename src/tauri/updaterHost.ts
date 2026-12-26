import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UpdateMode, UpdaterApplyResult, UpdaterSnapshot } from "../core/updater.js";

const PLUGIN = "plugin:fuzen-updater|";
const STATE_EVENT = "fuzen-updater://state";
const READY_EVENT = "fuzen-updater://ready";
const RESULT_EVENT = "fuzen-updater://result";

function reportFailure(action: string) {
  return (error: unknown) => console.error(`@fuzen/ui: couldn't ${action}.`, error);
}

/** Reads the current updater snapshot from `tauri-plugin-fuzen-updater`. */
export async function getUpdaterState(): Promise<UpdaterSnapshot | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<UpdaterSnapshot>(`${PLUGIN}get_state`);
  } catch (error) {
    reportFailure("read updater state")(error);
    return null;
  }
}

/** Updates the active `UpdateMode` in the running plugin instance. */
export async function setUpdateMode(mode: UpdateMode): Promise<UpdaterSnapshot | null> {
  if (!isTauri()) return null;
  return invoke<UpdaterSnapshot>(`${PLUGIN}set_mode`, { mode });
}

/** Triggers a manual update check. */
export async function checkForUpdates(): Promise<UpdaterSnapshot | null> {
  if (!isTauri()) return null;
  return invoke<UpdaterSnapshot>(`${PLUGIN}check_now`);
}

/** Downloads, verifies, and stages the available update. */
export async function downloadUpdate(): Promise<UpdaterSnapshot | null> {
  if (!isTauri()) return null;
  return invoke<UpdaterSnapshot>(`${PLUGIN}download_update`);
}

/** Cancels an active download without closing the app. */
export async function cancelUpdateDownload(): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke(`${PLUGIN}cancel_download`);
  } catch (error) {
    reportFailure("cancel update download")(error);
  }
}

/** Applies the staged update and restarts the app. */
export async function applyUpdate(): Promise<void> {
  if (!isTauri()) return;
  await invoke(`${PLUGIN}apply_update`);
}

/** Reads and clears the last persisted update apply result. */
export async function consumeUpdateResult(): Promise<UpdaterApplyResult | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<UpdaterApplyResult | null>(`${PLUGIN}consume_last_result`);
  } catch (error) {
    reportFailure("consume update result")(error);
    return null;
  }
}

/** Converts an orphaned installation to portable mode in place and removes its orphaned uninstaller. */
export async function switchToPortable(): Promise<UpdaterSnapshot | null> {
  if (!isTauri()) return null;
  return invoke<UpdaterSnapshot>(`${PLUGIN}switch_to_portable`);
}

/** Downloads the latest signed installer, launches it interactively to repair Windows registration, and exits. */
export async function repairInstallation(): Promise<void> {
  if (!isTauri()) return;
  await invoke(`${PLUGIN}repair_installation`);
}

/** Subscribes to full `UpdaterSnapshot` updates. */
export function watchUpdaterState(handler: (snapshot: UpdaterSnapshot) => void): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const pending = listen<UpdaterSnapshot>(STATE_EVENT, ({ payload }) => {
    if (active) handler(payload);
  });
  pending.catch(reportFailure("watch updater state"));
  return () => {
    active = false;
    void pending.then((unlisten) => unlisten(), () => {});
  };
}

/** Subscribes to background download completion (`ready`) notifications. */
export function watchUpdateReady(handler: (snapshot: UpdaterSnapshot) => void): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const pending = listen<UpdaterSnapshot>(READY_EVENT, ({ payload }) => {
    if (active) handler(payload);
  });
  pending.catch(reportFailure("watch update ready"));
  return () => {
    active = false;
    void pending.then((unlisten) => unlisten(), () => {});
  };
}

/** Subscribes to post-apply outcomes (`updated` or `failed`). */
export function watchUpdateResult(handler: (result: UpdaterApplyResult) => void): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const pending = listen<UpdaterApplyResult>(RESULT_EVENT, ({ payload }) => {
    if (active) handler(payload);
  });
  pending.catch(reportFailure("watch update result"));
  return () => {
    active = false;
    void pending.then((unlisten) => unlisten(), () => {});
  };
}
