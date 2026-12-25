import {
  computeContextMenuPosition,
  computeSubmenuPosition,
  type ContextMenuDensity,
  type ContextMenuEntry,
  type ContextMenuItemEntry,
  type ContextMenuPoint,
} from "../core/contextMenu.js";
import { ICONS } from "../core/icons.js";

export type VanillaContextMenuEntry = ContextMenuEntry<string>;

export interface VanillaContextMenuOptions {
  density?: ContextMenuDensity;
  reducedMotion?: boolean;
  ariaLabel?: string;
  portalTarget?: HTMLElement;
}

export interface VanillaContextMenuHandle {
  open: (
    eventOrPoint: MouseEvent | ContextMenuPoint,
    items: readonly VanillaContextMenuEntry[],
    overrides?: Partial<VanillaContextMenuOptions>,
  ) => void;
  close: () => void;
  isOpen: () => boolean;
  destroy: () => void;
}

function isItemEntry(
  entry: VanillaContextMenuEntry,
): entry is ContextMenuItemEntry<string> {
  return entry.type !== "separator" && entry.type !== "heading";
}

function getEnabledIndices(items: readonly VanillaContextMenuEntry[]): number[] {
  const out: number[] = [];
  items.forEach((entry, index) => {
    if (isItemEntry(entry) && !entry.disabled) out.push(index);
  });
  return out;
}

function getViewportSize(): { width: number; height: number } {
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  };
}

/**
 * Framework-agnostic context menu renderer sharing `.fui-menu*` classes and positioning
 * helpers with `@fuzen/ui/react`.
 */
