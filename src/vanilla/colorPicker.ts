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

const FORMATS: readonly ColorFormat[] = ["hex", "rgb", "hsl"];

export interface VanillaColorPickerOptions {
  anchor: HTMLElement;
  value: string;
  onPreview: (hex: string) => void;
  onCommit: (hex: string) => void;
  onClose: () => void;
  container?: HTMLElement;
  previewColor?: string;
  previewSwatchAttributes?: Readonly<Record<string, string>>;
  presets?: readonly ColorPreset[];
  allowClear?: boolean;
  isCleared?: boolean;
  onClear?: () => void;
  resetValue?: string;
  footer?: HTMLElement;
  defaultFormat?: ColorFormat;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
  onReadClipboard?: () => Promise<string | null> | string | null;
  labels?: Partial<ColorPickerLabels>;
  className?: string;
}

export interface VanillaColorPickerHandle {
  element: HTMLDivElement;
  update: (partial: Partial<VanillaColorPickerOptions>) => void;
  destroy: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function copyTooltip(format: ColorFormat, text: ColorPickerLabels): string {
  if (format === "rgb") return text.copyRgb;
  if (format === "hsl") return text.copyHsl;
  return text.copyHex;
}

function setIcon(target: HTMLElement, svg: string) {
  target.innerHTML = svg;
}

/**
 * Creates and mounts a vanilla DOM `ColorPickerPopover` sharing the exact `@fuzen/ui/core`
 * math, CSS classes, keyboard handling, Smart Paste, and custom `data-tooltip` host.
 */
export function mountColorPickerPopover(
  initialOptions: VanillaColorPickerOptions,
): VanillaColorPickerHandle {
  let opts: VanillaColorPickerOptions = { ...initialOptions };
  const ownerDoc = opts.anchor.ownerDocument ?? document;
  const host = opts.container ?? ownerDoc.body;

  let format: ColorFormat = opts.defaultFormat ?? "hex";
  let hsv: HsvColor = hexToHsv(opts.value);
  let draggingSv = false;
  let draggingHue = false;
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let pasteTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  const text = (): ColorPickerLabels => ({ ...DEFAULT_COLOR_PICKER_LABELS, ...opts.labels });

  const panel = ownerDoc.createElement("div");
  panel.setAttribute("role", "dialog");
  panel.className = opts.className ? `fui-color-picker ${opts.className}` : "fui-color-picker";
  panel.style.visibility = "hidden";

  // Full-bleed SV canvas
  const svArea = ownerDoc.createElement("div");
  svArea.className = "fui-cp-sv";
  svArea.setAttribute("role", "slider");
  svArea.tabIndex = 0;
  svArea.setAttribute("aria-valuemin", "0");
  svArea.setAttribute("aria-valuemax", "100");
  const svBg = ownerDoc.createElement("div");
  svBg.className = "fui-cp-sv-bg";
  svBg.setAttribute("aria-hidden", "true");
  const svThumb = ownerDoc.createElement("div");
  svThumb.className = "fui-cp-thumb";
  svThumb.setAttribute("aria-hidden", "true");
  svArea.append(svBg, svThumb);

  // Lower tray
  const tray = ownerDoc.createElement("div");
  tray.className = "fui-cp-tray";

  // Hue rail inside 24px invisible hit area
  const hueHit = ownerDoc.createElement("div");
  hueHit.className = "fui-cp-hue-hit";
  hueHit.setAttribute("role", "slider");
  hueHit.tabIndex = 0;
  hueHit.setAttribute("aria-valuemin", "0");
  hueHit.setAttribute("aria-valuemax", "360");
  const hueTrack = ownerDoc.createElement("div");
  hueTrack.className = "fui-cp-hue-track";
  hueTrack.setAttribute("aria-hidden", "true");
  const hueThumb = ownerDoc.createElement("div");
  hueThumb.className = "fui-cp-thumb";
  hueThumb.setAttribute("aria-hidden", "true");
  hueHit.append(hueTrack, hueThumb);

  // Format segmented control + Copy / Paste
  const bar = ownerDoc.createElement("div");
  bar.className = "fui-cp-bar";
  const seg = ownerDoc.createElement("div");
  seg.className = "fui-cp-seg";
  seg.setAttribute("role", "group");
  const segButtons = new Map<ColorFormat, HTMLButtonElement>();
  for (const item of FORMATS) {
    const btn = ownerDoc.createElement("button");
    btn.type = "button";
    btn.className = "fui-cp-seg-btn";
    btn.textContent = item.toUpperCase();
    btn.addEventListener("click", () => {
      format = item;
      syncUi();
    });
    segButtons.set(item, btn);
    seg.append(btn);
  }

  const actions = ownerDoc.createElement("div");
  actions.className = "fui-cp-actions";
  const copyBtn = ownerDoc.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "fui-cp-action-btn";
  setIcon(copyBtn, ICONS.copy);
  const pasteBtn = ownerDoc.createElement("button");
  pasteBtn.type = "button";
  pasteBtn.className = "fui-cp-action-btn";
  setIcon(pasteBtn, ICONS.paste);
  actions.append(copyBtn, pasteBtn);
  bar.append(seg, actions);

  // Swatch + inputs row
  const inputRow = ownerDoc.createElement("div");
  inputRow.className = "fui-cp-input-row";
  const swatchMount = ownerDoc.createElement("div");
  swatchMount.style.display = "contents";

  const hexWrap = ownerDoc.createElement("div");
  hexWrap.className = "fui-cp-field fui-cp-field--hex";
  const hexPrefix = ownerDoc.createElement("span");
  hexPrefix.className = "fui-cp-field-prefix";
  hexPrefix.setAttribute("aria-hidden", "true");
  hexPrefix.textContent = "#";
  const hexInput = ownerDoc.createElement("input");
  hexInput.type = "text";
  hexInput.className = "fui-cp-input";
  hexInput.maxLength = 7;
  hexWrap.append(hexPrefix, hexInput);

  const buildChannels = (
    mode: "rgb" | "hsl",
    specs: readonly { key: string; prefix: string; min: number; max: number }[],
  ) => {
    const wrap = ownerDoc.createElement("div");
    wrap.className = "fui-cp-channels";
    const inputs: Record<string, { field: HTMLDivElement; input: HTMLInputElement; min: number; max: number }> = {};
    for (const spec of specs) {
      const field = ownerDoc.createElement("div");
      field.className = "fui-cp-field fui-cp-field--channel";
      const prefix = ownerDoc.createElement("span");
      prefix.className = "fui-cp-field-prefix";
      prefix.setAttribute("aria-hidden", "true");
      prefix.textContent = spec.prefix;
      const input = ownerDoc.createElement("input");
      input.type = "text";
      input.inputMode = "numeric";
      input.className = "fui-cp-input";
      input.maxLength = 4;
      field.append(prefix, input);
      wrap.append(field);
      inputs[spec.key] = { field, input, min: spec.min, max: spec.max };

      input.addEventListener("input", () => applyChannels(mode, false));
      input.addEventListener("paste", (event) => {
        const pasted = event.clipboardData?.getData("text")?.trim() ?? "";
        if (!pasted) return;
        if (!pasted.includes("#") && !/rgb|hsl|hsv/i.test(pasted) && /^\d+$/.test(pasted)) return;
        const parsed = parseColorInput(pasted);
        if (!parsed) return;
        event.preventDefault();
        applyHex(parsed.hex, true);
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          const current = Number.isFinite(Number(input.value)) ? Number(input.value) : spec.min;
          const delta = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
          input.value = String(clamp(current + delta, spec.min, spec.max));
          applyChannels(mode, true);
        } else if (event.key === "Enter") {
          event.preventDefault();
          commitChannels(mode);
          input.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          opts.onClose();
        }
      });
      input.addEventListener("blur", () => commitChannels(mode));
    }
    return { wrap, inputs };
  };

