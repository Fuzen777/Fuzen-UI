import { ICONS, KIND_ICONS, getChangelogIconSvg } from "../core/icons.js";
import {
  countReleaseChanges,
  filterReleases,
  formatBytes,
  parseInlineSpans,
  shouldRenderFeatureCards,
  shouldRenderRailCards,
  summarizeKinds,
} from "../core/parser.js";
import {
  COPY_KIND_LABELS,
  UPDATE_MODE_LABELS,
  UPDATE_MODE_ORDER,
  describeUpdateMode,
  effectiveUpdateMode,
  formatIdleDuration,
  formatRelativeCheckTime,
  getDownloadPercent,
  type UpdateMode,
  type UpdaterSnapshot,
} from "../core/updater.js";
import { attachTooltipHost } from "../core/tooltip.js";
import {
  KIND_LABELS,
  type ChangeKind,
  type ChangelogRelease,
  type UpdateOfferState,
  type WhatsNewCallbacks,
  type WhatsNewMode,
} from "../core/types.js";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgIcon(svg: string, className?: string): HTMLSpanElement {
  const span = el("span", className);
  span.style.display = "inline-flex";
  span.innerHTML = svg;
  return span;
}

function appendInline(
  target: HTMLElement,
  text: string,
  onOpenExternal: (url: string) => void,
) {
  for (const span of parseInlineSpans(text)) {
    if (span.kind === "text") {
      target.appendChild(document.createTextNode(span.text));
    } else if (span.kind === "bold") {
      target.appendChild(el("strong", "fui-inline-bold", span.text));
    } else if (span.kind === "code") {
      target.appendChild(el("code", "fui-inline-code", span.text));
    } else if (span.kind === "link") {
      const btn = el("button", "fui-inline-link", span.text);
      btn.type = "button";
      btn.addEventListener("click", () => onOpenExternal(span.url));
      target.appendChild(btn);
    }
  }
}

type VanillaIconResolver = (name: string) => string | Node | null | undefined;

function createKindPill(kind: ChangeKind, label: string, count: number): HTMLSpanElement {
  const pill = el("span", `fui-kind-pill fui-kind-${kind}`);
  pill.append(
    svgIcon(KIND_ICONS[kind], "fui-kind-icon"),
    el("span", undefined, label),
    el("span", "fui-kind-count", String(count)),
  );
  return pill;
}

function createKindHeader(
  kind: ChangeKind,
  label: string,
  count: number,
  divider = true,
): HTMLDivElement {
  const row = el(
    "div",
    divider ? `fui-group-head fui-kind-${kind}` : `fui-kind-heading fui-kind-${kind}`,
  );
  const inner = el("span", "fui-kind-heading-inner");
  inner.append(
    svgIcon(KIND_ICONS[kind], "fui-kind-heading-icon"),
    el("span", "fui-kind-heading-label", label),
    el("span", "fui-kind-count-pill", String(count)),
  );
  row.appendChild(inner);
  if (divider) {
    const rule = el("span", "fui-group-rule");
    rule.setAttribute("aria-hidden", "true");
    row.appendChild(rule);
  }
  return row;
}

function createItemIcon(
  iconName: string | undefined,
  icons?: Readonly<Record<string, string>>,
  resolveIcon?: VanillaIconResolver,
): HTMLSpanElement | null {
  if (!iconName) return null;
  if (resolveIcon) {
    const custom = resolveIcon(iconName);
    if (custom !== undefined && custom !== null) {
      if (typeof custom === "string") {
        if (custom.trim().length === 0) return null;
        const node = svgIcon(custom, "fui-item-icon");
        node.setAttribute("aria-hidden", "true");
        return node;
      }
      const wrap = el("span", "fui-item-icon");
      wrap.setAttribute("aria-hidden", "true");
      wrap.appendChild(custom);
      return wrap;
    }
  }
  const svg = getChangelogIconSvg(iconName, icons);
  if (!svg) return null;
  const node = svgIcon(svg, "fui-item-icon");
  node.setAttribute("aria-hidden", "true");
  return node;
}

