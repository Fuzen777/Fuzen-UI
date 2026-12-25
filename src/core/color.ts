/** An HSV color: hue in [0, 360], saturation and value in [0, 1]. */
export interface HsvColor {
  h: number;
  s: number;
  v: number;
}

/** An RGB color with integer channels in [0, 255]. */
export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/** An HSL color: hue in [0, 360], saturation and lightness in [0, 100]. */
export interface HslColor {
  h: number;
  s: number;
  l: number;
}

export type ColorFormat = "hex" | "rgb" | "hsl";
export type ParsedColorFormat = "hex" | "rgb" | "hsl" | "hsv";

export interface ParsedColorResult {
  hex: string;
  format: ParsedColorFormat;
}

export interface ColorPreset {
  hex: string;
  label: string;
}

export interface ColorPickerLabels {
  dialog: string;
  saturationBrightness: string;
  hue: string;
  formatGroup: string;
  hex: string;
  red: string;
  green: string;
  blue: string;
  hslHue: string;
  hslSaturation: string;
  hslLightness: string;
  copyHex: string;
  copyRgb: string;
  copyHsl: string;
  copied: string;
  paste: string;
  pasted: (hex: string) => string;
  pasteInvalid: string;
  pasteUnavailable: string;
  swatchPicked: (hex: string) => string;
  swatchCurrent: (hex: string) => string;
  swatchNormalized: string;
  presetsGroup: string;
  noColor: string;
  resetPrefix: string;
  reset: string;
}

export const DEFAULT_COLOR_PICKER_LABELS: ColorPickerLabels = {
  dialog: "Custom Color",
  saturationBrightness: "Saturation and Brightness",
  hue: "Hue",
  formatGroup: "Color Format",
  hex: "Hex Color",
  red: "Red",
  green: "Green",
  blue: "Blue",
  hslHue: "Hue",
  hslSaturation: "Saturation",
  hslLightness: "Lightness",
  copyHex: "Copy Hex",
  copyRgb: "Copy RGB",
  copyHsl: "Copy HSL",
  copied: "Copied",
  paste: "Paste Color",
  pasted: (hex) => `Pasted ${hex.toUpperCase()}`,
  pasteInvalid: "No Color in Clipboard",
  pasteUnavailable: "Clipboard Unavailable — Use Ctrl+V",
  swatchPicked: (hex) => `Picked · ${hex.toUpperCase()}`,
  swatchCurrent: (hex) => `Current · ${hex.toUpperCase()}`,
  swatchNormalized: "Normalized for Text Contrast",
  presetsGroup: "Preset Colors",
  noColor: "No Color",
  resetPrefix: "Initial",
  reset: "Reset",
};

export interface PopoverRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PopoverPlacement {
  left: number;
  top: number;
  side: "below" | "above";
}

export const DEFAULT_COLOR_HEX = "#155dfc";

const DEFAULT_EDGE_PX = 8;
const DEFAULT_GAP_PX = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Accepts optional leading `#` followed by 6 hex digits; returns lowercase `#rrggbb` or `null`.
 */
export function parseHexColor(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  if (!/^[0-9a-fA-F]{6}$/.test(digits)) return null;
  return `#${digits.toLowerCase()}`;
}

/**
 * Smart color input parser supporting `#rrggbb`, `rrggbb`, `#rgb` / 3-digit hex,
 * `rgb()` / `rgba()`, `hsl()` / `hsla()`, and `hsv()` / `hsva()`.
 */
export function parseColorInput(input: string): ParsedColorResult | null {
  const text = input.trim();
  if (!text) return null;

  const fullHex = parseHexColor(text);
  if (fullHex) return { hex: fullHex, format: "hex" };

  const shortDigits = text.startsWith("#") ? text.slice(1) : text;
  if (/^[0-9a-fA-F]{3}$/.test(shortDigits)) {
    const expanded = shortDigits
      .split("")
      .map((digit) => `${digit}${digit}`)
      .join("")
      .toLowerCase();
    return { hex: `#${expanded}`, format: "hex" };
  }

  const rgbMatch = text.match(
    /^rgba?\(\s*([+-]?\d+(?:\.\d+)?)\s*(?:,|\s)\s*([+-]?\d+(?:\.\d+)?)\s*(?:,|\s)\s*([+-]?\d+(?:\.\d+)?)(?:\s*(?:,|\/)\s*[+-]?\d*\.?\d+%?)?\s*\)$/i,
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (
      [r, g, b].every((channel) => Number.isFinite(channel) && channel >= 0 && channel <= 255)
    ) {
      return { hex: rgbToHex({ r, g, b }), format: "rgb" };
    }
    return null;
  }

  const hslMatch = text.match(
    /^hsla?\(\s*([+-]?\d+(?:\.\d+)?)(?:deg)?\s*(?:,|\s)\s*([+-]?\d+(?:\.\d+)?)%?\s*(?:,|\s)\s*([+-]?\d+(?:\.\d+)?)%?(?:\s*(?:,|\/)\s*[+-]?\d*\.?\d+%?)?\s*\)$/i,
  );
  if (hslMatch) {
    const h = Number(hslMatch[1]);
    const s = Number(hslMatch[2]);
    const l = Number(hslMatch[3]);
    if (
      Number.isFinite(h) &&
      Number.isFinite(s) &&
      Number.isFinite(l) &&
      s >= 0 &&
      s <= 100 &&
      l >= 0 &&
      l <= 100
    ) {
      return { hex: hslToHex({ h, s, l }), format: "hsl" };
    }
    return null;
  }

  const hsvMatch = text.match(
    /^hsva?\(\s*([+-]?\d+(?:\.\d+)?)(?:deg)?\s*(?:,|\s)\s*([+-]?\d+(?:\.\d+)?)%?\s*(?:,|\s)\s*([+-]?\d+(?:\.\d+)?)%?(?:\s*(?:,|\/)\s*[+-]?\d*\.?\d+%?)?\s*\)$/i,
  );
  if (hsvMatch) {
    const h = Number(hsvMatch[1]);
    const s = Number(hsvMatch[2]);
    const v = Number(hsvMatch[3]);
    if (
      Number.isFinite(h) &&
      Number.isFinite(s) &&
      Number.isFinite(v) &&
      s >= 0 &&
      s <= 100 &&
      v >= 0 &&
      v <= 100
    ) {
      return { hex: hsvToHex({ h, s: s / 100, v: v / 100 }), format: "hsv" };
    }
    return null;
  }

  return null;
}

