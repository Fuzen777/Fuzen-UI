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

export interface VanillaIconPickerOptions {
  anchor: HTMLElement;
  options: readonly IconPickerOption[];
  value: string | null | undefined;
  onSelect: (id: string) => void;
  onClose: () => void;
  container?: HTMLElement;
  renderIcon?: (option: IconPickerOption, selected: boolean) => HTMLElement | string;
  columns?: number;
  searchable?: boolean;
  closeOnSelect?: boolean;
  allowClear?: boolean;
  isCleared?: boolean;
  onClear?: () => void;
  resetValue?: string;
  footer?: HTMLElement;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
  labels?: Partial<IconPickerLabels>;
  className?: string;
}

export interface VanillaIconPickerHandle {
  element: HTMLDivElement;
  update: (partial: Partial<VanillaIconPickerOptions>) => void;
  destroy: () => void;
}

/**
 * Creates and mounts a vanilla DOM `IconPickerPopover` sharing the exact `@fuzen/ui/core`
 * filtering/grouping/positioning logic, CSS classes, keyboard navigation, and tooltip host.
 */
export function mountIconPickerPopover(
  initialOptions: VanillaIconPickerOptions,
): VanillaIconPickerHandle {
  let opts: VanillaIconPickerOptions = { ...initialOptions };
  const ownerDoc = opts.anchor.ownerDocument ?? document;
  const host = opts.container ?? ownerDoc.body;
  let query = "";
  let destroyed = false;

  const text = (): IconPickerLabels => ({ ...DEFAULT_ICON_PICKER_LABELS, ...opts.labels });

  const panel = ownerDoc.createElement("div");
  panel.setAttribute("role", "dialog");
  panel.style.visibility = "hidden";

  const searchWrap = ownerDoc.createElement("div");
  searchWrap.className = "fui-ip-search-wrap";
  const searchField = ownerDoc.createElement("div");
  searchField.className = "fui-ip-search-field";
  const searchIcon = ownerDoc.createElement("span");
  searchIcon.className = "fui-ip-search-icon";
  searchIcon.setAttribute("aria-hidden", "true");
  searchIcon.innerHTML = ICONS.search;

  const searchInput = ownerDoc.createElement("input");
  searchInput.type = "search";
  searchInput.className = "fui-ip-search-input";

  const clearBtn = ownerDoc.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "fui-ip-search-clear";
  clearBtn.innerHTML = ICONS.close;
  searchField.append(searchIcon, searchInput, clearBtn);
  searchWrap.append(searchField);

  const body = ownerDoc.createElement("div");
  body.className = "fui-ip-body";
  body.setAttribute("role", "group");

  const footerEl = ownerDoc.createElement("div");
  footerEl.className = "fui-ip-footer";

  const position = () => {
    if (destroyed) return;
    const next = computePopoverPosition(
      opts.anchor.getBoundingClientRect(),
      { width: panel.offsetWidth || 276, height: panel.offsetHeight || 280 },
      { width: window.innerWidth, height: window.innerHeight },
    );
    panel.style.left = `${next.left}px`;
    panel.style.top = `${next.top}px`;
    panel.dataset.side = next.side;
    panel.style.visibility = "visible";
  };

  const renderCells = () => {
    const labels = text();
    const cols = Math.max(1, Math.floor(opts.columns ?? 6));
    const filtered = filterIconOptions(opts.options, query);
    const groups = groupIconOptions(filtered);

    body.setAttribute("aria-label", labels.gridLabel);
    body.replaceChildren();

    if (filtered.length === 0) {
      const empty = ownerDoc.createElement("div");
      empty.className = "fui-ip-empty";
      empty.textContent = labels.noMatches;
      body.append(empty);
      return;
    }

    for (const grp of groups) {
      const section = ownerDoc.createElement("div");
      if (grp.group) {
        const heading = ownerDoc.createElement("div");
        heading.className = "fui-ip-group-label";
        heading.textContent = grp.group;
        section.append(heading);
      }

      const grid = ownerDoc.createElement("div");
      grid.className = "fui-ip-grid";
      grid.style.setProperty("--fui-ip-cols", String(cols));

      for (const opt of grp.items) {
        const selected = !opts.isCleared && opts.value === opt.id;
        const btn = ownerDoc.createElement("button");
        btn.type = "button";
        btn.className = "fui-ip-cell";
        btn.setAttribute("aria-pressed", String(selected));
        btn.setAttribute("aria-label", opt.label);
        btn.dataset.tooltip = opt.label;
        btn.dataset.iconId = opt.id;

        if (opts.renderIcon) {
          const rendered = opts.renderIcon(opt, selected);
          if (typeof rendered === "string") btn.innerHTML = rendered;
          else btn.append(rendered);
        } else if (opt.svg) {
          btn.innerHTML = opt.svg;
        }

        btn.addEventListener("click", () => {
          opts.onSelect(opt.id);
          if (opts.closeOnSelect !== false) opts.onClose();
        });
        grid.append(btn);
      }

      section.append(grid);
      body.append(section);
    }
  };

  const renderFooter = () => {
    const labels = text();
    const showReset = Boolean(opts.resetValue && opts.resetValue !== opts.value);
    const hasFooter = Boolean(opts.allowClear || showReset || opts.footer);
    footerEl.hidden = !hasFooter;
    footerEl.replaceChildren();
    if (!hasFooter) return;

    const actions = ownerDoc.createElement("div");
    actions.className = "fui-ip-footer-actions";
    if (opts.allowClear) {
      const btn = ownerDoc.createElement("button");
      btn.type = "button";
      btn.className = "fui-ip-footer-btn";
      btn.setAttribute("aria-pressed", String(Boolean(opts.isCleared)));
      btn.textContent = labels.clearIcon;
      btn.addEventListener("click", () => {
        opts.onClear?.();
        if (opts.closeOnSelect !== false) opts.onClose();
      });
      actions.append(btn);
    }
    if (showReset && opts.resetValue) {
      const resetId = opts.resetValue;
      const btn = ownerDoc.createElement("button");
      btn.type = "button";
      btn.className = "fui-ip-footer-btn";
      btn.textContent = labels.reset;
      btn.addEventListener("click", () => {
        opts.onSelect(resetId);
        if (opts.closeOnSelect !== false) opts.onClose();
      });
      actions.append(btn);
    }
    footerEl.append(actions);
    if (opts.footer) footerEl.append(opts.footer);
  };

  const syncAll = () => {
    const labels = text();
    panel.className = opts.className ? `fui-icon-picker ${opts.className}` : "fui-icon-picker";
    panel.setAttribute("aria-label", labels.dialog);
    if (opts.reducedMotion) panel.dataset.fuiReducedMotion = "true";
    else delete panel.dataset.fuiReducedMotion;

    const searchable = opts.searchable !== false;
    searchWrap.hidden = !searchable;
    searchInput.setAttribute("aria-label", labels.searchAriaLabel);
    searchInput.placeholder = labels.searchPlaceholder;
    clearBtn.setAttribute("aria-label", labels.clearSearch);
    clearBtn.dataset.tooltip = labels.clearSearch;
    clearBtn.hidden = query.length === 0;

    renderCells();
    renderFooter();
    position();
  };

  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    clearBtn.hidden = query.length === 0;
    renderCells();
    position();
  });

  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const matches = filterIconOptions(opts.options, query);
      if (matches.length === 1) {
        event.preventDefault();
        opts.onSelect(matches[0].id);
        if (opts.closeOnSelect !== false) opts.onClose();
      }
    } else if (event.key === "ArrowDown") {
      const first = body.querySelector<HTMLButtonElement>(".fui-ip-cell");
      if (first) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  clearBtn.addEventListener("click", () => {
    query = "";
    searchInput.value = "";
    clearBtn.hidden = true;
    renderCells();
    position();
    searchInput.focus();
  });

  body.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.matches(".fui-ip-cell")) return;
    const cells = Array.from(body.querySelectorAll<HTMLButtonElement>(".fui-ip-cell"));
    const idx = cells.indexOf(target as HTMLButtonElement);
    if (idx === -1) return;
    const cols = Math.max(1, Math.floor(opts.columns ?? 6));
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = Math.min(cells.length - 1, idx + 1);
    else if (event.key === "ArrowLeft") nextIdx = Math.max(0, idx - 1);
    else if (event.key === "ArrowDown") nextIdx = Math.min(cells.length - 1, idx + cols);
    else if (event.key === "ArrowUp") nextIdx = Math.max(0, idx - cols);
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = cells.length - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    event.stopPropagation();
    cells[nextIdx]?.focus();
  });

  const onOutsideClick = (event: MouseEvent) => {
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

  panel.append(searchWrap, body, footerEl);
  host.append(panel);

  const detachTooltips = opts.manageTooltips === false ? () => {} : attachTooltipHost(panel);
  ownerDoc.addEventListener("mousedown", onOutsideClick);
  ownerDoc.addEventListener("keydown", onEscape, true);
  window.addEventListener("resize", position);
  window.addEventListener("scroll", position, true);

  syncAll();
  if (opts.searchable !== false) searchInput.focus();

  return {
    element: panel,
    update(partial) {
      if (destroyed) return;
      opts = { ...opts, ...partial };
      syncAll();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      detachTooltips();
      ownerDoc.removeEventListener("mousedown", onOutsideClick);
      ownerDoc.removeEventListener("keydown", onEscape, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      panel.remove();
    },
  };
}

export const createIconPickerPopover = mountIconPickerPopover;
