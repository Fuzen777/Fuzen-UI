import { useId, useState } from "react";
import type { DataLocationState } from "../core/dataLocation.js";

export interface DataLocationRowProps {
  state: DataLocationState;
  title?: string;
  busy?: boolean;
  error?: string | null;
  onMoveData: (toLocal: boolean) => void | Promise<void>;
  /** Optional button action rendered beside the toggle (for example opening the active data folder). */
  onOpenFolder?: () => void;
  openFolderLabel?: string;
  /** Optional custom confirmation callback; when omitted, Option B zero-jump inline confirm is used. */
  onRequestConfirm?: (toLocal: boolean, targetFolder: string) => Promise<boolean>;
  className?: string;
}

/** Compact Option B Settings row with zero-jump inline confirmation for switching data location. */
export function DataLocationRow({
  state,
  title = "Keep Data Beside App",
  busy = false,
  error = null,
  onMoveData,
  onOpenFolder,
  openFolderLabel = "Open Folder",
  onRequestConfirm,
  className,
}: DataLocationRowProps) {
  const headingId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isLocal = state.dataLocation === "local";
  const readOnly = !state.canUseLocalData && !isLocal;
  const disabled = busy || readOnly;
  const nextToLocal = !isLocal;
  const confirming = confirmOpen && !onRequestConfirm && !readOnly;

  const rootClass = [
    "fui-data-loc-card",
    confirming ? "fui-data-loc-card--confirming" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const tooltipText = readOnly
    ? (state.readOnlyReason ?? "App folder is not writable")
    : undefined;

  const handleToggle = () => {
    if (disabled) return;
    if (onRequestConfirm) {
      void onRequestConfirm(nextToLocal, state.otherDataFolder).then((confirmed) => {
        if (confirmed) void onMoveData(nextToLocal);
      });
      return;
    }
    setConfirmOpen(true);
  };

  const switchBtn = (
    <button
      type="button"
      role="switch"
      aria-checked={isLocal}
      aria-labelledby={headingId}
      disabled={disabled}
      className="fui-switch"
      onClick={handleToggle}
    >
      <span className="fui-switch-thumb" />
    </button>
  );

  return (
    <div className={rootClass}>
      <div className="fui-data-loc-row">
        <div className="fui-data-loc-copy">
          <div id={headingId} className="fui-about-toggle-title">
            {confirming ? "Restart to Move Data?" : title}
          </div>
          <div className="fui-about-toggle-desc">
            {confirming ? (
              <>
                Moves to <span className="fui-data-loc-path-inline fui-mono">{state.otherDataFolder}</span>
              </>
            ) : (
              <>
                Current: <span className="fui-data-loc-path-inline fui-mono">{state.dataFolder}</span>
              </>
            )}
          </div>
          {readOnly && (
            <div className="fui-data-loc-warning">
              {state.readOnlyReason ??
                "App folder is not writable, so data must stay in Windows AppData."}
            </div>
          )}
          {error && (
            <div className="fui-data-loc-error" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="fui-data-loc-actions">
          {confirming ? (
            <>
              <button
                type="button"
                className="fui-btn fui-btn-ghost fui-btn-sm"
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="fui-btn fui-btn-primary fui-btn-sm"
                disabled={busy}
                onClick={() => {
                  setConfirmOpen(false);
                  void onMoveData(nextToLocal);
                }}
              >
                Restart &amp; Move
              </button>
            </>
          ) : (
            <>
              {onOpenFolder && (
                <button
                  type="button"
                  className="fui-btn fui-btn-secondary fui-btn-sm"
                  onClick={onOpenFolder}
                >
                  {openFolderLabel}
                </button>
              )}
              {tooltipText ? (
                <span className="fui-data-loc-switch-wrap" data-tooltip={tooltipText}>
                  {switchBtn}
                </span>
              ) : (
                switchBtn
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
