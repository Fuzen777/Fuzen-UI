export type ContextMenuDensity = "comfortable" | "compact";

export interface ContextMenuPoint {
  x: number;
  y: number;
}

export interface ContextMenuSize {
  width: number;
  height: number;
}

export interface ContextMenuRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ContextMenuItemEntry<Icon = unknown> {
  type?: "item";
  id: string;
  label: string;
  icon?: Icon;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  submenu?: readonly ContextMenuEntry<Icon>[];
  onSelect?: () => void;
}

export interface ContextMenuSeparatorEntry {
  type: "separator";
  id?: string;
}

export interface ContextMenuHeadingEntry {
  type: "heading";
  id?: string;
  label: string;
}

export type ContextMenuEntry<Icon = unknown> =
  | ContextMenuItemEntry<Icon>
  | ContextMenuSeparatorEntry
  | ContextMenuHeadingEntry;

export interface NativeContextMenuGuardOptions {
  root?: Document | HTMLElement;
  allowEditable?: boolean;
  allowDevShiftClick?: boolean;
}

const NON_EDITABLE_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes a viewport-clamped position for a root context menu.
 * Keeps the pointer anchor `(x, y)` whenever it fits, sliding only when crossing an edge.
 */
export function computeContextMenuPosition(
  pointer: ContextMenuPoint,
  menuSize: ContextMenuSize,
  viewport: ContextMenuSize,
  edgePx = 8,
): { left: number; top: number } {
  const maxLeft = Math.max(edgePx, viewport.width - menuSize.width - edgePx);
  const maxTop = Math.max(edgePx, viewport.height - menuSize.height - edgePx);
  return {
    left: clamp(pointer.x, edgePx, maxLeft),
    top: clamp(pointer.y, edgePx, maxTop),
  };
}

/**
 * Computes a viewport-clamped position for a nested submenu.
 * Prefers the right side of its parent item and flips left when it would overflow.
 */
export function computeSubmenuPosition(
  parentRect: ContextMenuRect,
  submenuSize: ContextMenuSize,
  viewport: ContextMenuSize,
  edgePx = 8,
  overlapPx = 4,
): { left: number; top: number; side: "right" | "left" } {
  const rightCandidate = parentRect.right - overlapPx;
  const fitsRight = rightCandidate + submenuSize.width + edgePx <= viewport.width;
  const leftCandidate = parentRect.left - submenuSize.width + overlapPx;
  const side: "right" | "left" = fitsRight ? "right" : "left";
  const maxLeft = Math.max(edgePx, viewport.width - submenuSize.width - edgePx);
  const maxTop = Math.max(edgePx, viewport.height - submenuSize.height - edgePx);

  return {
    left: clamp(side === "right" ? rightCandidate : leftCandidate, edgePx, maxLeft),
    top: clamp(parentRect.top - 4, edgePx, maxTop),
    side,
  };
}

/**
 * Returns `true` when `target` is inside an editable control or explicitly opts in
 * to the platform's native context menu via `data-fui-allow-native-context-menu`.
 */
export function isEditableContextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[data-fui-allow-native-context-menu]")) return true;
  if (target.closest("textarea")) return true;

  const contentEditable = target.closest("[contenteditable]");
  if (contentEditable) {
    const attr = contentEditable.getAttribute("contenteditable");
    if (attr === "" || attr === "true" || attr === "plaintext-only") return true;
  }

  const input = target.closest("input");
  if (input) {
    const type = (input.getAttribute("type") ?? "text").toLowerCase();
    return !NON_EDITABLE_INPUT_TYPES.has(type);
  }

  return false;
}

/**
 * Suppresses the browser/WebView native right-click menu outside editable text controls.
 * Returns a cleanup function that detaches the listener.
 */
export function attachNativeContextMenuGuard(
  options: NativeContextMenuGuardOptions = {},
): () => void {
  const root = options.root ?? (typeof document !== "undefined" ? document : null);
  if (!root) return () => {};

  const allowEditable = options.allowEditable ?? true;
  const allowDevShiftClick = options.allowDevShiftClick ?? false;

  const onContextMenu = (event: Event) => {
    const mouseEvent = event as MouseEvent;
    if (mouseEvent.defaultPrevented) return;
    if (allowDevShiftClick && mouseEvent.shiftKey) return;
    if (allowEditable && isEditableContextTarget(mouseEvent.target)) return;
    mouseEvent.preventDefault();
  };

  root.addEventListener("contextmenu", onContextMenu);
  return () => {
    root.removeEventListener("contextmenu", onContextMenu);
  };
}