  const rgbGroup = buildChannels("rgb", [
    { key: "r", prefix: "R", min: 0, max: 255 },
    { key: "g", prefix: "G", min: 0, max: 255 },
    { key: "b", prefix: "B", min: 0, max: 255 },
  ]);
  const hslGroup = buildChannels("hsl", [
    { key: "h", prefix: "H", min: 0, max: 360 },
    { key: "s", prefix: "S", min: 0, max: 100 },
    { key: "l", prefix: "L", min: 0, max: 100 },
  ]);

  inputRow.append(swatchMount, hexWrap, rgbGroup.wrap, hslGroup.wrap);

  const footerMount = ownerDoc.createElement("div");
  footerMount.className = "fui-cp-footer";

  tray.append(hueHit, bar, inputRow, footerMount);
  panel.append(svArea, tray);
  host.append(panel);

  const detachTooltips =
    (opts.manageTooltips ?? true) ? attachTooltipHost(panel) : () => {};

  const clearInvalid = () => {
    hexWrap.removeAttribute("data-invalid");
    for (const entry of Object.values(rgbGroup.inputs)) entry.field.removeAttribute("data-invalid");
    for (const entry of Object.values(hslGroup.inputs)) entry.field.removeAttribute("data-invalid");
  };

  const position = () => {
    if (destroyed) return;
    const next = computePopoverPosition(
      opts.anchor.getBoundingClientRect(),
      { width: panel.offsetWidth || 264, height: panel.offsetHeight || 280 },
      { width: window.innerWidth, height: window.innerHeight },
    );
    panel.style.left = `${next.left}px`;
    panel.style.top = `${next.top}px`;
    panel.dataset.side = next.side;
    panel.style.visibility = "visible";
  };