export function createContextMenu(
  options: VanillaContextMenuOptions = {},
): VanillaContextMenuHandle {
  const openMenus: HTMLDivElement[] = [];
  let cleanupGlobals: (() => void) | null = null;

  const close = () => {
    while (openMenus.length > 0) {
      openMenus.pop()?.remove();
    }
    if (cleanupGlobals) {
      cleanupGlobals();
      cleanupGlobals = null;
    }
  };

  const renderLevel = (
    items: readonly VanillaContextMenuEntry[],
    x: number,
    y: number,
    parentRect: DOMRect | null,
    opts: VanillaContextMenuOptions,
    closeSubmenusAbove: () => void,
  ): HTMLDivElement => {
    const panel = document.createElement("div");
    panel.className = "fui-menu";
    panel.setAttribute("role", "menu");
    panel.tabIndex = -1;
    panel.dataset.fuiMenuDensity = opts.density ?? "comfortable";
    if (opts.reducedMotion) panel.dataset.fuiReducedMotion = "true";
    if (opts.ariaLabel) panel.setAttribute("aria-label", opts.ariaLabel);
    panel.addEventListener("contextmenu", (event) => event.preventDefault());

    let activeIndex = -1;
    let activeSubmenu: HTMLDivElement | null = null;
    const buttons = new Map<number, HTMLButtonElement>();

    const removeSubmenu = () => {
      if (activeSubmenu) {
        const idx = openMenus.indexOf(activeSubmenu);
        if (idx >= 0) {
          const removed = openMenus.splice(idx);
          removed.forEach((node) => node.remove());
        } else {
          activeSubmenu.remove();
        }
        activeSubmenu = null;
      }
    };

    const setActive = (nextIndex: number) => {
      if (activeIndex >= 0) {
        buttons.get(activeIndex)?.removeAttribute("data-active");
      }
      activeIndex = nextIndex;
      if (activeIndex >= 0) {
        buttons.get(activeIndex)?.setAttribute("data-active", "true");
      }
    };

    const openSubmenu = (index: number, item: ContextMenuItemEntry<string>) => {
      removeSubmenu();
      if (!item.submenu || item.submenu.length === 0) return;
      const btn = buttons.get(index);
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      activeSubmenu = renderLevel(
        item.submenu,
        rect.right,
        rect.top,
        rect,
        opts,
        removeSubmenu,
      );
    };

    items.forEach((entry, index) => {
      if (entry.type === "separator") {
        const sep = document.createElement("div");
        sep.className = "fui-menu-separator";
        sep.setAttribute("role", "separator");
        panel.appendChild(sep);
        return;
      }
      if (entry.type === "heading") {
        const heading = document.createElement("div");
        heading.className = "fui-menu-heading";
        heading.textContent = entry.label;
        panel.appendChild(heading);
        return;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fui-menu-item";
      btn.setAttribute("role", "menuitem");
      if (entry.disabled) btn.disabled = true;
      if (entry.danger) btn.dataset.danger = "true";
      if (entry.checked) btn.dataset.checked = "true";
      const hasSubmenu = Boolean(entry.submenu && entry.submenu.length > 0);
      if (hasSubmenu) btn.setAttribute("aria-haspopup", "menu");

      if (entry.icon) {
        const iconWrap = document.createElement("span");
        iconWrap.className = "fui-menu-icon";
        iconWrap.setAttribute("aria-hidden", "true");
        iconWrap.innerHTML = entry.icon;
        btn.appendChild(iconWrap);
      }

      const label = document.createElement("span");
      label.className = "fui-menu-label";
      label.textContent = entry.label;
      btn.appendChild(label);

      if (entry.shortcut) {
        const sc = document.createElement("span");
        sc.className = "fui-menu-shortcut";
        sc.setAttribute("aria-hidden", "true");
        sc.textContent = entry.shortcut;
        btn.appendChild(sc);
      }

      if (hasSubmenu) {
        const chev = document.createElement("span");
        chev.className = "fui-menu-chevron";
        chev.setAttribute("aria-hidden", "true");
        chev.innerHTML = ICONS.chevronRight;
        btn.appendChild(chev);
      }

      btn.addEventListener("mouseenter", () => {
        if (entry.disabled) return;
        setActive(index);
        if (hasSubmenu) openSubmenu(index, entry);
        else removeSubmenu();
      });

      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (entry.disabled) return;
        if (hasSubmenu) {
          openSubmenu(index, entry);
          return;
        }
        close();
        entry.onSelect?.();
      });

      buttons.set(index, btn);
      panel.appendChild(btn);
    });

    panel.addEventListener("keydown", (event) => {
      const enabled = getEnabledIndices(items);
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeSubmenusAbove();
        return;
      }
      if (event.key === "ArrowLeft" && parentRect) {
        event.preventDefault();
        event.stopPropagation();
        closeSubmenusAbove();
        return;
      }
      if (enabled.length === 0) return;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        const cur = enabled.indexOf(activeIndex);
        setActive(enabled[(cur + 1) % enabled.length]);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        const cur = enabled.indexOf(activeIndex);
        setActive(cur <= 0 ? enabled[enabled.length - 1] : enabled[cur - 1]);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        event.stopPropagation();
        setActive(enabled[0]);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        event.stopPropagation();
        setActive(enabled[enabled.length - 1]);
        return;
      }

      const activeEntry = activeIndex >= 0 ? items[activeIndex] : undefined;
      if (!activeEntry || !isItemEntry(activeEntry) || activeEntry.disabled) return;

      if (event.key === "ArrowRight" && activeEntry.submenu && activeEntry.submenu.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        openSubmenu(activeIndex, activeEntry);
        return;
      }

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        if (activeEntry.submenu && activeEntry.submenu.length > 0) {
          openSubmenu(activeIndex, activeEntry);
        } else {
          close();
          activeEntry.onSelect?.();
        }
      }
    });

    const host = opts.portalTarget ?? document.body;
    panel.style.left = "0px";
    panel.style.top = "0px";
    host.appendChild(panel);
    openMenus.push(panel);

    const rect = panel.getBoundingClientRect();
    const viewport = getViewportSize();
    const pos = parentRect
      ? computeSubmenuPosition(
          {
            left: parentRect.left,
            top: parentRect.top,
            right: parentRect.right,
            bottom: parentRect.bottom,
            width: parentRect.width,
            height: parentRect.height,
          },
          { width: rect.width, height: rect.height },
          viewport,
        )
      : computeContextMenuPosition({ x, y }, { width: rect.width, height: rect.height }, viewport);

    panel.style.left = `${pos.left}px`;
    panel.style.top = `${pos.top}px`;
    if (!parentRect) panel.focus({ preventScroll: true });

    return panel;
  };

  const open: VanillaContextMenuHandle["open"] = (eventOrPoint, items, overrides) => {
    close();
    const merged: VanillaContextMenuOptions = { ...options, ...overrides };
    let x: number;
    let y: number;
    if ("clientX" in eventOrPoint && "clientY" in eventOrPoint) {
      eventOrPoint.preventDefault();
      eventOrPoint.stopPropagation();
      x = eventOrPoint.clientX;
      y = eventOrPoint.clientY;
    } else {
      x = eventOrPoint.x;
      y = eventOrPoint.y;
    }

    const isInside = (target: EventTarget | null) =>
      target instanceof Node && openMenus.some((el) => el.contains(target));

    const onPointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) close();
    };
    const onScroll = (event: Event) => {
      if (!isInside(event.target)) close();
    };
    const onBlur = () => close();
    const onResize = () => close();

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);

    cleanupGlobals = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
    };

    renderLevel(items, x, y, null, merged, close);
  };

  return {
    open,
    close,
    isOpen: () => openMenus.length > 0,
    destroy: close,
  };
}

/** Opens a one-shot vanilla context menu and returns its handle. */
export function openContextMenu(
  eventOrPoint: MouseEvent | ContextMenuPoint,
  items: readonly VanillaContextMenuEntry[],
  options: VanillaContextMenuOptions = {},
): VanillaContextMenuHandle {
  const handle = createContextMenu(options);
  handle.open(eventOrPoint, items);
  return handle;
}