function createReleaseBody(
  release: ChangelogRelease,
  animate: boolean,
  startOrder: number,
  onOpenExternal: (url: string) => void,
  icons?: Readonly<Record<string, string>>,
  resolveIcon?: VanillaIconResolver,
): HTMLDivElement {
  const container = el("div", "fui-release-body");
  let order = startOrder;

  const markRise = (node: HTMLElement) => {
    if (!animate) return;
    node.classList.add("fui-rise");
    node.style.setProperty("--fui-rise-order", String(order++));
  };

  if (release.notice) {
    const notice = el("div", "fui-notice");
    notice.setAttribute("role", "note");
    const span = el("span");
    appendInline(span, release.notice, onOpenExternal);
    notice.append(svgIcon(KIND_ICONS.breaking, "fui-notice-icon"), span);
    markRise(notice);
    container.appendChild(notice);
  }

  for (const intro of release.intro) {
    const p = el("p", "fui-intro");
    appendInline(p, intro, onOpenExternal);
    markRise(p);
    container.appendChild(p);
  }

  for (const group of release.groups) {
    if (group.kind === "recap") {
      let isOpen = true;
      const drawer = el("section", "fui-recap-drawer fui-kind-recap");
      const top = el("div", "fui-recap-drawer-top");
      top.setAttribute("aria-hidden", "true");

      const panelId = `fui-recap-${Math.random().toString(36).slice(2, 9)}`;
      const headBtn = el("button", "fui-recap-drawer-head");
      headBtn.type = "button";
      headBtn.setAttribute("aria-expanded", "true");
      headBtn.setAttribute("aria-controls", panelId);

      const headLeft = el("span", "fui-recap-drawer-head-left");
      headLeft.append(
        createKindHeader("recap", group.title, group.items.length, false),
        el("span", "fui-recap-drawer-caption", "Major release highlights"),
      );
      const toggleLabel = el("span", "fui-recap-drawer-toggle", "Hide ▴");
      headBtn.append(headLeft, toggleLabel);

      const panel = el("div", "fui-recap-drawer-panel");
      panel.id = panelId;
      panel.dataset.open = "true";
      const inner = el("div", "fui-recap-drawer-inner");
      const body = el("div", "fui-recap-drawer-body");
      const grid = el("ul", "fui-recap-grid");

      for (const item of group.items) {
        if (item.label) {
          const card = el("li", "fui-recap-card");
          const iconNode = createItemIcon(item.icon, icons, resolveIcon);
          if (iconNode) {
            const titleRow = el("div", "fui-item-title-row");
            titleRow.append(iconNode, el("div", "fui-recap-card-title", item.label));
            const cardBody = el("div", "fui-recap-card-body fui-recap-card-body--flush");
            appendInline(cardBody, item.body, onOpenExternal);
            card.append(titleRow, cardBody);
          } else {
            const cardHead = el("div", "fui-recap-card-head");
            const dot = el("span", "fui-recap-dot");
            dot.setAttribute("aria-hidden", "true");
            cardHead.append(dot, el("div", "fui-recap-card-title", item.label));
            const cardBody = el("div", "fui-recap-card-body");
            appendInline(cardBody, item.body, onOpenExternal);
            card.append(cardHead, cardBody);
          }
          grid.appendChild(card);
        } else {
          const card = el("li", "fui-recap-card fui-recap-card--unlabeled");
          const dot = el("span", "fui-recap-dot");
          dot.setAttribute("aria-hidden", "true");
          const text = el("span", "fui-recap-card-text");
          appendInline(text, item.body, onOpenExternal);
          card.append(dot, text);
          grid.appendChild(card);
        }
      }

      body.appendChild(grid);
      inner.appendChild(body);
      panel.appendChild(inner);

      headBtn.addEventListener("click", () => {
        isOpen = !isOpen;
        headBtn.setAttribute("aria-expanded", String(isOpen));
        panel.dataset.open = String(isOpen);
        toggleLabel.textContent = isOpen ? "Hide ▴" : "Expand ▾";
      });

      drawer.append(top, headBtn, panel);
      markRise(drawer);
      container.appendChild(drawer);
      continue;
    }

    const section = el("section", `fui-group fui-kind-${group.kind}`);
    section.appendChild(createKindHeader(group.kind, group.title, group.items.length, true));

    const isSingle = group.items.length === 1;
    if (shouldRenderFeatureCards(group)) {
      const grid = el(
        "div",
        isSingle ? "fui-feature-grid fui-feature-grid--single" : "fui-feature-grid",
      );
      for (const item of group.items) {
        const card = el("div", "fui-feature-card");
        const iconNode = createItemIcon(item.icon, icons, resolveIcon);
        if (iconNode) {
          const titleRow = el("div", "fui-item-title-row");
          titleRow.append(iconNode, el("div", "fui-feature-card-title", item.label ?? ""));
          card.appendChild(titleRow);
        } else {
          card.appendChild(el("div", "fui-feature-card-title", item.label ?? ""));
        }
        const body = el("div", "fui-feature-card-body");
        appendInline(body, item.body, onOpenExternal);
        card.appendChild(body);
        grid.appendChild(card);
      }
      section.appendChild(grid);
    } else if (shouldRenderRailCards(group)) {
      const grid = el(
        "div",
        isSingle ? "fui-rail-grid fui-rail-grid--single" : "fui-rail-grid",
      );
      for (const item of group.items) {
        const card = el("div", "fui-rail-card");
        const iconNode = createItemIcon(item.icon, icons, resolveIcon);
        if (iconNode) {
          const titleRow = el("div", "fui-item-title-row");
          titleRow.append(iconNode, el("div", "fui-rail-card-title", item.label ?? ""));
          card.appendChild(titleRow);
        } else {
          card.appendChild(el("div", "fui-rail-card-title", item.label ?? ""));
        }
        const body = el("div", "fui-rail-card-body");
        appendInline(body, item.body, onOpenExternal);
        card.appendChild(body);
        grid.appendChild(card);
      }
      section.appendChild(grid);
    } else {
      const list = el("ul", "fui-note-list");
      for (const item of group.items) {
        const row = el("li", "fui-note-row");
        const dot = el("span", "fui-note-dot");
        dot.setAttribute("aria-hidden", "true");
        const content = el("span", "fui-note-content");
        if (item.label) {
          content.appendChild(el("strong", "fui-note-label", item.label));
          content.appendChild(document.createTextNode(" - "));
        }
        appendInline(content, item.body, onOpenExternal);
        row.append(dot, content);
        list.appendChild(row);
      }
      section.appendChild(list);
    }

    markRise(section);
    container.appendChild(section);
  }

  return container;
}

function createVersionTiles(
  fromLabel: string,
  fromVersion: string,
  toLabel: string,
  toVersion: string,
): HTMLDivElement {
  const row = el("div", "fui-version-tiles fui-rise");
  row.style.setProperty("--fui-rise-order", "0");

  const fromTile = el("div", "fui-version-tile");
  fromTile.append(
    el("div", "fui-version-tile-label", fromLabel),
    el("div", "fui-version-tile-value", `v${fromVersion}`),
  );

  const toTile = el("div", "fui-version-tile fui-version-tile--next");
  toTile.append(
    el("div", "fui-version-tile-label", toLabel),
    el("div", "fui-version-tile-value", `v${toVersion}`),
  );

  row.append(fromTile, svgIcon(ICONS.arrowRight, "fui-version-arrow"), toTile);
  return row;
}

export interface VanillaWhatsNewOptions extends WhatsNewCallbacks {
  mode: WhatsNewMode;
  appName: string;
  /** Optional inline SVG string or DOM node for the 40×40 app icon. */
  appIcon?: string | Node;
  repoUrl?: string;
  currentVersion: string;
  previousVersion?: string | null;
  releases: readonly ChangelogRelease[];
  offer?: UpdateOfferState;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
  /** Optional map of Lucide icon names to SVG strings (for example from `virtual:fuzen-changelog-icons`). */
  icons?: Readonly<Record<string, string>>;
  /** Optional custom resolver for per-item icons. */
  resolveIcon?: VanillaIconResolver;
}

export interface VanillaWhatsNewHandle {
  element: HTMLDivElement;
  update: (next: Partial<VanillaWhatsNewOptions>) => void;
  destroy: () => void;
}

