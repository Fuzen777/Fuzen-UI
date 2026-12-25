import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  attachNativeContextMenuGuard,
  computeContextMenuPosition,
  computeSubmenuPosition,
  type ContextMenuDensity,
  type ContextMenuEntry,
  type ContextMenuItemEntry,
  type ContextMenuPoint,
} from "../core/contextMenu.js";
import { ICONS } from "../core/icons.js";

export type ReactContextMenuEntry = ContextMenuEntry<ReactNode>;
export type ReactContextMenuItem = ContextMenuItemEntry<ReactNode>;

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: readonly ReactContextMenuEntry[];
  onClose: () => void;
  density?: ContextMenuDensity;
  reducedMotion?: boolean;
  ariaLabel?: string;
  portalTarget?: Element | null;
  className?: string;
}

export interface ContextMenuOpenOptions {
  density?: ContextMenuDensity;
  ariaLabel?: string;
}

export interface ContextMenuContextValue {
  openContextMenu: (
    eventOrPoint: MouseEvent | ReactMouseEvent | ContextMenuPoint,
    items: readonly ReactContextMenuEntry[],
    options?: ContextMenuOpenOptions,
  ) => void;
  closeContextMenu: () => void;
}

export interface ContextMenuProviderProps {
  children: ReactNode;
  density?: ContextMenuDensity;
  reducedMotion?: boolean;
  suppressNativeMenu?: boolean;
  allowEditableNativeMenu?: boolean;
  allowDevShiftClick?: boolean;
  portalTarget?: Element | null;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

function isItemEntry(entry: ReactContextMenuEntry): entry is ReactContextMenuItem {
  return entry.type !== "separator" && entry.type !== "heading";
}

function getEnabledIndices(items: readonly ReactContextMenuEntry[]): number[] {
  const indices: number[] = [];
  items.forEach((entry, index) => {
    if (isItemEntry(entry) && !entry.disabled) indices.push(index);
  });
  return indices;
}

function getViewportSize(): { width: number; height: number } {
  if (typeof document === "undefined") return { width: 1024, height: 768 };
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  };
}

interface MenuSurfaceProps {
  items: readonly ReactContextMenuEntry[];
  x: number;
  y: number;
  parentRect?: DOMRect | null;
  density: ContextMenuDensity;
  reducedMotion: boolean;
  ariaLabel?: string;
  className?: string;
  isRoot?: boolean;
  onCloseAll: () => void;
  onCloseSelf?: () => void;
  menuRefList: React.MutableRefObject<Set<HTMLDivElement>>;
}