/** Converts `#rrggbb` (falling back to `DEFAULT_COLOR_HEX`) into integer RGB channels. */
export function hexToRgb(hex: string, fallback: string = DEFAULT_COLOR_HEX): RgbColor {
  const normalized = parseHexColor(hex) ?? parseHexColor(fallback) ?? DEFAULT_COLOR_HEX;
  return {
    r: parseInt(normalized.slice(1, 3), 16),
    g: parseInt(normalized.slice(3, 5), 16),
    b: parseInt(normalized.slice(5, 7), 16),
  };
}

/** Converts clamped RGB channels to lowercase `#rrggbb`. */
export function rgbToHex({ r, g, b }: RgbColor): string {
  const toHex = (channel: number) =>
    Math.round(clamp(channel, 0, 255))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Converts `#rrggbb` (falling back to `DEFAULT_COLOR_HEX`) into HSV. */
export function hexToHsv(hex: string, fallback: string = DEFAULT_COLOR_HEX): HsvColor {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex, fallback);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : delta / max;
  return { h, s, v: max };
}

/** Converts clamped HSV back to lowercase `#rrggbb`. */
export function hsvToHex({ h, s, v }: HsvColor): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const val = clamp(v, 0, 1);
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return rgbToHex({
    r: (r1 + m) * 255,
    g: (g1 + m) * 255,
    b: (b1 + m) * 255,
  });
}

/** Converts `#rrggbb` (falling back to `DEFAULT_COLOR_HEX`) into rounded HSL. */
export function hexToHsl(hex: string, fallback: string = DEFAULT_COLOR_HEX): HslColor {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex, fallback);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (max !== min) {
    const delta = max - min;
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    if (max === r) h = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / delta + 2) * 60;
    else h = ((r - g) / delta + 4) * 60;
  }
  return {
    h: Math.round(h) % 360,
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

/** Converts wrapped/clamped HSL back to lowercase `#rrggbb`. */
export function hslToHex({ h, s, l }: HslColor): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return rgbToHex({
    r: (r1 + m) * 255,
    g: (g1 + m) * 255,
    b: (b1 + m) * 255,
  });
}

/** Formats `#rrggbb` for clipboard copy in the selected color format. */
export function formatColorValue(hex: string, format: ColorFormat): string {
  const normalized = parseHexColor(hex) ?? DEFAULT_COLOR_HEX;
  if (format === "rgb") {
    const { r, g, b } = hexToRgb(normalized);
    return `rgb(${r}, ${g}, ${b})`;
  }
  if (format === "hsl") {
    const { h, s, l } = hexToHsl(normalized);
    return `hsl(${h} ${s}% ${l}%)`;
  }
  return normalized;
}

/** Computes viewport-clamped anchor positioning, flipping above when there is not enough room below. */
export function computePopoverPosition(
  anchorRect: PopoverRect,
  panelSize: { width: number; height: number },
  viewport: { width: number; height: number },
  options?: { gap?: number; edge?: number },
): PopoverPlacement {
  const gap = options?.gap ?? DEFAULT_GAP_PX;
  const edge = options?.edge ?? DEFAULT_EDGE_PX;

  const fitsBelow = anchorRect.bottom + gap + panelSize.height + edge <= viewport.height;
  const roomAbove = anchorRect.top - gap - edge;
  const roomBelow = viewport.height - anchorRect.bottom - gap - edge;
  const side: "below" | "above" = fitsBelow || roomBelow >= roomAbove ? "below" : "above";

  const wantedTop =
    side === "below" ? anchorRect.bottom + gap : anchorRect.top - gap - panelSize.height;
  const wantedLeft = anchorRect.left;

  const maxLeft = Math.max(edge, viewport.width - panelSize.width - edge);
  const maxTop = Math.max(edge, viewport.height - panelSize.height - edge);

  return {
    left: clamp(wantedLeft, edge, maxLeft),
    top: clamp(wantedTop, edge, maxTop),
    side,
  };
}