export function createWhatsNewModal(initial: VanillaWhatsNewOptions): VanillaWhatsNewHandle {
  let opts: VanillaWhatsNewOptions = { ...initial };
  let historyFilter: ChangeKind | "all" = "all";
  let historyQuery = "";
  const openVersions = new Set<string>(
    initial.releases[0]?.version ? [initial.releases[0].version] : [],
  );

  const backdrop = el("div", "fui-backdrop");
  const titleId = `fui-modal-title-${Math.random().toString(36).slice(2, 9)}`;

  const openExternal = (url: string) => {
    if (opts.onOpenExternal) {
      opts.onOpenExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  let detachTooltips: (() => void) | null = null;
  if (opts.manageTooltips !== false) {
    detachTooltips = attachTooltipHost(backdrop);
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    if (event.target instanceof HTMLInputElement && event.target.value.length > 0) {
      return;
    }
    event.preventDefault();
    opts.onClose();
  };
  document.addEventListener("keydown", onKeyDown);

  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) opts.onClose();
  });

  const renderAccordion = (
    releases: readonly ChangelogRelease[],
    currentVer: string | undefined,
    onAfterToggle: () => void,
  ): HTMLDivElement => {
    const acc = el("div", "fui-accordion");
    for (const release of releases) {
      const row = el("div", "fui-acc-row");
      const isOpen = openVersions.has(release.version);
      const panelId = `fui-vacc-${release.version.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

      const trigger = el("button", "fui-acc-trigger");
      trigger.type = "button";
      trigger.setAttribute("aria-expanded", String(isOpen));
      trigger.setAttribute("aria-controls", panelId);
      trigger.appendChild(svgIcon(ICONS.chevronRight, "fui-acc-chevron"));
      trigger.appendChild(el("span", "fui-acc-version", `v${release.version}`));
      if (currentVer && release.version === currentVer) {
        trigger.appendChild(el("span", "fui-current-badge", "Current"));
      }
      if (release.date) {
        trigger.appendChild(el("span", "fui-acc-date", release.date));
      }
      const count = countReleaseChanges(release);
      trigger.appendChild(
        el("span", "fui-acc-count", `${count} ${count === 1 ? "change" : "changes"}`),
      );

      const panel = el("div", "fui-acc-panel");
      panel.id = panelId;
      panel.dataset.open = String(isOpen);
      const inner = el("div", "fui-acc-inner");
      const content = el("div", "fui-acc-content");
      content.appendChild(
        createReleaseBody(release, false, 0, openExternal, opts.icons, opts.resolveIcon),
      );
      inner.appendChild(content);
      panel.appendChild(inner);

      trigger.addEventListener("click", () => {
        if (openVersions.has(release.version)) openVersions.delete(release.version);
        else openVersions.add(release.version);
        const nowOpen = openVersions.has(release.version);
        trigger.setAttribute("aria-expanded", String(nowOpen));
        panel.dataset.open = String(nowOpen);
        onAfterToggle();
      });

      row.append(trigger, panel);
      acc.appendChild(row);
    }
    return acc;
  };

  const render = (restoreSearchSelection?: number | null) => {
    if (opts.reducedMotion) backdrop.dataset.fuiReducedMotion = "true";
    else delete backdrop.dataset.fuiReducedMotion;

    backdrop.innerHTML = "";

    const modal = el("div", "fui-modal");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", titleId);

    // Header
    const head = el("div", "fui-modal-head");
    if (opts.appIcon) {
      const iconWrap = el("span", "fui-modal-icon");
      if (typeof opts.appIcon === "string") iconWrap.innerHTML = opts.appIcon;
      else iconWrap.appendChild(opts.appIcon.cloneNode(true));
      head.appendChild(iconWrap);
    }

    const titles = el("div", "fui-modal-titles");
    const singleRelease = opts.releases.length === 1 ? opts.releases[0] : null;
    let titleText = `What's New in ${opts.appName}`;
    let subtitleText = "";

    if (opts.mode === "history") {
      titleText = `${opts.appName} Changelog`;
      subtitleText = `${opts.releases.length} ${opts.releases.length === 1 ? "release" : "releases"} · Running v${opts.currentVersion}`;
    } else if (opts.mode === "offer" && opts.offer) {
      const map: Record<UpdateOfferState["phase"], string> = {
        available: `Update Available — ${opts.appName}`,
        downloading: `Downloading ${opts.appName} v${opts.offer.targetVersion}…`,
        ready: `Ready to Install v${opts.offer.targetVersion}`,
        portable: "Update Available (Portable)",
        failed: "Update Failed",
      };
      titleText = map[opts.offer.phase];
      const channel = opts.offer.channel ?? "Stable";
      subtitleText = opts.offer.releaseDate
        ? `${channel} · Released ${opts.offer.releaseDate}`
        : channel;
    } else if (singleRelease) {
      subtitleText = singleRelease.date
        ? `Version ${singleRelease.version} · Released ${singleRelease.date}`
        : `Version ${singleRelease.version}`;
    } else if (opts.releases.length > 1) {
      subtitleText = opts.previousVersion
        ? `${opts.releases.length} releases since v${opts.previousVersion}`
        : `${opts.releases.length} releases`;
    }

    const titleEl = el("h2", "fui-modal-title", titleText);
    titleEl.id = titleId;
    titles.appendChild(titleEl);
    if (subtitleText) {
      titles.appendChild(el("p", "fui-modal-subtitle", subtitleText));
    }

    const closeIconBtn = el("button", "fui-btn fui-btn-ghost fui-btn-icon");
    closeIconBtn.type = "button";
    closeIconBtn.setAttribute("aria-label", "Close");
    closeIconBtn.setAttribute("data-tooltip", "Close (Esc)");
    closeIconBtn.appendChild(svgIcon(ICONS.close));
    closeIconBtn.addEventListener("click", () => opts.onClose());

    head.append(titles, closeIconBtn);
    modal.appendChild(head);

    // History toolbar
    const summary = summarizeKinds(opts.releases);
    const filterOptions: (ChangeKind | "all")[] = ["all", ...summary.map((item) => item.kind)];
    if (!filterOptions.includes(historyFilter)) {
      historyFilter = "all";
    }
    const filteredHistory =
      opts.mode === "history" ? filterReleases(opts.releases, historyFilter, historyQuery) : [];
    let toggleAllBtn: HTMLButtonElement | null = null;
    const syncToggleAllLabel = (list: readonly ChangelogRelease[]) => {
      if (!toggleAllBtn) return;
      const allOpen = list.length > 0 && list.every((r) => openVersions.has(r.version));
      toggleAllBtn.innerHTML = "";
      toggleAllBtn.append(
        svgIcon(allOpen ? ICONS.collapseAll : ICONS.expandAll),
        el("span", undefined, allOpen ? "Collapse All" : "Expand All"),
      );
    };

    let searchInputRef: HTMLInputElement | null = null;
    if (opts.mode === "history") {
      const toolbar = el("div", "fui-modal-toolbar");
      const topRow = el("div", "fui-modal-toolbar-row");
      const searchWrap = el("div", "fui-search-wrap");
      searchWrap.appendChild(svgIcon(ICONS.search, "fui-search-icon"));
      const searchInput = el("input", "fui-search-input");
      searchInput.type = "search";
      searchInput.value = historyQuery;
      searchInput.placeholder = "Search Versions or Changes…";
      searchInput.setAttribute("aria-label", "Search Versions or Changes");
      searchInput.addEventListener("input", () => {
        historyQuery = searchInput.value;
        render(searchInput.selectionStart);
      });
      searchInputRef = searchInput;
      searchWrap.appendChild(searchInput);

      toggleAllBtn = el("button", "fui-btn fui-btn-ghost fui-btn-sm");
      toggleAllBtn.type = "button";
      toggleAllBtn.disabled = filteredHistory.length === 0;
      syncToggleAllLabel(filteredHistory);
      toggleAllBtn.addEventListener("click", () => {
        const allOpen =
          filteredHistory.length > 0 && filteredHistory.every((r) => openVersions.has(r.version));
        openVersions.clear();
        if (!allOpen) filteredHistory.forEach((r) => openVersions.add(r.version));
        render();
      });

      topRow.append(searchWrap, toggleAllBtn);

      const filterRow = el("div", "fui-filter-row");
      filterRow.setAttribute("role", "group");
      filterRow.setAttribute("aria-label", "Filter by Category");
      for (const option of filterOptions) {
        const chip = el(
          "button",
          `fui-filter-chip ${option === "all" ? "" : `fui-kind-${option}`}`,
        );
        chip.type = "button";
        chip.setAttribute("aria-pressed", String(historyFilter === option));
        if (option !== "all") {
          chip.appendChild(svgIcon(KIND_ICONS[option], "fui-filter-chip-icon"));
        }
        chip.appendChild(el("span", undefined, option === "all" ? "All" : KIND_LABELS[option]));
        chip.addEventListener("click", () => {
          historyFilter = option;
          render();
        });
        filterRow.appendChild(chip);
      }

      toolbar.append(topRow, filterRow);
      modal.appendChild(toolbar);
    }

    // Body
    const body = el("div", "fui-modal-body");

    if (opts.mode === "post-update") {
      if (opts.previousVersion) {
        body.appendChild(
          createVersionTiles("Previous", opts.previousVersion, "Current", opts.currentVersion),
        );
      }

      if (opts.releases.length === 0) {
        const empty = el("div", "fui-empty");
        empty.append(
          svgIcon(ICONS.history, "fui-empty-icon"),
          el("p", "fui-empty-title", "No Release Notes Yet"),
          el("p", "fui-empty-desc", "This build does not have changelog entries to display."),
        );
        body.appendChild(empty);
      } else if (opts.releases.length > 1) {
        const summaryBar = el("div", "fui-summary-bar fui-rise");
        summaryBar.style.setProperty("--fui-rise-order", "1");
        const pills = el("div", "fui-pill-list");
        for (const item of summarizeKinds(opts.releases)) {
          pills.appendChild(createKindPill(item.kind, item.label, item.count));
        }
        toggleAllBtn = el("button", "fui-btn fui-btn-ghost fui-btn-sm");
        toggleAllBtn.type = "button";
        syncToggleAllLabel(opts.releases);
        toggleAllBtn.addEventListener("click", () => {
          const allOpen = opts.releases.every((r) => openVersions.has(r.version));
          openVersions.clear();
          if (!allOpen) opts.releases.forEach((r) => openVersions.add(r.version));
          render();
        });
        summaryBar.append(pills, toggleAllBtn);
        body.appendChild(summaryBar);

        const accWrap = el("div", "fui-rise");
        accWrap.style.setProperty("--fui-rise-order", "2");
        accWrap.appendChild(
          renderAccordion(opts.releases, opts.currentVersion, () =>
            syncToggleAllLabel(opts.releases),
          ),
        );
        body.appendChild(accWrap);
      } else if (singleRelease) {
        const wrap = opts.previousVersion ? el("div", "fui-divider-top") : el("div");
        wrap.appendChild(
          createReleaseBody(
            singleRelease,
            true,
            opts.previousVersion ? 1 : 0,
            openExternal,
            opts.icons,
            opts.resolveIcon,
          ),
        );
        body.appendChild(wrap);
      }
    } else if (opts.mode === "history") {
      if (filteredHistory.length === 0) {
        const empty = el("div", "fui-empty");
        empty.append(
          svgIcon(ICONS.search, "fui-empty-icon"),
          el("p", "fui-empty-title", "No Matching Releases"),
          el(
            "p",
            "fui-empty-desc",
            "Try another search term or clear your category filter to see all versions.",
          ),
        );
        if (historyFilter !== "all" || historyQuery.trim().length > 0) {
          const clearBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm", "Clear Filters");
          clearBtn.type = "button";
          clearBtn.addEventListener("click", () => {
            historyFilter = "all";
            historyQuery = "";
            render();
          });
          empty.appendChild(clearBtn);
        }
        body.appendChild(empty);
      } else {
        body.appendChild(
          renderAccordion(filteredHistory, opts.currentVersion, () =>
            syncToggleAllLabel(filteredHistory),
          ),
        );
      }
    } else if (opts.mode === "offer" && opts.offer) {
      const offer = opts.offer;
      body.appendChild(
        createVersionTiles("Current", opts.currentVersion, "Next", offer.targetVersion),
      );

      const facts = el("div", "fui-facts fui-rise");
      facts.style.setProperty("--fui-rise-order", "1");
      if (offer.sizeBytes !== undefined && offer.sizeBytes !== null) {
        const sizeFact = el("span", "fui-fact");
        sizeFact.append(svgIcon(ICONS.package), el("span", undefined, formatBytes(offer.sizeBytes)));
        facts.appendChild(sizeFact);
      }
      if (offer.sourceLabel) {
        const srcFact = el("span", "fui-fact");
        srcFact.append(svgIcon(ICONS.globe), el("span", undefined, offer.sourceLabel));
        facts.appendChild(srcFact);
      }
      if (offer.phase === "ready") {
        const verified = el("span", "fui-fact fui-fact--verified");
        verified.append(svgIcon(ICONS.shield), el("span", undefined, "Signature Verified"));
        facts.appendChild(verified);
      }
      body.appendChild(facts);

      if (offer.phase === "downloading") {
        const progWrap = el("div", "fui-progress-wrap fui-rise");
        progWrap.style.setProperty("--fui-rise-order", "2");
        const track = el("div", "fui-progress-track");
        const total = offer.sizeBytes ?? null;
        const received = offer.downloadedBytes ?? 0;
        const hasTotal = total !== null && total > 0;
        const pct = hasTotal ? Math.min(100, Math.round((received / total) * 100)) : null;
        const fill = el(
          "div",
          pct === null ? "fui-progress-fill fui-progress-fill--indeterminate" : "fui-progress-fill",
        );
        if (pct !== null) fill.style.width = `${pct}%`;
        track.appendChild(fill);
        const meta = el("div", "fui-progress-meta");
        meta.append(
          el("span", undefined, "Downloading package…"),
          el(
            "span",
            undefined,
            hasTotal
              ? `${formatBytes(received)} / ${formatBytes(total)} (${pct}%)`
              : formatBytes(received),
          ),
        );
        progWrap.append(track, meta);
        body.appendChild(progWrap);
      }

      if (offer.phase === "failed") {
        const err = el("div", "fui-status-error fui-rise");
        err.setAttribute("role", "alert");
        err.style.setProperty("--fui-rise-order", "2");
        const txt = el("div");
        txt.appendChild(
          el(
            "div",
            undefined,
            offer.errorMessage ?? "Couldn't reach GitHub. Check your connection, then try again.",
          ),
        );
        if (offer.errorDetail) {
          txt.appendChild(el("div", "fui-status-error-detail", offer.errorDetail));
        }
        err.append(svgIcon(ICONS.alertCircle, "fui-status-error-icon"), txt);
        body.appendChild(err);
      }

      if (offer.phase === "portable") {
        body.appendChild(
          el(
            "p",
            "fui-hint",
            "Portable builds cannot replace themselves in place. Download the release archive and swap the files using your build script.",
          ),
        );
      }

      if (singleRelease) {
        const wrap = el("div", "fui-divider-top");
        wrap.appendChild(
          createReleaseBody(singleRelease, true, 3, openExternal, opts.icons, opts.resolveIcon),
        );
        body.appendChild(wrap);
      } else if (opts.releases.length > 1) {
        const wrap = el("div", "fui-divider-top");
        wrap.appendChild(
          renderAccordion(opts.releases, offer.targetVersion, () => undefined),
        );
        body.appendChild(wrap);
      }
    }

    modal.appendChild(body);

    // Footer
    const foot = el("div", "fui-modal-foot");
    const leftGroup = el("div", "fui-modal-foot-group");
    if (opts.repoUrl) {
      const ghBtn = el("button", "fui-btn fui-btn-ghost fui-btn-sm");
      ghBtn.type = "button";
      ghBtn.setAttribute("data-tooltip", `Open ${opts.repoUrl.replace(/\/$/, "")}/releases`);
      ghBtn.append(svgIcon(ICONS.external), el("span", undefined, "View on GitHub"));
      ghBtn.addEventListener("click", () =>
        openExternal(`${opts.repoUrl!.replace(/\/$/, "")}/releases`),
      );
      leftGroup.appendChild(ghBtn);
    }
    if (opts.mode === "post-update" && opts.onOpenHistory) {
      const histBtn = el("button", "fui-btn fui-btn-ghost fui-btn-sm");
      histBtn.type = "button";
      histBtn.setAttribute("data-tooltip", "Browse every past version");
      histBtn.append(svgIcon(ICONS.history), el("span", undefined, "Full Changelog"));
      histBtn.addEventListener("click", () => opts.onOpenHistory?.());
      leftGroup.appendChild(histBtn);
    }

    const rightGroup = el("div", "fui-modal-foot-group");
    if (opts.mode === "offer" && opts.offer) {
      const phase = opts.offer.phase;
      if (phase === "available") {
        const later = el("button", "fui-btn fui-btn-ghost", "Later");
        later.type = "button";
        later.addEventListener("click", () => opts.onClose());
        const install = el("button", "fui-btn fui-btn-primary", "Install & Restart");
        install.type = "button";
        install.addEventListener("click", () => opts.onInstallUpdate?.());
        rightGroup.append(later, install);
      } else if (phase === "downloading") {
        const cancel = el("button", "fui-btn fui-btn-secondary", "Cancel");
        cancel.type = "button";
        cancel.addEventListener("click", () => (opts.onCancelDownload ?? opts.onClose)());
        rightGroup.appendChild(cancel);
      } else if (phase === "ready") {
        const later = el("button", "fui-btn fui-btn-ghost", "Later");
        later.type = "button";
        later.addEventListener("click", () => opts.onClose());
        const restart = el("button", "fui-btn fui-btn-primary", "Restart & Install");
        restart.type = "button";
        restart.addEventListener("click", () => opts.onInstallUpdate?.());
        rightGroup.append(later, restart);
      } else if (phase === "portable") {
        const later = el("button", "fui-btn fui-btn-ghost", "Later");
        later.type = "button";
        later.addEventListener("click", () => opts.onClose());
        const dl = el("button", "fui-btn fui-btn-primary");
        dl.type = "button";
        dl.setAttribute("data-tooltip", "Opens the GitHub release asset page");
        dl.append(svgIcon(ICONS.external), el("span", undefined, "Download Release"));
        dl.addEventListener("click", () => {
          if (opts.repoUrl && opts.offer) {
            openExternal(`${opts.repoUrl.replace(/\/$/, "")}/releases/tag/v${opts.offer.targetVersion}`);
          } else {
            opts.onInstallUpdate?.();
          }
        });
        rightGroup.append(later, dl);
      } else {
        const close = el("button", "fui-btn fui-btn-ghost", "Close");
        close.type = "button";
        close.addEventListener("click", () => opts.onClose());
        const retry = el("button", "fui-btn fui-btn-primary", "Retry");
        retry.type = "button";
        retry.addEventListener("click", () => (opts.onRetryUpdate ?? opts.onInstallUpdate)?.());
        rightGroup.append(close, retry);
      }
    } else {
      const close = el("button", "fui-btn fui-btn-primary", "Close");
      close.type = "button";
      close.addEventListener("click", () => opts.onClose());
      rightGroup.appendChild(close);
    }

    foot.append(leftGroup, rightGroup);
    modal.appendChild(foot);
    backdrop.appendChild(modal);

    if (searchInputRef && restoreSearchSelection !== undefined) {
      searchInputRef.focus();
      if (restoreSearchSelection !== null) {
        searchInputRef.setSelectionRange(restoreSearchSelection, restoreSearchSelection);
      }
    }
  };

  render();

  return {
    element: backdrop,
    update(next) {
      opts = { ...opts, ...next };
      render();
    },
    destroy() {
      document.removeEventListener("keydown", onKeyDown);
      detachTooltips?.();
      backdrop.remove();
    },
  };
}