function MenuSurface({
  items,
  x,
  y,
  parentRect,
  density,
  reducedMotion,
  ariaLabel,
  className,
  isRoot = false,
  onCloseAll,
  onCloseSelf,
  menuRefList,
}: MenuSurfaceProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [submenuState, setSubmenuState] = useState<{
    index: number;
    rect: DOMRect;
    items: readonly ReactContextMenuEntry[];
  } | null>(null);

  useEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const list = menuRefList.current;
    list.add(node);
    return () => {
      list.delete(node);
    };
  }, [menuRefList]);

  useLayoutEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const viewport = getViewportSize();
    const next = parentRect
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
    setPos({ left: next.left, top: next.top });
  }, [x, y, parentRect, items]);

  useEffect(() => {
    if (isRoot) {
      panelRef.current?.focus({ preventScroll: true });
    }
  }, [isRoot]);

  const openSubmenuFor = useCallback((index: number, item: ReactContextMenuItem) => {
    if (!item.submenu || item.submenu.length === 0) {
      setSubmenuState(null);
      return;
    }
    const btn = itemRefs.current.get(index);
    if (!btn) return;
    setSubmenuState({
      index,
      rect: btn.getBoundingClientRect(),
      items: item.submenu,
    });
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (submenuState) {
      // Let nested submenu handle its own keys when focused inside it.
      const target = event.target;
      if (target instanceof Node && !panelRef.current?.contains(target)) return;
    }
    const enabled = getEnabledIndices(items);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (onCloseSelf) onCloseSelf();
      else onCloseAll();
      return;
    }
    if (event.key === "ArrowLeft" && !isRoot && onCloseSelf) {
      event.preventDefault();
      event.stopPropagation();
      onCloseSelf();
      return;
    }
    if (enabled.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const posInEnabled = enabled.indexOf(activeIndex);
      const next = enabled[(posInEnabled + 1) % enabled.length];
      setActiveIndex(next);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const posInEnabled = enabled.indexOf(activeIndex);
      const prev =
        posInEnabled <= 0 ? enabled[enabled.length - 1] : enabled[posInEnabled - 1];
      setActiveIndex(prev);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(enabled[0]);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(enabled[enabled.length - 1]);
      return;
    }

    const activeEntry = activeIndex >= 0 ? items[activeIndex] : undefined;
    if (!activeEntry || !isItemEntry(activeEntry) || activeEntry.disabled) return;

    if (event.key === "ArrowRight") {
      if (activeEntry.submenu && activeEntry.submenu.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        openSubmenuFor(activeIndex, activeEntry);
      }
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (activeEntry.submenu && activeEntry.submenu.length > 0) {
        openSubmenuFor(activeIndex, activeEntry);
      } else {
        onCloseAll();
        activeEntry.onSelect?.();
      }
    }
  };

  return (
    <>
      <div
        ref={panelRef}
        role="menu"
        tabIndex={-1}
        aria-label={ariaLabel}
        data-fui-menu-density={density}
        data-fui-reduced-motion={reducedMotion ? "true" : undefined}
        className={className ? `fui-menu ${className}` : "fui-menu"}
        style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        {items.map((entry, index) => {
          if (entry.type === "separator") {
            return (
              <div
                key={entry.id ?? `sep-${index}`}
                role="separator"
                className="fui-menu-separator"
              />
            );
          }
          if (entry.type === "heading") {
            return (
              <div key={entry.id ?? `head-${index}`} className="fui-menu-heading">
                {entry.label}
              </div>
            );
          }

          const hasSubmenu = Boolean(entry.submenu && entry.submenu.length > 0);
          const isActive = activeIndex === index || submenuState?.index === index;

          return (
            <button
              key={entry.id}
              ref={(node) => {
                if (node) itemRefs.current.set(index, node);
                else itemRefs.current.delete(index);
              }}
              type="button"
              role="menuitem"
              disabled={entry.disabled}
              aria-haspopup={hasSubmenu ? "menu" : undefined}
              aria-expanded={hasSubmenu ? submenuState?.index === index : undefined}
              data-active={isActive ? "true" : undefined}
              data-danger={entry.danger ? "true" : undefined}
              data-checked={entry.checked ? "true" : undefined}
              className="fui-menu-item"
              onMouseEnter={() => {
                if (entry.disabled) return;
                setActiveIndex(index);
                if (hasSubmenu) openSubmenuFor(index, entry);
                else setSubmenuState(null);
              }}
              onClick={(event) => {
                event.stopPropagation();
                if (entry.disabled) return;
                if (hasSubmenu) {
                  openSubmenuFor(index, entry);
                  return;
                }
                onCloseAll();
                entry.onSelect?.();
              }}
            >
              {entry.icon !== undefined && (
                <span className="fui-menu-icon" aria-hidden="true">
                  {entry.icon}
                </span>
              )}
              <span className="fui-menu-label">{entry.label}</span>
              {entry.shortcut && (
                <span className="fui-menu-shortcut" aria-hidden="true">
                  {entry.shortcut}
                </span>
              )}
              {hasSubmenu && (
                <span
                  className="fui-menu-chevron"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: ICONS.chevronRight }}
                />
              )}
            </button>
          );
        })}
      </div>

      {submenuState && (
        <MenuSurface
          items={submenuState.items}
          x={submenuState.rect.right}
          y={submenuState.rect.top}
          parentRect={submenuState.rect}
          density={density}
          reducedMotion={reducedMotion}
          onCloseAll={onCloseAll}
          onCloseSelf={() => setSubmenuState(null)}
          menuRefList={menuRefList}
        />
      )}
    </>
  );
}

