import {
  describeDataLocation,
  describeDataMovePrompt,
  type DataLocationState,
} from "../core/dataLocation.js";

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
  onRequestConfirm?: (toLocal: boolean, targetFolder: string) => Promise<boolean>;
  className?: string;
}

export interface VanillaDataLocationHandle {
  element: HTMLDivElement;
  update: (next: Partial<VanillaDataLocationOptions>) => void;
  destroy: () => void;
}

/** Standalone Option A vanilla DOM Settings row for switching data between AppData and `<appRoot>\\data\\`. */
export function createDataLocationRow(
  initial: VanillaDataLocationOptions,
): VanillaDataLocationHandle {
  let opts: VanillaDataLocationOptions = { ...initial };
  let confirmOpen = false;
  const headingId = `fui-data-loc-${Math.random().toString(36).slice(2, 9)}`;
  const root = el("div", "fui-data-loc-card");

  const render = () => {
    root.className = opts.className ? `fui-data-loc-card ${opts.className}` : "fui-data-loc-card";
    root.innerHTML = "";

    const isLocal = opts.state.dataLocation === "local";
    const readOnly = !opts.state.canUseLocalData && !isLocal;
    const disabled = Boolean(opts.busy) || readOnly;
    const nextToLocal = !isLocal;

    const row = el("div", "fui-data-loc-row");
    const copy = el("div", "fui-data-loc-copy");

    const heading = el("div", "fui-about-toggle-title", opts.title ?? "Keep Data Beside App");
    heading.id = headingId;
    copy.append(
      heading,
      el("div", "fui-about-toggle-desc", describeDataLocation(opts.state)),
      el("span", "fui-data-loc-path fui-mono", opts.state.dataFolder),
    );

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
      confirmOpen = !confirmOpen;
      render();
    });

    row.appendChild(copy);
    if (readOnly) {
      const wrap = el("span", "fui-data-loc-switch-wrap");
      wrap.setAttribute(
        "data-tooltip",
        opts.state.readOnlyReason ?? "App folder is not writable",
      );
      wrap.appendChild(sw);
      row.appendChild(wrap);
    } else {
      row.appendChild(sw);
    }

    root.appendChild(row);

    if (confirmOpen && !opts.onRequestConfirm) {
      const confirmBox = el("div", "fui-data-loc-confirm");
      confirmBox.append(
        el("div", "fui-data-loc-confirm-title", "Restart to Move Data?"),
        el("div", "fui-about-toggle-desc", describeDataMovePrompt(nextToLocal)),
        el("span", "fui-data-loc-path fui-mono", opts.state.otherDataFolder),
      );
      const actions = el("div", "fui-data-loc-confirm-actions");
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
      confirmBox.appendChild(actions);
      root.appendChild(confirmBox);
    }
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