export function mountWhatsNewModal(
  container: HTMLElement,
  options: VanillaWhatsNewOptions,
): VanillaWhatsNewHandle {
  const handle = createWhatsNewModal(options);
  container.appendChild(handle.element);
  return handle;
}

export interface VanillaAboutUpdaterOptions {
  snapshot: UpdaterSnapshot;
  idleActivityDetail?: string;
  onCheckNow: () => void;
  onViewUpdate: () => void;
  onDownloadAndInstall: () => void;
  onCancelDownload: () => void;
  onRestartToUpdate: () => void;
  onRetry: () => void;
  onOpenReleasePage?: () => void;
  onSwitchToPortable?: () => void | Promise<void>;
  onRepairInstallation?: () => void | Promise<void>;
  onChangeMode: (mode: UpdateMode) => void;
}

export interface VanillaAboutRowOptions {
  appName: string;
  appIcon?: string | Node;
  version: string;
  hasUnseen?: boolean;
  autoOpen: boolean;
  onOpenWhatsNew: () => void;
  onToggleAutoOpen: (nextValue: boolean) => void;
  updater?: VanillaAboutUpdaterOptions;
}

function createVanillaHeaderStatus(updater: VanillaAboutUpdaterOptions): HTMLDivElement {
  const { snapshot } = updater;
  const target = snapshot.targetVersion ? `v${snapshot.targetVersion.replace(/^v/i, "")}` : "";

  if (snapshot.copyKind === "orphanedInstall") {
    if (snapshot.phase === "checking") {
      const row = el("div", "fui-about-status");
      row.setAttribute("role", "status");
      row.append(
        svgIcon(ICONS.loader, "fui-about-status-icon fui-spin"),
        el("span", undefined, "Checking GitHub Releases…"),
      );
      return row;
    }
    if (snapshot.phase === "downloading" || snapshot.phase === "applying") {
      const row = el("div", "fui-about-status");
      row.setAttribute("role", "status");
      row.append(
        svgIcon(ICONS.loader, "fui-about-status-icon fui-spin"),
        el(
          "span",
          undefined,
          snapshot.phase === "applying" ? `Applying ${target}…` : `Downloading ${target}…`,
        ),
      );
      return row;
    }
    const row = el("div", "fui-about-status fui-about-status--warn");
    row.setAttribute("role", "status");
    row.append(
      svgIcon(ICONS.warning, "fui-about-status-icon"),
      el("span", undefined, "Windows registration missing"),
    );
    return row;
  }

  if (!snapshot.canSelfUpdate) {
    const row = el("div", "fui-about-status fui-about-status--warn");
    row.setAttribute("role", "status");
    row.append(
      svgIcon(ICONS.warning, "fui-about-status-icon"),
      el("span", undefined, "Read-only copy"),
    );
    return row;
  }

  if (snapshot.phase === "checking") {
    const row = el("div", "fui-about-status");
    row.setAttribute("role", "status");
    row.append(
      svgIcon(ICONS.loader, "fui-about-status-icon fui-spin"),
      el("span", undefined, "Checking GitHub Releases…"),
    );
    return row;
  }

  if (snapshot.phase === "upToDate") {
    const relTime = formatRelativeCheckTime(snapshot.lastCheckedAt);
    const row = el("div", "fui-about-status fui-about-status--ok");
    row.setAttribute("role", "status");
    row.append(
      svgIcon(ICONS.check, "fui-about-status-icon"),
      el(
        "span",
        "fui-tabular",
        relTime ? `Up to date (checked ${relTime.toLowerCase()})` : "Up to date",
      ),
    );
    return row;
  }

  if (snapshot.phase === "available") {
    const row = el("div", "fui-about-status fui-about-status--avail");
    row.setAttribute("role", "status");
    row.append(
      svgIcon(ICONS.arrowUpCircle, "fui-about-status-icon"),
      el("span", "fui-tabular", `${target} available`),
    );
    return row;
  }

  if (snapshot.phase === "downloading" || snapshot.phase === "applying") {
    const pct =
      snapshot.phase === "applying"
        ? null
        : getDownloadPercent(snapshot.downloadedBytes, snapshot.sizeBytes);
    const row = el("div", "fui-about-status");
    row.setAttribute("role", "status");
    row.append(
      svgIcon(ICONS.loader, "fui-about-status-icon fui-spin"),
      el(
        "span",
        "fui-tabular",
        snapshot.phase === "applying"
          ? `Applying ${target}…`
          : pct !== null
            ? `Downloading ${target}… ${pct}%`
            : `Downloading ${target}…`,
      ),
    );
    return row;
  }

  if (snapshot.phase === "ready") {
    const row = el("div", "fui-about-status fui-about-status--ok");
    row.setAttribute("role", "status");
    row.append(
      svgIcon(ICONS.check, "fui-about-status-icon"),
      el("span", "fui-tabular", `${target} ready to install`),
    );
    return row;
  }

  const row = el("div", "fui-about-status fui-about-status--err");
  row.setAttribute("role", "status");
  row.append(
    svgIcon(ICONS.warning, "fui-about-status-icon"),
    el("span", undefined, "Update failed"),
  );
  return row;
}

