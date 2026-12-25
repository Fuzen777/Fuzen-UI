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

export interface ParsedCssColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function parseAlpha(raw: string | undefined): number {
  if (!raw) return 1;
  const trimmed = raw.trim();
  if (trimmed.endsWith("%")) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? Math.max(0, Math.min(1, pct / 100)) : 1;
  }
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? Math.max(0, Math.min(1, num)) : 1;
}

/**
 * Parses computed CSS `rgb(...)`, `rgba(...)`, space-separated CSS4 `rgb(r g b / a)`,
 * and `color(srgb r g b / a)` values into 0–255 RGB + 0–1 alpha.
 */
export function parseCssColor(raw: string): ParsedCssColor | null {
  const input = raw.trim().toLowerCase();
  if (!input || input === "transparent") return { r: 0, g: 0, b: 0, a: 0 };

  const rgbMatch = input.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch) {
    const inner = rgbMatch[1].trim();
    const [channelsPart, alphaPart] = inner.split("/").map((s) => s.trim());
    const channels = channelsPart.split(/[\s,]+/).filter(Boolean);
    if (channels.length < 3) return null;
    const nums = channels.slice(0, 3).map((token) => Number.parseFloat(token));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    const alphaRaw = alphaPart ?? (channels.length >= 4 ? channels[3] : undefined);
    return { r: clampByte(nums[0]), g: clampByte(nums[1]), b: clampByte(nums[2]), a: parseAlpha(alphaRaw) };
  }

  const srgbMatch = input.match(/^color\(srgb\s+([^)]+)\)$/);
  if (srgbMatch) {
    const inner = srgbMatch[1].trim();
    const [channelsPart, alphaPart] = inner.split("/").map((s) => s.trim());
    const channels = channelsPart.split(/\s+/).filter(Boolean);
    if (channels.length < 3) return null;
    const nums = channels.slice(0, 3).map((token) => Number.parseFloat(token));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    return {
      r: clampByte(nums[0] * 255),
      g: clampByte(nums[1] * 255),
      b: clampByte(nums[2] * 255),
      a: parseAlpha(alphaPart),
    };
  }

  return null;
}

/** Whether an RGB color reads as dark using ITU-R BT.709 relative luminance weights. */
export function isDarkRgb(r: number, g: number, b: number): boolean {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}
