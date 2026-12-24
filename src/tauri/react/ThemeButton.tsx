import { useSyncExternalStore, type ReactNode } from "react";
import { ICONS } from "../../core/icons.js";
import {
  DEFAULT_THEME_BUTTON_LABELS,
  THEME_ICON_NAMES,
  isWindowsDark,
  nextTheme,
  themeButtonLabel,
  watchWindowsDark,
  type ThemeButtonLabels,
  type ThemeChoice,
} from "../../core/titleBar.js";
import { SvgIcon } from "../../react/ReleaseBody.js";

export interface ThemeButtonProps {
  /** The theme picked, as the app saved it. */
  theme: ThemeChoice;
  /** Saves and applies the theme just picked. */
  onChange: (theme: ThemeChoice) => void;
  /** Icons in place of Lucide's Sun, Moon and Sun-Moon. */
  icons?: Partial<Record<ThemeChoice, ReactNode>>;
  labels?: Partial<ThemeButtonLabels>;
}

/** A click switches between light and dark; a right-click, or the keyboard's menu key, goes back to Auto. */
export function ThemeButton({ theme, onChange, icons, labels }: ThemeButtonProps) {
  const windowsDark = useSyncExternalStore(watchWindowsDark, isWindowsDark, () => false);
  const label = themeButtonLabel(theme, windowsDark, { ...DEFAULT_THEME_BUTTON_LABELS, ...labels });
  return (
    <button
      type="button"
      className="fui-theme-button"
      aria-label={label}
      data-tooltip={label}
      data-theme-choice={theme}
      onClick={() => onChange(nextTheme(theme, windowsDark))}
      onContextMenu={(event) => {
        event.preventDefault();
        if (theme !== "auto") onChange("auto");
      }}
    >
      {icons?.[theme] ?? <SvgIcon svg={ICONS[THEME_ICON_NAMES[theme]]} />}
    </button>
  );
}
