import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ClipboardEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_COLOR_PICKER_LABELS,
  computePopoverPosition,
  formatColorValue,
  hexToHsl,
  hexToHsv,
  hexToRgb,
  hslToHex,
  hsvToHex,
  parseColorInput,
  parseHexColor,
  rgbToHex,
  type ColorFormat,
  type ColorPickerLabels,
  type ColorPreset,
  type HslColor,
  type HsvColor,
  type RgbColor,
} from "../core/color.js";
import { ICONS } from "../core/icons.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { SvgIcon } from "./ReleaseBody.js";

const FORMATS: readonly ColorFormat[] = ["hex", "rgb", "hsl"];

export type PreviewSwatchProps = HTMLAttributes<HTMLSpanElement> & {
  [key: `data-${string}`]: string | undefined;
};

export interface ColorPickerPopoverProps {
  anchor: HTMLElement;
  value: string;
  onPreview: (hex: string) => void;
  onCommit: (hex: string) => void;
  onClose: () => void;
  /** Optional applied/normalized CSS color (e.g. OKLCH fill) — enables the 36 px split swatch. */
  previewColor?: string;
  /** Optional attributes for the normalized half of the split swatch (e.g. `{ "data-accent": "custom", className: "bg-accent-fill" }`). */
  previewSwatchProps?: PreviewSwatchProps;
  /** Optional preset swatches rendered in a 7-column footer grid. */
  presets?: readonly ColorPreset[];
  /** Renders a "No Color" reset dot at the start of the presets grid (or standalone footer). */
  allowClear?: boolean;
  /** Marks the "No Color" dot as currently active. */
  isCleared?: boolean;
  /** Called when the user selects "No Color". */
  onClear?: () => void;
  /** Optional initial/default hex shown with a Reset button in the footer. */
  resetValue?: string;
  /** Optional custom footer content rendered below a hairline divider. */
  footer?: ReactNode;
  defaultFormat?: ColorFormat;
  reducedMotion?: boolean;
  /** Attaches the built-in `DESIGN.md` tooltip host to the popover (default: `true`). */
  manageTooltips?: boolean;
  /** Optional clipboard reader override for Smart Paste (defaults to `navigator.clipboard.readText`). */
  onReadClipboard?: () => Promise<string | null> | string | null;
  labels?: Partial<ColorPickerLabels>;
  className?: string;
}

type ActionFeedback = { state: "success" | "error"; tooltip: string } | null;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rgbDraftsFromHex(hex: string): Record<keyof RgbColor, string> {
  const { r, g, b } = hexToRgb(hex);
  return { r: String(r), g: String(g), b: String(b) };
}

function hslDraftsFromHex(hex: string): Record<keyof HslColor, string> {
  const { h, s, l } = hexToHsl(hex);
  return { h: String(h), s: String(s), l: String(l) };
}

