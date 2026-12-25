import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { computePopoverPosition } from "../core/color.js";
import {
  DEFAULT_ICON_PICKER_LABELS,
  filterIconOptions,
  groupIconOptions,
  type IconPickerLabels,
  type IconPickerOption,
} from "../core/iconPicker.js";
import { ICONS } from "../core/icons.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface IconPickerPopoverProps {
  anchor: HTMLElement;
  options: readonly IconPickerOption[];
  value: string | null | undefined;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Optional custom icon renderer (e.g. Lucide React component). Falls back to `option.svg`. */
  renderIcon?: (option: IconPickerOption, selected: boolean) => ReactNode;
  columns?: number;
  searchable?: boolean;
  closeOnSelect?: boolean;
  allowClear?: boolean;
  isCleared?: boolean;
  onClear?: () => void;
  resetValue?: string;
  footer?: ReactNode;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
  labels?: Partial<IconPickerLabels>;
  className?: string;
}

/**
 * Shared `@fuzen/ui` searchable icon picker popover: portaled anchored panel matching
 * `ColorPickerPopover`, optional live search and grouping, keyboard arrow grid navigation,
 * optional Clear / Reset footer, and custom `data-tooltip` host.
 */
export function IconPickerPopover({
  anchor,
  options,
  value,
  onSelect,
  onClose,
  renderIcon,
  columns = 6,
  searchable = true,
  closeOnSelect = true,
  allowClear = false,
  isCleared = false,
  onClear,
  resetValue,
  footer,
  reducedMotion = false,
  manageTooltips = true,
  labels,
  className,
}: IconPickerPopoverProps) {
  const text: IconPickerLabels = useMemo(
    () => ({ ...DEFAULT_ICON_PICKER_LABELS, ...labels }),
    [labels],
  );

  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<{ left: number; top: number; side: "below" | "above" }>({
    left: 0,
    top: 0,
    side: "below",
  });
  const [placed, setPlaced] = useState(false);

  const safeCols = Math.max(1, Math.floor(columns));
  const filtered = useMemo(() => filterIconOptions(options, query), [options, query]);
  const groups = useMemo(() => groupIconOptions(filtered), [filtered]);
  const showReset = Boolean(resetValue && resetValue !== value);
  const hasFooter = Boolean(allowClear || showReset || footer);

  useLayoutEffect(() => {
    const position = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const next = computePopoverPosition(
        anchor.getBoundingClientRect(),
        { width: panel.offsetWidth || 276, height: panel.offsetHeight || 280 },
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
  }, [anchor, filtered.length, hasFooter]);

  useEffect(() => {
    if (searchable) {
      searchRef.current?.focus();
    }
  }, [searchable]);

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

  const handleSelect = (id: string) => {
    onSelect(id);
    if (closeOnSelect) onClose();
  };

  const handleGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.matches(".fui-ip-cell")) return;
    const cells = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(".fui-ip-cell"),
    );
    const idx = cells.indexOf(target as HTMLButtonElement);
    if (idx === -1 || cells.length === 0) return;

    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = Math.min(cells.length - 1, idx + 1);
    else if (event.key === "ArrowLeft") nextIdx = Math.max(0, idx - 1);
    else if (event.key === "ArrowDown") nextIdx = Math.min(cells.length - 1, idx + safeCols);
    else if (event.key === "ArrowUp") nextIdx = Math.max(0, idx - safeCols);
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = cells.length - 1;
    if (nextIdx === null) return;

    event.preventDefault();
    event.stopPropagation();
    cells[nextIdx]?.focus();
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && filtered.length === 1) {
      event.preventDefault();
      handleSelect(filtered[0].id);
    } else if (event.key === "ArrowDown") {
      const firstCell = panelRef.current?.querySelector<HTMLButtonElement>(".fui-ip-cell");
      if (firstCell) {
        event.preventDefault();
        firstCell.focus();
      }
    }
  };

  const panelClass = className ? `fui-icon-picker ${className}` : "fui-icon-picker";

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={text.dialog}
      data-side={place.side}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      style={{
        left: place.left,
        top: place.top,
        visibility: placed ? "visible" : "hidden",
      }}
      className={panelClass}
    >
      {searchable && (
        <div className="fui-ip-search-wrap">
          <div className="fui-ip-search-field">
            <span className="fui-ip-search-icon" aria-hidden="true">
              <SvgIcon svg={ICONS.search} />
            </span>
            <input
              ref={searchRef}
              type="search"
              className="fui-ip-search-input"
              aria-label={text.searchAriaLabel}
              placeholder={text.searchPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
            {query.length > 0 && (
              <button
                type="button"
                className="fui-ip-search-clear"
                aria-label={text.clearSearch}
                data-tooltip={text.clearSearch}
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                <SvgIcon svg={ICONS.close} />
              </button>
            )}
          </div>
        </div>
      )}

      <div
        className="fui-ip-body"
        role="group"
        aria-label={text.gridLabel}
        onKeyDown={handleGridKeyDown}
      >
        {filtered.length === 0 ? (
          <div className="fui-ip-empty">{text.noMatches}</div>
        ) : (
          groups.map((grp, groupIdx) => (
            <div key={grp.group ?? `__ungrouped_${groupIdx}`}>
              {grp.group && <div className="fui-ip-group-label">{grp.group}</div>}
              <div
                className="fui-ip-grid"
                style={{ "--fui-ip-cols": String(safeCols) } as CSSProperties}
              >
                {grp.items.map((opt) => {
                  const selected = !isCleared && value === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="fui-ip-cell"
                      aria-pressed={selected}
                      aria-label={opt.label}
                      data-tooltip={opt.label}
                      data-icon-id={opt.id}
                      onClick={() => handleSelect(opt.id)}
                    >
                      {renderIcon ? renderIcon(opt, selected) : opt.svg ? <SvgIcon svg={opt.svg} /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {hasFooter && (
        <div className="fui-ip-footer">
          <div className="fui-ip-footer-actions">
            {allowClear && (
              <button
                type="button"
                className="fui-ip-footer-btn"
                aria-pressed={isCleared}
                onClick={() => {
                  onClear?.();
                  if (closeOnSelect) onClose();
                }}
              >
                {text.clearIcon}
              </button>
            )}
            {showReset && resetValue && (
              <button
                type="button"
                className="fui-ip-footer-btn"
                onClick={() => handleSelect(resetValue)}
              >
                {text.reset}
              </button>
            )}
          </div>
          {footer}
        </div>
      )}
    </div>,
    document.body,
  );
}
