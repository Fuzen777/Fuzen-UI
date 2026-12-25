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
export type { ThemeButtonLabels, ThemeChoice, WindowControlLabels } from "../../core/titleBar.js";