function hexDraftFromHex(hex: string): string {
  return (parseHexColor(hex) ?? hex).replace(/^#/, "").toUpperCase();
}

function formatCopyTooltip(format: ColorFormat, text: ColorPickerLabels): string {
  if (format === "rgb") return text.copyRgb;
  if (format === "hsl") return text.copyHsl;
  return text.copyHex;
}

/**
 * Shared `@fuzen/ui` color picker popover: full-bleed SV canvas, stacked hue slider with
 * enlarged hit target, segmented `HEX | RGB | HSL` switcher with Copy & Smart Paste,
 * adaptive single/split swatch, inline-prefix channel inputs, and optional presets/reset footer.
 */
export function ColorPickerPopover({
  anchor,
  value,
  onPreview,
  onCommit,
  onClose,
  previewColor,
  previewSwatchProps,
  presets,
  allowClear = false,
  isCleared = false,
  onClear,
  resetValue,
  footer,
  defaultFormat = "hex",
  reducedMotion = false,
  manageTooltips = true,
  onReadClipboard,
  labels,
  className,
}: ColorPickerPopoverProps) {
  const text: ColorPickerLabels = useMemo(
    () => ({ ...DEFAULT_COLOR_PICKER_LABELS, ...labels }),
    [labels],
  );

  const panelRef = useRef<HTMLDivElement>(null);
  const draggingSvRef = useRef(false);
  const draggingHueRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pasteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const initialHex = parseHexColor(value) ?? hsvToHex(hexToHsv(value));
  const [place, setPlace] = useState<{ left: number; top: number; side: "below" | "above" }>({
    left: 0,
    top: 0,
    side: "below",
  });
  const [placed, setPlaced] = useState(false);
  const [format, setFormat] = useState<ColorFormat>(defaultFormat);
  const [hsv, setHsv] = useState<HsvColor>(() => hexToHsv(initialHex));
  const [hexDraft, setHexDraft] = useState(() => hexDraftFromHex(initialHex));
  const [rgbDraft, setRgbDraft] = useState(() => rgbDraftsFromHex(initialHex));
  const [hslDraft, setHslDraft] = useState(() => hslDraftsFromHex(initialHex));
  const [hexInvalid, setHexInvalid] = useState(false);
  const [invalidChannels, setInvalidChannels] = useState<Record<string, boolean>>({});
  const [draggingSv, setDraggingSv] = useState(false);
  const [draggingHue, setDraggingHue] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<ActionFeedback>(null);
  const [pasteFeedback, setPasteFeedback] = useState<ActionFeedback>(null);

  // Sync local state when `value` changes externally (e.g. failed save revert) without resetting hue on drags.
  const [syncedValue, setSyncedValue] = useState(value);
  if (syncedValue !== value) {
    setSyncedValue(value);
    const normalized = parseHexColor(value);
    if (normalized && normalized !== hsvToHex(hsv)) {
      setHsv(hexToHsv(normalized));
      setHexDraft(hexDraftFromHex(normalized));
      setRgbDraft(rgbDraftsFromHex(normalized));
      setHslDraft(hslDraftsFromHex(normalized));
      setHexInvalid(false);
      setInvalidChannels({});
    }
  }

  const currentHex = hsvToHex(hsv);
  const normalizedReset = resetValue ? parseHexColor(resetValue) : null;
  const hasSplitSwatch = Boolean(previewColor || previewSwatchProps);
  const hasFooter = Boolean(
    (presets && presets.length > 0) || allowClear || normalizedReset || footer,
  );

  useLayoutEffect(() => {
    const position = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const next = computePopoverPosition(
        anchor.getBoundingClientRect(),
        { width: panel.offsetWidth || 264, height: panel.offsetHeight || 280 },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setPlace(next);
      setPlaced(true);
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [anchor, hasFooter, presets?.length, allowClear, normalizedReset, footer]);

  useEffect(() => {
    if (!manageTooltips) return;
    const panel = panelRef.current;
    if (!panel) return;
    return attachTooltipHost(panel);
  }, [manageTooltips]);

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [anchor, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      if (pasteTimerRef.current !== null) clearTimeout(pasteTimerRef.current);
      if (document.body.dataset.fuiDragging === "true") {
        delete document.body.dataset.fuiDragging;
      }
    };
  }, []);

  const syncDraftsFromHex = (hex: string) => {
    setHexDraft(hexDraftFromHex(hex));
    setRgbDraft(rgbDraftsFromHex(hex));
    setHslDraft(hslDraftsFromHex(hex));
    setHexInvalid(false);
    setInvalidChannels({});
  };

  const applyHsv = (next: HsvColor, commit: boolean) => {
    const hex = hsvToHex(next);
    setHsv(next);
    syncDraftsFromHex(hex);
    onPreview(hex);
    if (commit) onCommit(hex);
  };

  const applyHex = (hex: string, commit: boolean) => {
    setHsv(hexToHsv(hex));
    syncDraftsFromHex(hex);
    onPreview(hex);
    if (commit) onCommit(hex);
  };

  const svFromPointer = (element: HTMLDivElement, clientX: number, clientY: number): HsvColor => {
    const rect = element.getBoundingClientRect();
    const s = rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) : hsv.s;
    const v = rect.height > 0 ? clamp(1 - (clientY - rect.top) / rect.height, 0, 1) : hsv.v;
    return { ...hsv, s, v };
  };

  const hueFromPointer = (element: HTMLDivElement, clientX: number): HsvColor => {
    const rect = element.getBoundingClientRect();
    const h = rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) * 360 : hsv.h;
    return { ...hsv, h };
  };

  const onSvPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    draggingSvRef.current = true;
    setDraggingSv(true);
    document.body.dataset.fuiDragging = "true";
    event.currentTarget.setPointerCapture?.(event.pointerId);
    applyHsv(svFromPointer(event.currentTarget, event.clientX, event.clientY), false);
  };

  const onSvPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingSvRef.current) return;
    applyHsv(svFromPointer(event.currentTarget, event.clientX, event.clientY), false);
  };

  const onSvPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingSvRef.current) return;
    draggingSvRef.current = false;
    setDraggingSv(false);
    if (!draggingHueRef.current) delete document.body.dataset.fuiDragging;
    applyHsv(svFromPointer(event.currentTarget, event.clientX, event.clientY), true);
  };

  const onHuePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    draggingHueRef.current = true;
    setDraggingHue(true);
    document.body.dataset.fuiDragging = "true";
    event.currentTarget.setPointerCapture?.(event.pointerId);
    applyHsv(hueFromPointer(event.currentTarget, event.clientX), false);
  };

  const onHuePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingHueRef.current) return;
    applyHsv(hueFromPointer(event.currentTarget, event.clientX), false);
  };

  const onHuePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingHueRef.current) return;
    draggingHueRef.current = false;
    setDraggingHue(false);
    if (!draggingSvRef.current) delete document.body.dataset.fuiDragging;
    applyHsv(hueFromPointer(event.currentTarget, event.clientX), true);
  };

  const onSvKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.02;
    let next: HsvColor | null = null;
    if (event.key === "ArrowLeft") next = { ...hsv, s: clamp(hsv.s - step, 0, 1) };
    else if (event.key === "ArrowRight") next = { ...hsv, s: clamp(hsv.s + step, 0, 1) };
    else if (event.key === "ArrowDown") next = { ...hsv, v: clamp(hsv.v - step, 0, 1) };
    else if (event.key === "ArrowUp") next = { ...hsv, v: clamp(hsv.v + step, 0, 1) };
    else if (event.key === "Home") next = { ...hsv, s: 0, v: 1 };
    else if (event.key === "End") next = { ...hsv, s: 1, v: 1 };
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    applyHsv(next, true);
  };

  const onHueKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 2;
    let next: HsvColor | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = { ...hsv, h: clamp(hsv.h - step, 0, 360) };
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = { ...hsv, h: clamp(hsv.h + step, 0, 360) };
    } else if (event.key === "Home") {
      next = { ...hsv, h: 0 };
    } else if (event.key === "End") {
      next = { ...hsv, h: 360 };
    }
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    applyHsv(next, true);
  };

  const setTemporaryPasteFeedback = (next: NonNullable<ActionFeedback>, durationMs: number) => {
    if (pasteTimerRef.current !== null) clearTimeout(pasteTimerRef.current);
    setPasteFeedback(next);
    pasteTimerRef.current = setTimeout(() => {
      pasteTimerRef.current = null;
      setPasteFeedback(null);
    }, durationMs);
  };

  const handleCopy = () => {
    const formatted = formatColorValue(currentHex, format);
    try {
      void navigator.clipboard?.writeText(formatted)?.catch?.(() => {});
    } catch {
      // Ignore clipboard write rejections in restricted environments.
    }
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    setCopyFeedback({ state: "success", tooltip: text.copied });
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopyFeedback(null);
    }, 900);
  };

  const handlePasteClick = async () => {
    let raw: string | null = null;
    try {
      if (onReadClipboard) {
        raw = await onReadClipboard();
      } else if (navigator.clipboard?.readText) {
        raw = await navigator.clipboard.readText();
      } else {
        setTemporaryPasteFeedback({ state: "error", tooltip: text.pasteUnavailable }, 1300);
        return;
      }
    } catch {
      setTemporaryPasteFeedback({ state: "error", tooltip: text.pasteUnavailable }, 1300);
      return;
    }

    const parsed = raw ? parseColorInput(raw) : null;
    if (!parsed) {
      setTemporaryPasteFeedback({ state: "error", tooltip: text.pasteInvalid }, 1100);
      return;
    }

    applyHex(parsed.hex, true);
    setTemporaryPasteFeedback({ state: "success", tooltip: text.pasted(parsed.hex) }, 900);
  };

  const handleHexChange = (nextRaw: string) => {
    setHexDraft(nextRaw);
    const stripped = nextRaw.trim().replace(/^#/, "");
    const hasBadChar = /[^0-9a-fA-F]/.test(stripped);
    const parsed = /^[0-9a-fA-F]{6}$/.test(stripped) ? `#${stripped.toLowerCase()}` : null;
    if (parsed) {
      setHexInvalid(false);
      setInvalidChannels({});
      setHsv(hexToHsv(parsed));
      setRgbDraft(rgbDraftsFromHex(parsed));
      setHslDraft(hslDraftsFromHex(parsed));
      onPreview(parsed);
    } else if (hasBadChar || stripped.length >= 6) {
      setHexInvalid(true);
    } else {
      setHexInvalid(false);
    }
  };

  const commitHex = (allowSmartParse: boolean) => {
    const parsed = allowSmartParse
      ? (parseColorInput(hexDraft)?.hex ?? null)
      : parseHexColor(hexDraft);
    if (!parsed) {
      setHexDraft(hexDraftFromHex(currentHex));
      setHexInvalid(false);
      return;
    }
    setHsv(hexToHsv(parsed));
    syncDraftsFromHex(parsed);
    onPreview(parsed);
    if (parsed !== parseHexColor(value)) onCommit(parsed);
  };

  const handleHexPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData?.getData("text") ?? "";
    const parsed = parseColorInput(pasted);
    if (!parsed) return;
    event.preventDefault();
    applyHex(parsed.hex, true);
  };

  const updateChannelDraft = (
    mode: "rgb" | "hsl",
    key: string,
    rawValue: string,
    commit: boolean,
  ) => {
    const nextDraft =
      mode === "rgb"
        ? { ...rgbDraft, [key]: rawValue }
        : { ...hslDraft, [key]: rawValue };

    if (mode === "rgb") setRgbDraft(nextDraft as Record<keyof RgbColor, string>);
    else setHslDraft(nextDraft as Record<keyof HslColor, string>);

    const specs =
      mode === "rgb"
        ? ([
            ["r", 0, 255],
            ["g", 0, 255],
            ["b", 0, 255],
          ] as const)
        : ([
            ["h", 0, 360],
            ["s", 0, 100],
            ["l", 0, 100],
          ] as const);

    const parsedValues: Record<string, number> = {};
    const nextInvalid: Record<string, boolean> = {};
    let allValid = true;

    for (const [chKey, min, max] of specs) {
      const raw = (nextDraft as Record<string, string>)[chKey].trim();
      const num = raw === "" || !/^-?\d+$/.test(raw) ? NaN : Number(raw);
      if (!Number.isFinite(num) || num < min || num > max) {
        nextInvalid[`${mode}-${chKey}`] = true;
        allValid = false;
      } else {
        parsedValues[chKey] = num;
      }
    }

    setInvalidChannels(nextInvalid);
    if (!allValid) return;

    const nextHex =
      mode === "rgb"
        ? rgbToHex(parsedValues as unknown as RgbColor)
        : hslToHex(parsedValues as unknown as HslColor);

    setHsv(hexToHsv(nextHex));
    setHexDraft(hexDraftFromHex(nextHex));
    setHexInvalid(false);
    if (mode === "rgb") setHslDraft(hslDraftsFromHex(nextHex));
    else setRgbDraft(rgbDraftsFromHex(nextHex));
    onPreview(nextHex);
    if (commit) onCommit(nextHex);
  };

  const commitChannelGroup = (mode: "rgb" | "hsl") => {
    const specs =
      mode === "rgb"
        ? ([
            ["r", 0, 255],
            ["g", 0, 255],
            ["b", 0, 255],
          ] as const)
        : ([
            ["h", 0, 360],
            ["s", 0, 100],
            ["l", 0, 100],
          ] as const);
    const source = (mode === "rgb" ? rgbDraft : hslDraft) as Record<string, string>;
    const parsedValues: Record<string, number> = {};

    for (const [chKey, min, max] of specs) {
      const raw = source[chKey].trim();
      const num = raw === "" || !/^-?\d+$/.test(raw) ? NaN : Number(raw);
      if (!Number.isFinite(num) || num < min || num > max) {
        syncDraftsFromHex(currentHex);
        return;
      }
      parsedValues[chKey] = num;
    }

    const nextHex =
      mode === "rgb"
        ? rgbToHex(parsedValues as unknown as RgbColor)
        : hslToHex(parsedValues as unknown as HslColor);
    syncDraftsFromHex(nextHex);
    onPreview(nextHex);
    if (nextHex !== parseHexColor(value)) onCommit(nextHex);
  };

  const handleChannelKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    mode: "rgb" | "hsl",
    key: string,
    min: number,
    max: number,
  ) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const source = (mode === "rgb" ? rgbDraft : hslDraft) as Record<string, string>;
      const parsedCurrent = Number(source[key]);
      const current = Number.isFinite(parsedCurrent) ? parsedCurrent : min;
      const delta = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
      updateChannelDraft(mode, key, String(clamp(current + delta, min, max)), true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      commitChannelGroup(mode);
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  const handleChannelPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData?.getData("text") ?? "";
    const trimmed = pasted.trim();
    if (!trimmed) return;
    if (!trimmed.includes("#") && !/rgb|hsl|hsv/i.test(trimmed) && /^\d+$/.test(trimmed)) {
      return;
    }
    const parsed = parseColorInput(trimmed);
    if (!parsed) return;
    event.preventDefault();
    applyHex(parsed.hex, true);
  };

  const {
    className: swatchExtraClass,
    style: swatchExtraStyle,
    ...swatchRestProps
  } = previewSwatchProps ?? {};

  const panelClass = className ? `fui-color-picker ${className}` : "fui-color-picker";
  const appliedStyle: CSSProperties = previewColor
    ? { backgroundColor: previewColor, ...swatchExtraStyle }
    : (swatchExtraStyle ?? {});
  const appliedClass = swatchExtraClass
    ? `fui-cp-swatch-half fui-cp-swatch-half--applied ${swatchExtraClass}`
    : "fui-cp-swatch-half fui-cp-swatch-half--applied";

  const copyTooltip = copyFeedback?.tooltip ?? formatCopyTooltip(format, text);
  const copyIcon = copyFeedback?.state === "success" ? ICONS.check : ICONS.copy;
  const pasteTooltip = pasteFeedback?.tooltip ?? text.paste;
  const pasteIcon =
    pasteFeedback?.state === "success"
      ? ICONS.check
      : pasteFeedback?.state === "error"
        ? ICONS.xCircle
        : ICONS.paste;

  const rgbSpecs = [
    { key: "r" as const, prefix: "R", label: text.red, min: 0, max: 255 },
    { key: "g" as const, prefix: "G", label: text.green, min: 0, max: 255 },
    { key: "b" as const, prefix: "B", label: text.blue, min: 0, max: 255 },
  ];
  const hslSpecs = [
    { key: "h" as const, prefix: "H", label: text.hslHue, min: 0, max: 360 },
    { key: "s" as const, prefix: "S", label: text.hslSaturation, min: 0, max: 100 },
    { key: "l" as const, prefix: "L", label: text.hslLightness, min: 0, max: 100 },
  ];

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={text.dialog}
      data-side={place.side}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      data-fui-dragging={draggingSv || draggingHue ? "true" : undefined}
      style={{
        left: place.left,
        top: place.top,
        visibility: placed ? "visible" : "hidden",
      }}
      className={panelClass}
    >
      <div
        role="slider"
        tabIndex={0}
        aria-label={text.saturationBrightness}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%`}
        data-dragging={draggingSv ? "true" : undefined}
        style={{ "--fui-picker-hue": String(hsv.h) } as CSSProperties}
        onPointerDown={onSvPointerDown}
        onPointerMove={onSvPointerMove}
        onPointerUp={onSvPointerEnd}
        onPointerCancel={onSvPointerEnd}
        onKeyDown={onSvKeyDown}
        className="fui-cp-sv"
      >
        <div className="fui-cp-sv-bg" aria-hidden="true" />
        <div
          aria-hidden="true"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: currentHex,
          }}
          className={draggingSv ? "fui-cp-thumb fui-cp-thumb--dragging" : "fui-cp-thumb"}
        />
      </div>

      <div className="fui-cp-tray">
        <div
          role="slider"
          tabIndex={0}
          aria-label={text.hue}
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(hsv.h)}
          data-dragging={draggingHue ? "true" : undefined}
          onPointerDown={onHuePointerDown}
          onPointerMove={onHuePointerMove}
          onPointerUp={onHuePointerEnd}
          onPointerCancel={onHuePointerEnd}
          onKeyDown={onHueKeyDown}
          className="fui-cp-hue-hit"
        >
          <div className="fui-cp-hue-track" aria-hidden="true" />
          <div
            aria-hidden="true"
            style={{
              left: `${(hsv.h / 360) * 100}%`,
              backgroundColor: `hsl(${hsv.h} 100% 50%)`,
            }}
            className={draggingHue ? "fui-cp-thumb fui-cp-thumb--dragging" : "fui-cp-thumb"}
          />
        </div>

        <div className="fui-cp-bar">
          <div className="fui-cp-seg" role="group" aria-label={text.formatGroup}>
            {FORMATS.map((item) => (
              <button
                key={item}
                type="button"
                className="fui-cp-seg-btn"
                aria-pressed={format === item}
                onClick={() => setFormat(item)}
              >
                {item.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="fui-cp-actions">
            <button
              type="button"
              className="fui-cp-action-btn"
              data-state={copyFeedback?.state}
              data-tooltip={copyTooltip}
              aria-label={formatCopyTooltip(format, text)}
              onClick={handleCopy}
            >
              <SvgIcon svg={copyIcon} />
            </button>
            <button
              type="button"
              className="fui-cp-action-btn"
              data-state={pasteFeedback?.state}
              data-tooltip={pasteTooltip}
              aria-label={text.paste}
              onClick={() => void handlePasteClick()}
            >
              <SvgIcon svg={pasteIcon} />
            </button>
          </div>
        </div>

        <div className="fui-cp-input-row">
          {hasSplitSwatch ? (
            <div className="fui-cp-swatch-split" aria-hidden="true">
              <span
                className="fui-cp-swatch-half fui-cp-swatch-half--picked"
                style={{ backgroundColor: currentHex }}
                data-tooltip={text.swatchPicked(currentHex)}
              />
              <span
                {...swatchRestProps}
                className={appliedClass}
                style={appliedStyle}
                data-tooltip={text.swatchNormalized}
              />
            </div>
          ) : (
            <span
              className="fui-cp-swatch-single"
              aria-hidden="true"
              style={{ backgroundColor: currentHex }}
              data-tooltip={text.swatchCurrent(currentHex)}
            />
          )}

          <div
            className="fui-cp-field fui-cp-field--hex"
            hidden={format !== "hex"}
            data-invalid={hexInvalid ? "true" : undefined}
          >
            <span className="fui-cp-field-prefix" aria-hidden="true">
              #
            </span>
            <input
              type="text"
              className="fui-cp-input"
              aria-label={text.hex}
              maxLength={7}
              value={hexDraft}
              onChange={(event) => handleHexChange(event.target.value)}
              onPaste={handleHexPaste}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitHex(true);
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  onClose();
                }
              }}
              onBlur={() => commitHex(false)}
            />
          </div>

          <div className="fui-cp-channels" hidden={format !== "rgb"}>
            {rgbSpecs.map((spec) => (
              <div
                key={spec.key}
                className="fui-cp-field fui-cp-field--channel"
                data-invalid={invalidChannels[`rgb-${spec.key}`] ? "true" : undefined}
              >
                <span className="fui-cp-field-prefix" aria-hidden="true">
                  {spec.prefix}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="fui-cp-input"
                  aria-label={spec.label}
                  maxLength={4}
                  value={rgbDraft[spec.key]}
                  onChange={(event) => updateChannelDraft("rgb", spec.key, event.target.value, false)}
                  onPaste={handleChannelPaste}
                  onKeyDown={(event) =>
                    handleChannelKeyDown(event, "rgb", spec.key, spec.min, spec.max)
                  }
                  onBlur={() => commitChannelGroup("rgb")}
                />
              </div>
            ))}
          </div>

          <div className="fui-cp-channels" hidden={format !== "hsl"}>
            {hslSpecs.map((spec) => (
              <div
                key={spec.key}
                className="fui-cp-field fui-cp-field--channel"
                data-invalid={invalidChannels[`hsl-${spec.key}`] ? "true" : undefined}
              >
                <span className="fui-cp-field-prefix" aria-hidden="true">
                  {spec.prefix}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="fui-cp-input"
                  aria-label={spec.label}
                  maxLength={4}
                  value={hslDraft[spec.key]}
                  onChange={(event) => updateChannelDraft("hsl", spec.key, event.target.value, false)}
                  onPaste={handleChannelPaste}
                  onKeyDown={(event) =>
                    handleChannelKeyDown(event, "hsl", spec.key, spec.min, spec.max)
                  }
                  onBlur={() => commitChannelGroup("hsl")}
                />
              </div>
            ))}
          </div>
        </div>

        {hasFooter && (
          <div className="fui-cp-footer">
            {((presets && presets.length > 0) || allowClear) && (
              <div className="fui-cp-presets" role="radiogroup" aria-label={text.presetsGroup}>
                {allowClear && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isCleared}
                    aria-label={text.noColor}
                    data-tooltip={text.noColor}
                    className="fui-cp-preset fui-cp-preset--none"
                    onClick={() => onClear?.()}
                  />
                )}
                {presets?.map((preset) => {
                  const normalizedPreset = parseHexColor(preset.hex) ?? preset.hex.toLowerCase();
                  const checked = !isCleared && normalizedPreset === currentHex;
                  return (
                    <button
                      key={`${preset.label}-${normalizedPreset}`}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      aria-label={preset.label}
                      data-tooltip={preset.label}
                      className="fui-cp-preset"
                      style={{ backgroundColor: normalizedPreset }}
                      onClick={() => applyHex(normalizedPreset, true)}
                    >
                      {checked && <SvgIcon svg={ICONS.check} />}
                    </button>
                  );
                })}
              </div>
            )}
            {normalizedReset && (
              <div className="fui-cp-reset-row">
                <div className="fui-cp-reset-info">
                  <span
                    className="fui-cp-reset-dot"
                    style={{ backgroundColor: normalizedReset }}
                    aria-hidden="true"
                  />
                  <span className="fui-cp-reset-label">
                    {text.resetPrefix} · {normalizedReset.toUpperCase()}
                  </span>
                </div>
                <button
                  type="button"
                  className="fui-cp-reset-btn"
                  onClick={() => applyHex(normalizedReset, true)}
                >
                  {text.reset}
                </button>
              </div>
            )}
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export { type ColorPreset, type ColorFormat, type ColorPickerLabels, type HsvColor };
