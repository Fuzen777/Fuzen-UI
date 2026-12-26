import type { DataLocationState } from "../core/dataLocation.js";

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

export interface VanillaDataLocationOptions {
  state: DataLocationState;
  title?: string;
  busy?: boolean;
  error?: string | null;
  onMoveData: (toLocal: boolean) => void | Promise<void>;
  onOpenFolder?: () => void;
  openFolderLabel?: string;
  onRequestConfirm?: (toLocal: boolean, targetFolder: string) => Promise<boolean>;
  className?: string;
}

export interface VanillaDataLocationHandle {
  element: HTMLDivElement;
  update: (next: Partial<VanillaDataLocationOptions>) => void;
  destroy: () => void;
}

/** Compact Option B vanilla DOM Settings row with zero-jump inline confirmation. */
export function createDataLocationRow(
  initial: VanillaDataLocationOptions,
): VanillaDataLocationHandle {
  let opts: VanillaDataLocationOptions = { ...initial };
  let confirmOpen = false;
  const headingId = `fui-data-loc-${Math.random().toString(36).slice(2, 9)}`;
  const root = el("div", "fui-data-loc-card");

  const render = () => {
    const isLocal = opts.state.dataLocation === "local";
    const readOnly = !opts.state.canUseLocalData && !isLocal;
    const disabled = Boolean(opts.busy) || readOnly;
    const nextToLocal = !isLocal;
    const confirming = confirmOpen && !opts.onRequestConfirm && !readOnly;

    root.className = [
      "fui-data-loc-card",
      confirming ? "fui-data-loc-card--confirming" : "",
      opts.className ?? "",
    ]
      .filter(Boolean)
      .join(" ");
    root.innerHTML = "";

    const row = el("div", "fui-data-loc-row");
    const copy = el("div", "fui-data-loc-copy");

    const heading = el(
      "div",
      "fui-about-toggle-title",
      confirming ? "Restart to Move Data?" : (opts.title ?? "Keep Data Beside App"),
    );
    heading.id = headingId;

    const desc = el("div", "fui-about-toggle-desc");
    if (confirming) {
      desc.append(
        document.createTextNode("Moves to "),
        el("span", "fui-data-loc-path-inline fui-mono", opts.state.otherDataFolder),
      );
    } else {
      desc.append(
        document.createTextNode("Current: "),
        el("span", "fui-data-loc-path-inline fui-mono", opts.state.dataFolder),
      );
    }
    copy.append(heading, desc);

    if (readOnly) {
      copy.appendChild(
        el(
          "div",
          "fui-data-loc-warning",
          opts.state.readOnlyReason ??
            "App folder is not writable, so data must stay in Windows AppData.",
        ),
      );
    }
    if (opts.error) {
      const err = el("div", "fui-data-loc-error", opts.error);
      err.setAttribute("role", "alert");
      copy.appendChild(err);
    }

    const actions = el("div", "fui-data-loc-actions");
    if (confirming) {
      const cancelBtn = el("button", "fui-btn fui-btn-ghost fui-btn-sm", "Cancel");
      cancelBtn.type = "button";
      cancelBtn.addEventListener("click", () => {
        confirmOpen = false;
        render();
      });
      const moveBtn = el("button", "fui-btn fui-btn-primary fui-btn-sm", "Restart & Move");
      moveBtn.type = "button";
      moveBtn.disabled = Boolean(opts.busy);
      moveBtn.addEventListener("click", () => {
        confirmOpen = false;
        render();
        void opts.onMoveData(nextToLocal);
      });
      actions.append(cancelBtn, moveBtn);
    } else {
      if (opts.onOpenFolder) {
        const openBtn = el(
          "button",
          "fui-btn fui-btn-secondary fui-btn-sm",
          opts.openFolderLabel ?? "Open Folder",
        );
        openBtn.type = "button";
        openBtn.addEventListener("click", () => opts.onOpenFolder?.());
        actions.appendChild(openBtn);
      }

      const sw = el("button", "fui-switch");
      sw.type = "button";
      sw.setAttribute("role", "switch");
      sw.setAttribute("aria-checked", String(isLocal));
      sw.setAttribute("aria-labelledby", headingId);
      sw.disabled = disabled;
      sw.appendChild(el("span", "fui-switch-thumb"));
      sw.addEventListener("click", () => {
        if (disabled) return;
        if (opts.onRequestConfirm) {
          void opts.onRequestConfirm(nextToLocal, opts.state.otherDataFolder).then((confirmed) => {
            if (confirmed) void opts.onMoveData(nextToLocal);
          });
          return;
        }
        confirmOpen = true;
        render();
      });

      if (readOnly) {
        const wrap = el("span", "fui-data-loc-switch-wrap");
        wrap.setAttribute(
          "data-tooltip",
          opts.state.readOnlyReason ?? "App folder is not writable",
        );
        wrap.appendChild(sw);
        actions.appendChild(wrap);
      } else {
        actions.appendChild(sw);
      }
    }

    row.append(copy, actions);
    root.appendChild(row);
  };

  render();

  return {
    element: root,
    update(next) {
      opts = { ...opts, ...next };
      render();
    },
    destroy() {
      root.remove();
    },
  };
}
