export {
  mountThemeButton,
  mountTitleBar,
  mountWindowControls,
  type MountedElement,
  type MountedThemeButton,
  type MountedTitleBar,
  type VanillaThemeButtonOptions,
  type VanillaTitleBarOptions,
} from "./titleBar.js";
export {
  mountToastOverlay,
  type MountedToastOverlay,
  type VanillaToastOverlayOptions,
} from "./toastOverlay.js";
export {
  dismissOverlayNotification,
  getOverlayConfig,
  getOverlayNotifications,
  hideOverlayWindow,
  openOverlayNotification,
  pushDesktopNotification,
  resizeOverlayWindow,
  setOverlayConfig,
  watchMissedNotifications,
  watchOpenedNotifications,
  watchOverlayConfig,
  watchOverlayNotifications,
  type OverlayConfig,
  type OverlayNotification,
  type OverlayNotificationInput,
} from "../notificationsHost.js";
export {
  createUpdaterController,
  type UpdaterControllerHandle,
  type UpdaterControllerOptions,
} from "./updater.js";
export {
  applyUpdate,
  cancelUpdateDownload,
  checkForUpdates,
  consumeUpdateResult,
  downloadUpdate,
  getUpdaterState,
  repairInstallation,
  setUpdateMode,
  switchToPortable,
  watchUpdateReady,
  watchUpdateResult,
  watchUpdaterState,
} from "../updaterHost.js";
export type { ThemeButtonLabels, ThemeChoice, WindowControlLabels } from "../../core/titleBar.js";