/**
 * Floating viewport-clamped context menu following the workspace `DESIGN.md`.
 * Supports icons, headings, separators, shortcuts, danger items, submenus, and keyboard navigation.
 */
export function ContextMenu({
  open,
  x,
  y,
  items,
  onClose,
  density = "comfortable",
  reducedMotion = false,
  ariaLabel,
  portalTarget,
  className,
}: ContextMenuProps) {
  const menuRefs = useRef<Set<HTMLDivElement>>(new Set());

  useEffect(() => {
    if (!open) return;

    const isInsideMenu = (target: EventTarget | null) => {
      if (!(target instanceof Node)) return false;
      for (const el of menuRefs.current) {
        if (el.contains(target)) return true;
      }
      return false;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!isInsideMenu(event.target)) {
        onClose();
      }
    };
    const onScroll = (event: Event) => {
      if (!isInsideMenu(event.target)) {
        onClose();
      }
    };
    const onBlur = () => onClose();
    const onResize = () => onClose();

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
    };
  }, [open, onClose]);

  if (!open) return null;

  const target =
    portalTarget === undefined
      ? typeof document !== "undefined"
        ? document.body
        : null
      : portalTarget;

  if (!target) return null;

  return createPortal(
    <MenuSurface
      key={`${x}:${y}:${items.length}`}
      items={items}
      x={x}
      y={y}
      density={density}
      reducedMotion={reducedMotion}
      ariaLabel={ariaLabel}
      className={className}
      isRoot
      onCloseAll={onClose}
      menuRefList={menuRefs}
    />,
    target,
  );
}

interface ActiveMenuState {
  id: number;
  x: number;
  y: number;
  items: readonly ReactContextMenuEntry[];
  density: ContextMenuDensity;
  ariaLabel?: string;
}

/**
 * Provides a single app-wide floating context menu and optional native right-click suppression.
 */
export function ContextMenuProvider({
  children,
  density = "comfortable",
  reducedMotion = false,
  suppressNativeMenu = false,
  allowEditableNativeMenu = true,
  allowDevShiftClick = false,
  portalTarget,
}: ContextMenuProviderProps) {
  const [menu, setMenu] = useState<ActiveMenuState | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!suppressNativeMenu) return;
    return attachNativeContextMenuGuard({
      allowEditable: allowEditableNativeMenu,
      allowDevShiftClick,
    });
  }, [suppressNativeMenu, allowEditableNativeMenu, allowDevShiftClick]);

  const closeContextMenu = useCallback(() => {
    setMenu(null);
  }, []);

  const openContextMenu = useCallback(
    (
      eventOrPoint: MouseEvent | ReactMouseEvent | ContextMenuPoint,
      items: readonly ReactContextMenuEntry[],
      options?: ContextMenuOpenOptions,
    ) => {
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
      seqRef.current += 1;
      setMenu({
        id: seqRef.current,
        x,
        y,
        items,
        density: options?.density ?? density,
        ariaLabel: options?.ariaLabel,
      });
    },
    [density],
  );

  const value = useMemo<ContextMenuContextValue>(
    () => ({ openContextMenu, closeContextMenu }),
    [openContextMenu, closeContextMenu],
  );

  return (
    <ContextMenuContext.Provider value={value}>
      {children}
      <ContextMenu
        key={menu?.id ?? "closed"}
        open={menu !== null}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        items={menu?.items ?? []}
        density={menu?.density ?? density}
        reducedMotion={reducedMotion}
        ariaLabel={menu?.ariaLabel}
        portalTarget={portalTarget}
        onClose={closeContextMenu}
      />
    </ContextMenuContext.Provider>
  );
}

/** Opens and closes the app's single shared `ContextMenuProvider` menu. */
export function useContextMenu(): ContextMenuContextValue {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    throw new Error("useContextMenu must be used within a ContextMenuProvider.");
  }
  return ctx;
}