  const renderSwatch = (hex: string) => {
    const labels = text();
    swatchMount.replaceChildren();
    if (opts.previewColor || opts.previewSwatchAttributes) {
      const split = ownerDoc.createElement("div");
      split.className = "fui-cp-swatch-split";
      split.setAttribute("aria-hidden", "true");
      const left = ownerDoc.createElement("span");
      left.className = "fui-cp-swatch-half fui-cp-swatch-half--picked";
      left.style.backgroundColor = hex;
      left.dataset.tooltip = labels.swatchPicked(hex);
      const right = ownerDoc.createElement("span");
      right.className = "fui-cp-swatch-half fui-cp-swatch-half--applied";
      if (opts.previewColor) right.style.backgroundColor = opts.previewColor;
      if (opts.previewSwatchAttributes) {
        for (const [key, val] of Object.entries(opts.previewSwatchAttributes)) {
          if (key === "class") right.className = `${right.className} ${val}`;
          else right.setAttribute(key, val);
        }
      }
      right.dataset.tooltip = labels.swatchNormalized;
      split.append(left, right);
      swatchMount.append(split);
    } else {
      const single = ownerDoc.createElement("span");
      single.className = "fui-cp-swatch-single";
      single.setAttribute("aria-hidden", "true");
      single.style.backgroundColor = hex;
      single.dataset.tooltip = labels.swatchCurrent(hex);
      swatchMount.append(single);
    }
  };

