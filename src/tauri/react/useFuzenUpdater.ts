import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NotificationInput } from "../../core/notifications.js";
import {
  buildUpdateReadyToast,
  buildUpdateResultToast,
  parseOfferReleases,
  toUpdateOfferState,
  type UpdateMode,
  type UpdaterApplyResult,
  type UpdaterSnapshot,
} from "../../core/updater.js";
import type { ChangelogRelease, UpdateOfferState } from "../../core/types.js";
import {
  applyUpdate,
  cancelUpdateDownload,
  checkForUpdates,
  consumeUpdateResult,
  downloadUpdate,
  getUpdaterState,
  repairInstallation as repairInstallationHost,
  setUpdateMode,
  switchToPortable as switchToPortableHost,
  watchUpdateReady,
  watchUpdateResult,
  watchUpdaterState,
} from "../updaterHost.js";

export interface UseFuzenUpdaterOptions {
  /** Called once when a background auto-download finishes verifying and staging. */
  onReadyToast?: (toast: NotificationInput, snapshot: UpdaterSnapshot) => void;
  /** Called once for a persisted post-restart outcome (`updated` or `failed`). */
  onResultToast?: (toast: NotificationInput, result: UpdaterApplyResult) => void;
  /** Called when the user clicks `What's New` from an update-completed toast. */
  onOpenWhatsNew?: () => void;
  /** Called whenever the user changes the `UpdateMode` so the host app can persist it. */
  onPersistMode?: (mode: UpdateMode) => void | Promise<void>;
}

export interface FuzenUpdaterController {
  snapshot: UpdaterSnapshot | null;
  offerOpen: boolean;
  offerState: UpdateOfferState | null;
  offerReleases: ChangelogRelease[];
  shouldDeferWhatsNew: boolean;
  openOffer: () => void;
  closeOffer: () => void;
  setMode: (mode: UpdateMode) => Promise<void>;
  checkNow: () => Promise<void>;
  download: () => Promise<void>;
  cancel: () => Promise<void>;
  apply: () => Promise<void>;
  switchToPortable: () => Promise<void>;
  repairInstallation: () => Promise<void>;
}

/** Connects React apps to `tauri-plugin-fuzen-updater` and `WhatsNewModal` (`mode="offer"`). */
export function useFuzenUpdater(options: UseFuzenUpdaterOptions = {}): FuzenUpdaterController {
  const [snapshot, setSnapshot] = useState<UpdaterSnapshot | null>(null);
  const [offerOpen, setOfferOpen] = useState(false);
  const optionsRef = useRef(options);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  const apply = useCallback(async () => {
    await applyUpdate();
  }, []);

  const switchToPortable = useCallback(async () => {
    const next = await switchToPortableHost();
    if (next) setSnapshot(next);
  }, []);

  const repairInstallation = useCallback(async () => {
    await repairInstallationHost();
  }, []);

  const download = useCallback(async () => {
    const next = await downloadUpdate();
    if (next) setSnapshot(next);
  }, []);

  const cancel = useCallback(async () => {
    await cancelUpdateDownload();
  }, []);

  const checkNow = useCallback(async () => {
    const next = await checkForUpdates();
    if (next) setSnapshot(next);
  }, []);

  const setMode = useCallback(async (mode: UpdateMode) => {
    await optionsRef.current.onPersistMode?.(mode);
    const next = await setUpdateMode(mode);
    if (next) setSnapshot(next);
  }, []);

  useEffect(() => {
    let active = true;
    const handleResult = (result: UpdaterApplyResult) => {
      const toast = buildUpdateResultToast(result, {
        onOpenWhatsNew: optionsRef.current.onOpenWhatsNew,
        onRetry: () => void downloadUpdate(),
      });
      optionsRef.current.onResultToast?.(toast, result);
    };

    void getUpdaterState().then((initial) => {
      if (!active || !initial) return;
      setSnapshot(initial);
      if (initial.lastResult) {
        void consumeUpdateResult().then((consumed) => {
          if (active && consumed) handleResult(consumed);
        });
      }
    });

    const stopState = watchUpdaterState((next) => {
      if (active) setSnapshot(next);
    });
    const stopReady = watchUpdateReady((readySnap) => {
      if (!active) return;
      const toast = buildUpdateReadyToast(readySnap, {
        onRestartNow: () => void applyUpdate(),
      });
      if (toast) optionsRef.current.onReadyToast?.(toast, readySnap);
    });
    const stopResult = watchUpdateResult((result) => {
      if (!active) return;
      void consumeUpdateResult();
      handleResult(result);
    });

    return () => {
      active = false;
      stopState();
      stopReady();
      stopResult();
    };
  }, []);

  const offerState = useMemo(() => (snapshot ? toUpdateOfferState(snapshot) : null), [snapshot]);
  const offerReleases = useMemo(() => (snapshot ? parseOfferReleases(snapshot) : []), [snapshot]);

  const openOffer = useCallback(() => {
    if (snapshot?.targetVersion) setOfferOpen(true);
  }, [snapshot]);
  const closeOffer = useCallback(() => setOfferOpen(false), []);

  return {
    snapshot,
    offerOpen,
    offerState,
    offerReleases,
    shouldDeferWhatsNew: Boolean(snapshot?.shouldDeferWhatsNew),
    openOffer,
    closeOffer,
    setMode,
    checkNow,
    download,
    cancel,
    apply,
    switchToPortable,
    repairInstallation,
  };
}

export type { ReactNode };
