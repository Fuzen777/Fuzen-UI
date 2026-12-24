/** The theme picked in an app: Windows' own (`auto`), or one of the two. */
export type ThemeChoice = "auto" | "light" | "dark";

export interface WindowControlLabels {
  minimize: string;
  maximize: string;
  /** Maximize's label while the window is maximized. */
  restore: string;
  close: string;
}

export const DEFAULT_WINDOW_CONTROL_LABELS: WindowControlLabels = {
  minimize: "Minimize",
  maximize: "Maximize",
  restore: "Restore Down",
  close: "Close",
};

export interface ThemeButtonLabels {
  toLight: string;
  toDark: string;
  rightClickForAuto: string;
  followingWindows: string;
}

export const DEFAULT_THEME_BUTTON_LABELS: ThemeButtonLabels = {
  toLight: "Switch to Light Theme",
  toDark: "Switch to Dark Theme",
  rightClickForAuto: "Right-Click to Follow Windows",
  followingWindows: "Following Windows",
};

/** Windows' own glyphs for the window buttons, in its icon font (`--fui-font-caption`). */
export const CAPTION_GLYPHS = {
  minimize: "\uE921",
  maximize: "\uE922",
  restore: "\uE923",
  close: "\uE8BB",
} as const;

/** The key in `ICONS` of the icon each theme shows by default. */
export const THEME_ICON_NAMES = { auto: "sunMoon", light: "sun", dark: "moon" } as const;

/** The theme a click switches to: the other one of light and dark, from Windows' own (`windowsDark`) under Auto. */
export function nextTheme(theme: ThemeChoice, windowsDark: boolean): "light" | "dark" {
  const dark = theme === "auto" ? windowsDark : theme === "dark";
  return dark ? "light" : "dark";
}

/** What the theme button says, as its tooltip and its accessible name: what a click does, then how Auto works. */
export function themeButtonLabel(
  theme: ThemeChoice,
  windowsDark: boolean,
  labels: ThemeButtonLabels = DEFAULT_THEME_BUTTON_LABELS,
): string {
  return [
    nextTheme(theme, windowsDark) === "light" ? labels.toLight : labels.toDark,
    theme === "auto" ? labels.followingWindows : labels.rightClickForAuto,
  ].join("\n");
}

const WINDOWS_DARK_QUERY = "(prefers-color-scheme: dark)";

/** Whether Windows is in dark mode. Only meaningful under Auto: a theme picked for the window changes it too. */
export function isWindowsDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(WINDOWS_DARK_QUERY).matches;
}

/** Calls `changed` whenever `isWindowsDark` changes. Returns what stops it. */
export function watchWindowsDark(changed: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(WINDOWS_DARK_QUERY);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}