  const renderFooter = (hex: string) => {
    const labels = text();
    const normalizedReset = opts.resetValue ? parseHexColor(opts.resetValue) : null;
    const hasPresets = Boolean((opts.presets && opts.presets.length > 0) || opts.allowClear);
    const hasFooter = Boolean(hasPresets || normalizedReset || opts.footer);
    footerMount.hidden = !hasFooter;
    footerMount.replaceChildren();
    if (!hasFooter) return;

    if (hasPresets) {
      const grid = ownerDoc.createElement("div");
      grid.className = "fui-cp-presets";
      grid.setAttribute("role", "radiogroup");
      grid.setAttribute("aria-label", labels.presetsGroup);

      if (opts.allowClear) {
        const noneBtn = ownerDoc.createElement("button");
        noneBtn.type = "button";
        noneBtn.setAttribute("role", "radio");
        noneBtn.setAttribute("aria-checked", String(Boolean(opts.isCleared)));
        noneBtn.setAttribute("aria-label", labels.noColor);
        noneBtn.dataset.tooltip = labels.noColor;
        noneBtn.className = "fui-cp-preset fui-cp-preset--none";
        noneBtn.addEventListener("click", () => opts.onClear?.());
        grid.append(noneBtn);
      }

      for (const preset of opts.presets ?? []) {
        const normalizedPreset = parseHexColor(preset.hex) ?? preset.hex.toLowerCase();
        const checked = !opts.isCleared && normalizedPreset === hex;
        const dot = ownerDoc.createElement("button");
        dot.type = "button";
        dot.setAttribute("role", "radio");
        dot.setAttribute("aria-checked", String(checked));
        dot.setAttribute("aria-label", preset.label);
        dot.dataset.tooltip = preset.label;
        dot.className = "fui-cp-preset";
        dot.style.backgroundColor = normalizedPreset;
        if (checked) setIcon(dot, ICONS.check);
        dot.addEventListener("click", () => applyHex(normalizedPreset, true));
        grid.append(dot);
      }

      footerMount.append(grid);
    }

    if (normalizedReset) {
      const row = ownerDoc.createElement("div");
      row.className = "fui-cp-reset-row";
      const info = ownerDoc.createElement("div");
      info.className = "fui-cp-reset-info";
      const dot = ownerDoc.createElement("span");
      dot.className = "fui-cp-reset-dot";
      dot.style.backgroundColor = normalizedReset;
      dot.setAttribute("aria-hidden", "true");
      const label = ownerDoc.createElement("span");
      label.className = "fui-cp-reset-label";
      label.textContent = `${labels.resetPrefix} · ${normalizedReset.toUpperCase()}`;
      info.append(dot, label);
      const resetBtn = ownerDoc.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "fui-cp-reset-btn";
      resetBtn.textContent = labels.reset;
      resetBtn.addEventListener("click", () => applyHex(normalizedReset, true));
      row.append(info, resetBtn);
      footerMount.append(row);
    }

    if (opts.footer) {
      footerMount.append(opts.footer);
    }
  };

  const syncUi = (skipInput?: HTMLInputElement) => {
    const labels = text();
    const hex = hsvToHex(hsv);
    const rgb = hexToRgb(hex);
    const hsl = hexToHsl(hex);

    panel.setAttribute("aria-label", labels.dialog);
    if (opts.reducedMotion) panel.dataset.fuiReducedMotion = "true";
    else delete panel.dataset.fuiReducedMotion;
    panel.className = opts.className ? `fui-color-picker ${opts.className}` : "fui-color-picker";

    svArea.setAttribute("aria-label", labels.saturationBrightness);
    svArea.setAttribute("aria-valuenow", String(Math.round(hsv.s * 100)));
    svArea.setAttribute("aria-valuetext", `${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%`);
    svArea.style.setProperty("--fui-picker-hue", String(hsv.h));
    svThumb.style.left = `${hsv.s * 100}%`;
    svThumb.style.top = `${(1 - hsv.v) * 100}%`;
    svThumb.style.backgroundColor = hex;

    hueHit.setAttribute("aria-label", labels.hue);
    hueHit.setAttribute("aria-valuenow", String(Math.round(hsv.h)));
    hueThumb.style.left = `${(hsv.h / 360) * 100}%`;
    hueThumb.style.backgroundColor = `hsl(${hsv.h} 100% 50%)`;

    seg.setAttribute("aria-label", labels.formatGroup);
    for (const [item, btn] of segButtons.entries()) {
      btn.setAttribute("aria-pressed", String(format === item));
    }

    const activeCopyTip = copyTooltip(format, labels);
    if (!copyTimer) {
      copyBtn.dataset.tooltip = activeCopyTip;
      setIcon(copyBtn, ICONS.copy);
      copyBtn.removeAttribute("data-state");
    }
    copyBtn.setAttribute("aria-label", activeCopyTip);
    if (!pasteTimer) {
      pasteBtn.dataset.tooltip = labels.paste;
      setIcon(pasteBtn, ICONS.paste);
      pasteBtn.removeAttribute("data-state");
    }
    pasteBtn.setAttribute("aria-label", labels.paste);

    hexWrap.hidden = format !== "hex";
    rgbGroup.wrap.hidden = format !== "rgb";
    hslGroup.wrap.hidden = format !== "hsl";
    hexInput.setAttribute("aria-label", labels.hex);
    rgbGroup.inputs.r.input.setAttribute("aria-label", labels.red);
    rgbGroup.inputs.g.input.setAttribute("aria-label", labels.green);
    rgbGroup.inputs.b.input.setAttribute("aria-label", labels.blue);
    hslGroup.inputs.h.input.setAttribute("aria-label", labels.hslHue);
    hslGroup.inputs.s.input.setAttribute("aria-label", labels.hslSaturation);
    hslGroup.inputs.l.input.setAttribute("aria-label", labels.hslLightness);

    const active = ownerDoc.activeElement;
    if (hexInput !== skipInput && hexInput !== active) {
      hexInput.value = hex.slice(1).toUpperCase();
      hexWrap.removeAttribute("data-invalid");
    }
    for (const key of ["r", "g", "b"] as const) {
      const entry = rgbGroup.inputs[key];
      if (entry.input !== skipInput && entry.input !== active) {
        entry.input.value = String(rgb[key]);
        entry.field.removeAttribute("data-invalid");
      }
    }
    for (const key of ["h", "s", "l"] as const) {
      const entry = hslGroup.inputs[key];
      if (entry.input !== skipInput && entry.input !== active) {
        entry.input.value = String(hsl[key]);
        entry.field.removeAttribute("data-invalid");
      }
    }

    renderSwatch(hex);
    renderFooter(hex);
    position();
  };

