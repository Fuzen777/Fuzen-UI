export { TitleBar, type TitleBarProps } from "./TitleBar.js";
export { WindowControls, type WindowControlsProps } from "./WindowControls.js";
export { ThemeButton, type ThemeButtonProps } from "./ThemeButton.js";
export { ToastOverlay, type ToastOverlayProps } from "./ToastOverlay.js";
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
  useFuzenUpdater,
  type FuzenUpdaterController,
  type UseFuzenUpdaterOptions,
} from "./useFuzenUpdater.js";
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
