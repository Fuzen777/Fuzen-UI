import { ICONS } from "../core/icons.js";
import { getDownloadPercent, type UpdaterSnapshot } from "../core/updater.js";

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
  const span = el("span", className ? `fui-icon ${className}` : "fui-icon");
  span.innerHTML = svg;
  return span;
}

export interface VanillaTitleBarUpdateOptions {
  snapshot: UpdaterSnapshot | null;
  onClick: () => void;
}

export interface VanillaTitleBarUpdateHandle {
  element: HTMLElement;
  update: (snapshot: UpdaterSnapshot | null) => void;
  destroy: () => void;
}

/**
 * Opt-in vanilla Title Bar update indicator (Option B — Minimal Icon + Dot).
 */
export function createTitleBarUpdateButton(
  options: VanillaTitleBarUpdateOptions,
): VanillaTitleBarUpdateHandle {
  const host = el("span", "fui-titlebar-update-host");
  let current = options.snapshot;

  const render = () => {
    host.textContent = "";
    if (!current || current.phase === "upToDate" || current.phase === "checking") {
      host.hidden = true;
      return;
    }
    host.hidden = false;
    const versionLabel = current.targetVersion
      ? `v${current.targetVersion.replace(/^v/i, "")}`
      : "Update";

    const btn = el("button", "fui-titlebar-update");
    btn.type = "button";
    btn.addEventListener("click", () => options.onClick());

    if (current.phase === "available") {
      btn.classList.add("fui-titlebar-update--icon");
      btn.setAttribute("aria-label", `Update ${versionLabel} available`);
      btn.setAttribute("data-tooltip", `${versionLabel} available — click to view`);
      btn.append(svgIcon(ICONS.download), el("span", "fui-titlebar-update-dot"));
    } else if (current.phase === "downloading" || current.phase === "applying") {
      const pct =
        current.phase === "applying"
          ? null
          : getDownloadPercent(current.downloadedBytes, current.sizeBytes);
      const label = current.phase === "applying" ? "Updating…" : pct !== null ? `${pct}%` : "…";
      const tip =
        current.phase === "applying"
          ? `Applying ${versionLabel}…`
          : pct !== null
            ? `Downloading ${versionLabel} (${pct}%)`
            : `Downloading ${versionLabel}…`;
      btn.classList.add("fui-titlebar-update--downloading", "fui-tabular");
      btn.setAttribute("aria-label", tip);
      btn.setAttribute("data-tooltip", tip);
      btn.append(svgIcon(ICONS.loader, "fui-spin"), el("span", undefined, label));
    } else if (current.phase === "ready") {
      btn.classList.add("fui-titlebar-update--ready");
      btn.setAttribute("data-tooltip", `${versionLabel} is verified and ready — click to restart`);
      btn.append(svgIcon(ICONS.refreshCw), el("span", undefined, "Restart"));
    } else {
      btn.classList.add("fui-titlebar-update--failed");
      btn.setAttribute("aria-label", "Update failed");
      btn.setAttribute("data-tooltip", `Update to ${versionLabel} failed — click to retry`);
      btn.appendChild(svgIcon(ICONS.warning));
    }

    host.appendChild(btn);
  };

  render();

  return {
    element: host,
    update(snapshot) {
      current = snapshot;
      render();
    },
    destroy() {
      host.remove();
    },
  };
}