function createVanillaUpdateBanner(
  updater: VanillaAboutUpdaterOptions,
  appName: string,
): HTMLDivElement | null {
  const { snapshot } = updater;
  const target = snapshot.targetVersion ? `v${snapshot.targetVersion.replace(/^v/i, "")}` : "";
  const effective = effectiveUpdateMode(snapshot.mode, snapshot.canSelfUpdate);

  if (
    (snapshot.phase === "checking" || snapshot.phase === "upToDate") &&
    snapshot.copyKind !== "orphanedInstall" &&
    snapshot.canSelfUpdate
  ) {
    return null;
  }

  if (snapshot.copyKind === "orphanedInstall") {
    if (
      snapshot.phase !== "checking" &&
      snapshot.phase !== "downloading" &&
      snapshot.phase !== "applying" &&
      snapshot.phase !== "failed"
    ) {
      const banner = el("div", "fui-update-banner fui-update-banner--readonly");
      banner.setAttribute("role", "status");
      const copy = el("div", "fui-update-banner-copy");
      copy.appendChild(
        el("div", "fui-update-banner-title", "Installation registration is missing."),
      );
      copy.appendChild(
        el(
          "div",
          "fui-update-banner-detail",
          snapshot.blockedReason ??
            "This folder has an uninstaller, but Windows no longer lists it as installed (for example after reinstalling Windows or moving the folder).",
        ),
      );
      const actions = el("div", "fui-update-banner-actions");
      if (updater.onSwitchToPortable) {
        const switchBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm", "Switch to Portable");
        switchBtn.type = "button";
        switchBtn.setAttribute("data-tooltip", "Updates this folder in place without reinstalling");
        switchBtn.addEventListener("click", () => void updater.onSwitchToPortable?.());
        actions.appendChild(switchBtn);
      }
      if (updater.onRepairInstallation) {
        const repairBtn = el("button", "fui-btn fui-btn-primary fui-btn-sm", "Repair Install");
        repairBtn.type = "button";
        repairBtn.setAttribute(
          "data-tooltip",
          "Downloads and opens the verified installer so Windows re-registers this app",
        );
        repairBtn.addEventListener("click", () => void updater.onRepairInstallation?.());
        actions.appendChild(repairBtn);
      }
      banner.append(svgIcon(ICONS.warning, "fui-update-banner-icon"), copy, actions);
      return banner;
    }
  } else if (!snapshot.canSelfUpdate) {
    const banner = el("div", "fui-update-banner fui-update-banner--readonly");
    banner.setAttribute("role", "status");
    const copy = el("div", "fui-update-banner-copy");
    copy.appendChild(el("div", "fui-update-banner-title", "Self-update is unavailable for this copy."));
    if (snapshot.blockedReason) {
      copy.appendChild(el("div", "fui-update-banner-detail", snapshot.blockedReason));
    }
    banner.append(svgIcon(ICONS.warning, "fui-update-banner-icon"), copy);
    if (snapshot.phase === "available" && updater.onOpenReleasePage) {
      const releaseBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm", "Release Page");
      releaseBtn.type = "button";
      releaseBtn.setAttribute("data-tooltip", "Opens the GitHub release page");
      releaseBtn.addEventListener("click", () => updater.onOpenReleasePage?.());
      banner.appendChild(releaseBtn);
    }
    return banner;
  }

  if (snapshot.phase === "checking") {
    const banner = el("div", "fui-update-banner fui-update-banner--quiet");
    banner.setAttribute("role", "status");
    banner.append(
      svgIcon(ICONS.loader, "fui-update-banner-icon fui-spin"),
      el("span", "fui-update-banner-detail", "Checking GitHub Releases…"),
    );
    return banner;
  }

  if (snapshot.phase === "upToDate") {
    const banner = el("div", "fui-update-banner fui-update-banner--quiet");
    banner.setAttribute("role", "status");
    banner.append(
      svgIcon(ICONS.check, "fui-update-banner-icon fui-update-banner-icon--ok"),
      el(
        "span",
        "fui-update-banner-detail fui-tabular",
        `${appName} v${snapshot.currentVersion.replace(/^v/i, "")} is up to date.`,
      ),
    );
    const relTime = formatRelativeCheckTime(snapshot.lastCheckedAt);
    if (relTime) banner.appendChild(el("span", "fui-update-banner-meta fui-tabular", `Checked ${relTime}`));
    return banner;
  }

  if (snapshot.phase === "available") {
    const banner = el("div", "fui-update-banner fui-update-banner--available");
    banner.setAttribute("role", "status");
    const copy = el("div", "fui-update-banner-copy");
    copy.appendChild(el("div", "fui-update-banner-title fui-tabular", `${appName} ${target} is available`));
    const metaParts: string[] = [];
    if (snapshot.sizeBytes && snapshot.sizeBytes > 0) metaParts.push(formatBytes(snapshot.sizeBytes));
    if (snapshot.sourceLabel) metaParts.push(snapshot.sourceLabel);
    if (metaParts.length > 0) {
      copy.appendChild(el("div", "fui-update-banner-detail fui-tabular", metaParts.join(" · ")));
    }
    const actions = el("div", "fui-update-banner-actions");
    const viewBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm", "View Update");
    viewBtn.type = "button";
    viewBtn.setAttribute("data-tooltip", "Open release notes before updating");
    viewBtn.addEventListener("click", () => updater.onViewUpdate());
    const dlBtn = el("button", "fui-btn fui-btn-primary fui-btn-sm", "Download & Install");
    dlBtn.type = "button";
    dlBtn.addEventListener("click", () => updater.onDownloadAndInstall());
    actions.append(viewBtn, dlBtn);
    banner.append(svgIcon(ICONS.arrowUpCircle, "fui-update-banner-icon"), copy, actions);
    return banner;
  }

  if (snapshot.phase === "downloading" || snapshot.phase === "applying") {
    const banner = el("div", "fui-update-banner fui-update-banner--downloading");
    banner.setAttribute("role", "status");
    const pct =
      snapshot.phase === "applying"
        ? null
        : getDownloadPercent(snapshot.downloadedBytes, snapshot.sizeBytes);
    const metaText =
      snapshot.phase === "applying"
        ? `Applying ${target}…`
        : snapshot.sizeBytes && snapshot.sizeBytes > 0
          ? `${formatBytes(snapshot.downloadedBytes)} / ${formatBytes(snapshot.sizeBytes)} (${pct ?? 0}%)`
          : formatBytes(snapshot.downloadedBytes);
    const head = el("div", "fui-update-banner-progress-head");
    const title = el("span", "fui-update-banner-title fui-tabular");
    title.append(
      svgIcon(ICONS.loader, "fui-spin"),
      el("span", undefined, snapshot.phase === "applying" ? `Applying ${target}…` : `Downloading ${target}…`),
    );
    const actions = el("div", "fui-update-banner-actions");
    actions.appendChild(el("span", "fui-update-banner-detail fui-tabular", metaText));
    if (snapshot.phase === "downloading") {
      const cancelBtn = el("button", "fui-btn fui-btn-ghost fui-btn-sm", "Cancel");
      cancelBtn.type = "button";
      cancelBtn.addEventListener("click", () => updater.onCancelDownload());
      actions.appendChild(cancelBtn);
    }
    head.append(title, actions);
    const track = el("div", "fui-progress-track");
    const fill = el("div", pct === null ? "fui-progress-fill fui-progress-fill--indeterminate" : "fui-progress-fill");
    if (pct !== null) fill.style.width = `${pct}%`;
    track.appendChild(fill);
    banner.append(head, track);
    return banner;
  }

  if (snapshot.phase === "ready") {
    const banner = el("div", "fui-update-banner fui-update-banner--ready");
    banner.setAttribute("role", "status");
    const copy = el("div", "fui-update-banner-copy");
    copy.appendChild(el("div", "fui-update-banner-title fui-tabular", `${target} verified and ready`));
    const suffix =
      effective === "auto"
        ? `, or quietly after ${formatIdleDuration(snapshot.idleTimeoutSecs)} unfocused.`
        : ".";
    copy.appendChild(el("div", "fui-update-banner-detail", `Will install on next launch${suffix}`));
    const restartBtn = el("button", "fui-btn fui-btn-primary fui-btn-sm", "Restart to Update");
    restartBtn.type = "button";
    restartBtn.addEventListener("click", () => updater.onRestartToUpdate());
    banner.append(svgIcon(ICONS.check, "fui-update-banner-icon"), copy, restartBtn);
    return banner;
  }

  const banner = el("div", "fui-update-banner fui-update-banner--failed");
  banner.setAttribute("role", "alert");
  const copy = el("div", "fui-update-banner-copy");
  copy.appendChild(
    el(
      "div",
      "fui-update-banner-title",
      snapshot.errorMessage ?? `Couldn't install ${target}. Kept v${snapshot.currentVersion}.`,
    ),
  );
  if (snapshot.errorDetail) {
    copy.appendChild(el("div", "fui-update-banner-detail fui-mono", snapshot.errorDetail));
  }
  const actions = el("div", "fui-update-banner-actions");
  if (snapshot.copyKind === "orphanedInstall" && updater.onSwitchToPortable) {
    const switchBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm", "Switch to Portable");
    switchBtn.type = "button";
    switchBtn.setAttribute("data-tooltip", "Updates this folder in place without reinstalling");
    switchBtn.addEventListener("click", () => void updater.onSwitchToPortable?.());
    actions.appendChild(switchBtn);
  }
  const retryBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm", "Retry");
  retryBtn.type = "button";
  retryBtn.addEventListener("click", () => {
    if (snapshot.copyKind === "orphanedInstall" && updater.onRepairInstallation) {
      void updater.onRepairInstallation();
    } else {
      updater.onRetry();
    }
  });
  actions.appendChild(retryBtn);
  banner.append(svgIcon(ICONS.warning, "fui-update-banner-icon"), copy, actions);
  return banner;
}