  const applyHsv = (next: HsvColor, commit: boolean) => {
    hsv = next;
    clearInvalid();
    const hex = hsvToHex(hsv);
    syncUi();
    opts.onPreview(hex);
    if (commit) opts.onCommit(hex);
  };

  const applyHex = (hex: string, commit: boolean) => {
    hsv = hexToHsv(hex);
    clearInvalid();
    syncUi();
    opts.onPreview(hex);
    if (commit) opts.onCommit(hex);
  };

  const applyChannels = (mode: "rgb" | "hsl", commit: boolean) => {
    const group = mode === "rgb" ? rgbGroup : hslGroup;
    const values: Record<string, number> = {};
    let valid = true;
    for (const [key, entry] of Object.entries(group.inputs)) {
      const raw = entry.input.value.trim();
      const num = raw === "" || !/^-?\d+$/.test(raw) ? NaN : Number(raw);
      if (!Number.isFinite(num) || num < entry.min || num > entry.max) {
        entry.field.dataset.invalid = "true";
        valid = false;
      } else {
        entry.field.removeAttribute("data-invalid");
        values[key] = num;
      }
    }
    if (!valid) return;
    const nextHex =
      mode === "rgb"
        ? rgbToHex(values as unknown as RgbColor)
        : hslToHex(values as unknown as HslColor);
    hsv = hexToHsv(nextHex);
    const active = ownerDoc.activeElement instanceof HTMLInputElement ? ownerDoc.activeElement : undefined;
    syncUi(active);
    opts.onPreview(nextHex);
    if (commit) opts.onCommit(nextHex);
  };

  const commitChannels = (mode: "rgb" | "hsl") => {
    const group = mode === "rgb" ? rgbGroup : hslGroup;
    const values: Record<string, number> = {};
    for (const [key, entry] of Object.entries(group.inputs)) {
      const raw = entry.input.value.trim();
      const num = raw === "" || !/^-?\d+$/.test(raw) ? NaN : Number(raw);
      if (!Number.isFinite(num) || num < entry.min || num > entry.max) {
        clearInvalid();
        syncUi();
        return;
      }
      values[key] = num;
    }
    const nextHex =
      mode === "rgb"
        ? rgbToHex(values as unknown as RgbColor)
        : hslToHex(values as unknown as HslColor);
    hsv = hexToHsv(nextHex);
    clearInvalid();
    syncUi();
    opts.onPreview(nextHex);
    if (nextHex !== parseHexColor(opts.value)) opts.onCommit(nextHex);
  };

