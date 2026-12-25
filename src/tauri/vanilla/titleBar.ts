import { ICONS } from "../../core/icons.js";
import {
  CAPTION_GLYPHS,
  DEFAULT_THEME_BUTTON_LABELS,
  DEFAULT_WINDOW_CONTROL_LABELS,
  THEME_ICON_NAMES,
  isWindowsDark,
  nextTheme,
  themeButtonLabel,
  watchWindowsDark,
  type ThemeButtonLabels,
  type ThemeChoice,
  type WindowControlLabels,
} from "../../core/titleBar.js";
import { syncCaptionColor, trackMaximizeButton, watchWindow, windowActions } from "../windowHost.js";

export interface MountedElement {
  element: HTMLElement;
  /** Takes the element away and stops following the window. */
  destroy: () => void;
}

export interface MountedThemeButton extends MountedElement {
  /** Shows the theme picked elsewhere, such as in Settings. */
  setTheme: (theme: ThemeChoice) => void;
}

export interface VanillaThemeButtonOptions {
  theme: ThemeChoice;
  /** Saves and applies the theme just picked. The button shows it at once. */
  onChange: (theme: ThemeChoice) => void;
  /** SVG markup in place of Lucide's Sun, Moon and Sun-Moon. */
  icons?: Partial<Record<ThemeChoice, string>>;
  labels?: Partial<ThemeButtonLabels>;
}

export interface VanillaTitleBarOptions {
  /** Content for the bar's slots. Without any, what the bar already holds stays as it is. */
  left?: Node;
  center?: Node;
  right?: Node;
  /** 44 px by default. A number is in pixels; `auto` fits the content. */
  height?: number | string;
  /** Off for the piece of a title bar that isn't at the window's right, such as the one above a sidebar. */
  windowControls?: boolean;
  controlLabels?: Partial<WindowControlLabels>;
  /** The theme button, just before the window buttons. */
  themeButton?: VanillaThemeButtonOptions;
}

export interface MountedTitleBar {
  /** Shows the theme picked elsewhere, such as in Settings. */
  setTheme: (theme: ThemeChoice) => void;
  /** Takes away what was added to the bar and stops following the window. */
  destroy: () => void;
}

function setLabel(button: HTMLElement, label: string) {
  button.setAttribute("aria-label", label);
  button.dataset.tooltip = label;
}

/** Out of the Tab order, as Windows' own are: the window's menu (Alt+Space) holds the same actions. */
function captionButton(label: string, glyph: string, onClick: () => void, className = ""): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.tabIndex = -1;
  button.className = `fui-caption-button ${className}`.trim();
  setLabel(button, label);
  button.addEventListener("click", onClick);
  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = glyph;
  button.append(icon);
  return button;
}

/** Adds Minimize, Maximize (Restore Down while maximized) and Close at the end of `parent`. */
export function mountWindowControls(parent: HTMLElement, labels?: Partial<WindowControlLabels>): MountedElement {
  const text = { ...DEFAULT_WINDOW_CONTROL_LABELS, ...labels };
  const element = document.createElement("div");
  element.className = "fui-window-controls";
  element.dataset.inactive = "false";
  const maximize = captionButton(text.maximize, CAPTION_GLYPHS.maximize, windowActions.toggleMaximize);
  maximize.dataset.pointer = "rest";
  element.append(
    captionButton(text.minimize, CAPTION_GLYPHS.minimize, windowActions.minimize),
    maximize,
    captionButton(text.close, CAPTION_GLYPHS.close, windowActions.close, "fui-caption-close"),
  );
  parent.append(element);

  const stopWatching = watchWindow({
    onMaximized: (maximized) => {
      setLabel(maximize, maximized ? text.restore : text.maximize);
      maximize.firstElementChild!.textContent = maximized ? CAPTION_GLYPHS.restore : CAPTION_GLYPHS.maximize;
    },
    onFocused: (focused) => {
      element.dataset.inactive = String(!focused);
    },
    onMaximizeButton: (state) => {
      maximize.dataset.pointer = state;
    },
  });
  const stopTracking = trackMaximizeButton(maximize);
  return {
    element,
    destroy: () => {
      stopWatching();
      stopTracking();
      element.remove();
    },
  };
}

/** Adds the theme button at the end of `parent`: a click switches between light and dark, a right-click sets Auto. */
export function mountThemeButton(parent: HTMLElement, options: VanillaThemeButtonOptions): MountedThemeButton {
  const labels = { ...DEFAULT_THEME_BUTTON_LABELS, ...options.labels };
  let theme = options.theme;
  const element = document.createElement("button");
  element.type = "button";
  element.className = "fui-theme-button";

  const refreshLabel = () => setLabel(element, themeButtonLabel(theme, isWindowsDark(), labels));
  const setTheme = (next: ThemeChoice) => {
    theme = next;
    element.dataset.themeChoice = theme;
    element.innerHTML = options.icons?.[theme] ?? ICONS[THEME_ICON_NAMES[theme]];
    refreshLabel();
  };
  const pick = (next: ThemeChoice) => {
    setTheme(next);
    options.onChange(next);
  };
  element.addEventListener("click", () => pick(nextTheme(theme, isWindowsDark())));
  element.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    if (theme !== "auto") pick("auto");
  });
  setTheme(theme);
  parent.append(element);

  const stopWatching = watchWindowsDark(refreshLabel);
  return {
    element,
    setTheme,
    destroy: () => {
      stopWatching();
      element.remove();
    },
  };
}

/**
 * Makes `bar` the title bar of a window without a frame of its own (`decorations: false`). Its empty space moves the
 * window, and a double-click there maximizes or restores it: Tauri does both, from `data-tauri-drag-region`.
 */
export function mountTitleBar(bar: HTMLElement, options: VanillaTitleBarOptions = {}): MountedTitleBar {
  const { left, center, right, height, windowControls = true, controlLabels, themeButton } = options;
  const added: HTMLElement[] = [];
  const addSlot = (name: "left" | "center" | "right", content?: Node) => {
    const slot = document.createElement("div");
    slot.className = `fui-title-bar-${name}`;
    if (content) slot.append(content);
    bar.append(slot);
    added.push(slot);
    return slot;
  };

  bar.classList.add("fui-title-bar");
  bar.setAttribute("data-tauri-drag-region", "deep");
  if (height !== undefined) {
    bar.style.setProperty("--fui-title-bar-height", typeof height === "number" ? `${height}px` : height);
  }
  if (left || center || right) addSlot("left", left);
  if (center) addSlot("center", center);
  const end = addSlot("right", right);
  const theme = themeButton ? mountThemeButton(end, themeButton) : null;
  const controls = windowControls ? mountWindowControls(end, controlLabels) : null;
  const stopCaption = windowControls ? syncCaptionColor(bar) : null;

  return {
    setTheme: (next) => theme?.setTheme(next),
    destroy: () => {
      stopCaption?.();
      theme?.destroy();
      controls?.destroy();
      for (const slot of added) slot.remove();
      bar.classList.remove("fui-title-bar");
      bar.removeAttribute("data-tauri-drag-region");
      bar.style.removeProperty("--fui-title-bar-height");
    },
  };
}