export function createWhatsNewAboutRow(opts: VanillaAboutRowOptions): HTMLDivElement {
  const card = el("div", "fui-about-card");
  const top = el("div", "fui-about-top");

  if (opts.appIcon) {
    const iconWrap = el("span", "fui-modal-icon");
    if (typeof opts.appIcon === "string") iconWrap.innerHTML = opts.appIcon;
    else iconWrap.appendChild(opts.appIcon.cloneNode(true));
    top.appendChild(iconWrap);
  }

  const info = el("div", "fui-about-info");
  const nameRow = el("div", "fui-about-name-row");
  const displayVersion =
    opts.version.startsWith("v") || opts.version.startsWith("V")
      ? opts.version
      : `v${opts.version}`;
  nameRow.append(
    el("span", "fui-about-name", opts.appName),
    el("span", "fui-about-badge fui-about-version-pill fui-mono", displayVersion),
  );
  if (opts.updater) {
    const copyKind = opts.updater.snapshot.copyKind;
    const isOrphaned = copyKind === "orphanedInstall";
    const badgeTone = !opts.updater.snapshot.canSelfUpdate ? "readonly" : copyKind;
    const badgeLabel = isOrphaned
      ? COPY_KIND_LABELS.orphanedInstall
      : !opts.updater.snapshot.canSelfUpdate
        ? "Read-Only"
        : COPY_KIND_LABELS[copyKind];
    nameRow.appendChild(el("span", `fui-about-badge fui-about-badge--${badgeTone}`, badgeLabel));
  }
  info.appendChild(nameRow);
  if (opts.updater) {
    info.appendChild(createVanillaHeaderStatus(opts.updater));
  }

  const headerActions = el("div", "fui-about-header-actions");
  const btnWrap = el("span", "fui-btn-wrap");
  const btn = el("button", "fui-btn fui-btn-secondary fui-btn-sm");
  btn.type = "button";
  btn.setAttribute("data-tooltip", `Open ${opts.appName} What's New`);
  btn.append(svgIcon(ICONS.sparkles), el("span", undefined, "What's New"));
  btn.addEventListener("click", () => opts.onOpenWhatsNew());
  btnWrap.appendChild(btn);
  if (opts.hasUnseen) {
    const dot = el("span", "fui-unseen-dot");
    dot.setAttribute("aria-label", "Unseen updates");
    btnWrap.appendChild(dot);
  }
  headerActions.appendChild(btnWrap);

  if (opts.updater) {
    const isChecking = opts.updater.snapshot.phase === "checking";
    const isBusy =
      opts.updater.snapshot.phase === "downloading" || opts.updater.snapshot.phase === "applying";
    const checkBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm");
    checkBtn.type = "button";
    checkBtn.disabled = isChecking || isBusy;
    checkBtn.append(
      svgIcon(isChecking ? ICONS.loader : ICONS.refreshCw, isChecking ? "fui-spin" : undefined),
      el("span", undefined, isChecking ? "Checking…" : "Check Now"),
    );
    checkBtn.addEventListener("click", () => opts.updater?.onCheckNow());
    headerActions.appendChild(checkBtn);
  }

  top.append(info, headerActions);
  card.appendChild(top);

  if (opts.updater) {
    const banner = createVanillaUpdateBanner(opts.updater, opts.appName);
    if (banner) card.appendChild(banner);
  }

  const toggleRow = el("div", "fui-about-toggle-row");
  const textWrap = el("div");
  textWrap.append(
    el("div", "fui-about-toggle-title", "Show What's New After Updating"),
    el(
      "div",
      "fui-about-toggle-desc",
      opts.updater
        ? "When off, shows a quiet toast instead. Background updates wait until you return to the window."
        : "When off, shows a quiet toast instead of opening the modal.",
    ),
  );

  let autoOpen = opts.autoOpen;
  const sw = el("button", "fui-switch");
  sw.type = "button";
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-checked", String(autoOpen));
  sw.setAttribute("aria-label", "Show What's New After Updating");
  sw.appendChild(el("span", "fui-switch-thumb"));
  sw.addEventListener("click", () => {
    autoOpen = !autoOpen;
    sw.setAttribute("aria-checked", String(autoOpen));
    opts.onToggleAutoOpen(autoOpen);
  });

  toggleRow.append(textWrap, sw);
  card.appendChild(toggleRow);

  if (opts.updater) {
    const updater = opts.updater;
    const activeMode = effectiveUpdateMode(updater.snapshot.mode, updater.snapshot.canSelfUpdate);
    const segRow = el("div", "fui-about-seg-row");
    segRow.appendChild(el("div", "fui-about-toggle-title", "Automatic Updates"));
    const group = el("div", "fui-seg");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", "Automatic Updates");
    for (const modeOption of UPDATE_MODE_ORDER) {
      const disabled =
        !updater.snapshot.canSelfUpdate &&
        (modeOption === "download" || modeOption === "auto");
      const cell = el("span", "fui-seg-cell");
      if (disabled) {
        cell.setAttribute("data-tooltip", "Unavailable because this copy's folder is not writable.");
      }
      const radio = el("button", "fui-seg-btn", UPDATE_MODE_LABELS[modeOption]);
      radio.type = "button";
      radio.setAttribute("role", "radio");
      radio.setAttribute("aria-checked", String(activeMode === modeOption));
      radio.disabled = disabled;
      radio.addEventListener("click", () => updater.onChangeMode(modeOption));
      cell.appendChild(radio);
      group.appendChild(cell);
    }
    segRow.append(
      group,
      el(
        "div",
        "fui-about-toggle-desc",
        describeUpdateMode(
          activeMode,
          updater.idleActivityDetail,
          updater.snapshot.idleTimeoutSecs,
        ),
      ),
    );
    card.appendChild(segRow);
  }

  return card;
}