  // Pointer helpers
  const svFromPointer = (clientX: number, clientY: number): HsvColor => {
    const rect = svArea.getBoundingClientRect();
    const s = rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) : hsv.s;
    const v = rect.height > 0 ? clamp(1 - (clientY - rect.top) / rect.height, 0, 1) : hsv.v;
    return { ...hsv, s, v };
  };
  const hueFromPointer = (clientX: number): HsvColor => {
    const rect = hueHit.getBoundingClientRect();
    const h = rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) * 360 : hsv.h;
    return { ...hsv, h };
  };

  const setDraggingState = (active: boolean) => {
    if (active) {
      panel.dataset.fuiDragging = "true";
      ownerDoc.body.dataset.fuiDragging = "true";
    } else {
      delete panel.dataset.fuiDragging;
      delete ownerDoc.body.dataset.fuiDragging;
    }
  };

  svArea.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    draggingSv = true;
    svArea.dataset.dragging = "true";
    svThumb.classList.add("fui-cp-thumb--dragging");
    setDraggingState(true);
    svArea.setPointerCapture?.(event.pointerId);
    applyHsv(svFromPointer(event.clientX, event.clientY), false);
  });
  svArea.addEventListener("pointermove", (event) => {
    if (draggingSv) applyHsv(svFromPointer(event.clientX, event.clientY), false);
  });
  const endSv = (event: PointerEvent) => {
    if (!draggingSv) return;
    draggingSv = false;
    delete svArea.dataset.dragging;
    svThumb.classList.remove("fui-cp-thumb--dragging");
    if (!draggingHue) setDraggingState(false);
    applyHsv(svFromPointer(event.clientX, event.clientY), true);
  };
  svArea.addEventListener("pointerup", endSv);
  svArea.addEventListener("pointercancel", endSv);
  svArea.addEventListener("keydown", (event) => {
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
  });

  hueHit.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    draggingHue = true;
    hueHit.dataset.dragging = "true";
    hueThumb.classList.add("fui-cp-thumb--dragging");
    setDraggingState(true);
    hueHit.setPointerCapture?.(event.pointerId);
    applyHsv(hueFromPointer(event.clientX), false);
  });
  hueHit.addEventListener("pointermove", (event) => {
    if (draggingHue) applyHsv(hueFromPointer(event.clientX), false);
  });
  const endHue = (event: PointerEvent) => {
    if (!draggingHue) return;
    draggingHue = false;
    delete hueHit.dataset.dragging;
    hueThumb.classList.remove("fui-cp-thumb--dragging");
    if (!draggingSv) setDraggingState(false);
    applyHsv(hueFromPointer(event.clientX), true);
  };
  hueHit.addEventListener("pointerup", endHue);
  hueHit.addEventListener("pointercancel", endHue);
  hueHit.addEventListener("keydown", (event) => {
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
  });

  // Hex input listeners
  hexInput.addEventListener("input", () => {
    const stripped = hexInput.value.trim().replace(/^#/, "");
    const hasBadChar = /[^0-9a-fA-F]/.test(stripped);
    const parsed = /^[0-9a-fA-F]{6}$/.test(stripped) ? `#${stripped.toLowerCase()}` : null;
    if (parsed) {
      hexWrap.removeAttribute("data-invalid");
      hsv = hexToHsv(parsed);
      syncUi(hexInput);
      opts.onPreview(parsed);
    } else if (hasBadChar || stripped.length >= 6) {
      hexWrap.dataset.invalid = "true";
    } else {
      hexWrap.removeAttribute("data-invalid");
    }
  });
  hexInput.addEventListener("paste", (event) => {
    const pasted = event.clipboardData?.getData("text") ?? "";
    const parsed = parseColorInput(pasted);
    if (!parsed) return;
    event.preventDefault();
    applyHex(parsed.hex, true);
  });
  hexInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const parsed = parseColorInput(hexInput.value);
      if (parsed) applyHex(parsed.hex, true);
      else syncUi();
      hexInput.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      opts.onClose();
    }
  });
  hexInput.addEventListener("blur", () => {
    const parsed = parseHexColor(hexInput.value);
    if (parsed) {
      hsv = hexToHsv(parsed);
      clearInvalid();
      syncUi();
      opts.onPreview(parsed);
      if (parsed !== parseHexColor(opts.value)) opts.onCommit(parsed);
    } else {
      clearInvalid();
      syncUi();
    }
  });

  // Copy & Paste buttons
  copyBtn.addEventListener("click", () => {
    const labels = text();
    const formatted = formatColorValue(hsvToHex(hsv), format);
    try {
      void navigator.clipboard?.writeText(formatted)?.catch?.(() => {});
    } catch {
      // Ignore clipboard write rejections in restricted environments.
    }
    if (copyTimer !== null) clearTimeout(copyTimer);
    copyBtn.dataset.state = "success";
    copyBtn.dataset.tooltip = labels.copied;
    setIcon(copyBtn, ICONS.check);
    copyTimer = setTimeout(() => {
      copyTimer = null;
      copyBtn.removeAttribute("data-state");
      copyBtn.dataset.tooltip = copyTooltip(format, text());
      setIcon(copyBtn, ICONS.copy);
    }, 900);
  });

  const flashPasteError = (tooltip: string, ms: number) => {
    if (pasteTimer !== null) clearTimeout(pasteTimer);
    pasteBtn.dataset.state = "error";
    pasteBtn.dataset.tooltip = tooltip;
    setIcon(pasteBtn, ICONS.xCircle);
    pasteTimer = setTimeout(() => {
      pasteTimer = null;
      pasteBtn.removeAttribute("data-state");
      pasteBtn.dataset.tooltip = text().paste;
      setIcon(pasteBtn, ICONS.paste);
    }, ms);
  };

  pasteBtn.addEventListener("click", async () => {
    const labels = text();
    let raw: string | null = null;
    try {
      if (opts.onReadClipboard) {
        raw = await opts.onReadClipboard();
      } else if (navigator.clipboard?.readText) {
        raw = await navigator.clipboard.readText();
      } else {
        flashPasteError(labels.pasteUnavailable, 1300);
        return;
      }
    } catch {
      flashPasteError(labels.pasteUnavailable, 1300);
      return;
    }

    const parsed = raw ? parseColorInput(raw) : null;
    if (!parsed) {
      flashPasteError(labels.pasteInvalid, 1100);
      return;
    }

    applyHex(parsed.hex, true);
    if (pasteTimer !== null) clearTimeout(pasteTimer);
    pasteBtn.dataset.state = "success";
    pasteBtn.dataset.tooltip = labels.pasted(parsed.hex);
    setIcon(pasteBtn, ICONS.check);
    pasteTimer = setTimeout(() => {
      pasteTimer = null;
      pasteBtn.removeAttribute("data-state");
      pasteBtn.dataset.tooltip = text().paste;
      setIcon(pasteBtn, ICONS.paste);
    }, 900);
  });

  const onOutsideMouseDown = (event: MouseEvent) => {
    const target = event.target as Node;
    if (panel.contains(target) || opts.anchor.contains(target)) return;
    opts.onClose();
  };
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    opts.onClose();
  };

  ownerDoc.addEventListener("mousedown", onOutsideMouseDown);
  ownerDoc.addEventListener("keydown", onEscape, true);
  window.addEventListener("resize", position);
  window.addEventListener("scroll", position, true);

  syncUi();

  return {
    element: panel,
    update(partial: Partial<VanillaColorPickerOptions>) {
      if (destroyed) return;
      const prevValue = opts.value;
      opts = { ...opts, ...partial };
      if (partial.value !== undefined && partial.value !== prevValue) {
        const normalized = parseHexColor(partial.value);
        if (normalized && normalized !== hsvToHex(hsv)) {
          hsv = hexToHsv(normalized);
        }
      }
      syncUi();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (copyTimer !== null) clearTimeout(copyTimer);
      if (pasteTimer !== null) clearTimeout(pasteTimer);
      if (draggingSv || draggingHue) setDraggingState(false);
      detachTooltips();
      ownerDoc.removeEventListener("mousedown", onOutsideMouseDown);
      ownerDoc.removeEventListener("keydown", onEscape, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      panel.remove();
    },
  };
}

/** Alias matching `@fuzen/ui/vanilla` naming conventions (`createWhatsNewModal`, `createToastHost`). */
export function createColorPickerPopover(
  options: VanillaColorPickerOptions,
): VanillaColorPickerHandle {
  return mountColorPickerPopover(options);
}