export const createWhatsNewAboutCard = createWhatsNewAboutRow;

export interface VanillaFallbackToastOptions {
  currentVersion: string;
  previousVersion?: string | null;
  onOpenWhatsNew: () => void;
  onDismiss: () => void;
}

export function createWhatsNewFallbackToast(opts: VanillaFallbackToastOptions): HTMLDivElement {
  const toast = el("div", "fui-toast");
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");

  const body = el("div", "fui-toast-body");
  body.append(
    el("div", "fui-toast-title fui-tabular", `Updated to v${opts.currentVersion}`),
    el(
      "div",
      "fui-toast-desc",
      opts.previousVersion
        ? `See what changed since v${opts.previousVersion}.`
        : "See what changed in this version.",
    ),
  );
  const actions = el("div", "fui-toast-actions");
  const openBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm", "What's New");
  openBtn.type = "button";
  openBtn.addEventListener("click", () => opts.onOpenWhatsNew());
  actions.appendChild(openBtn);
  body.appendChild(actions);

  const dismissBtn = el("button", "fui-btn fui-btn-ghost fui-btn-icon");
  dismissBtn.type = "button";
  dismissBtn.setAttribute("aria-label", "Dismiss");
  dismissBtn.setAttribute("data-tooltip", "Dismiss");
  dismissBtn.appendChild(svgIcon(ICONS.close));
  dismissBtn.addEventListener("click", () => opts.onDismiss());

  toast.append(svgIcon(ICONS.checkCircle, "fui-toast-icon"), body, dismissBtn);
  return toast;
}
