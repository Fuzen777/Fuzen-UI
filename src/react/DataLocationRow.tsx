import { useId, useState } from "react";
import {
  describeDataLocation,
  describeDataMovePrompt,
  type DataLocationState,
} from "../core/dataLocation.js";

export interface DataLocationRowProps {
  state: DataLocationState;
  title?: string;
  busy?: boolean;
  error?: string | null;
  onMoveData: (toLocal: boolean) => void | Promise<void>;
  /** Optional custom confirmation callback; when omitted, an inline Restart & Move prompt is shown. */
  onRequestConfirm?: (toLocal: boolean, targetFolder: string) => Promise<boolean>;
  className?: string;
}

/** Standalone Option A Settings row for switching data storage between AppData and `<appRoot>\\data\\`. */
export function DataLocationRow({
  state,
  title = "Keep Data Beside App",
  busy = false,
  error = null,
  onMoveData,
  onRequestConfirm,
  className,
}: DataLocationRowProps) {
  const headingId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isLocal = state.dataLocation === "local";
  const readOnly = !state.canUseLocalData && !isLocal;
  const disabled = busy || readOnly;
  const nextToLocal = !isLocal;
  const rootClass = className ? `fui-data-loc-card ${className}` : "fui-data-loc-card";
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
    setConfirmOpen((prev) => !prev);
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
            {title}
          </div>
          <div className="fui-about-toggle-desc">{describeDataLocation(state)}</div>
          <span className="fui-data-loc-path fui-mono">{state.dataFolder}</span>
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
        {tooltipText ? (
          <span className="fui-data-loc-switch-wrap" data-tooltip={tooltipText}>
            {switchBtn}
          </span>
        ) : (
          switchBtn
        )}
      </div>

      {confirmOpen && !onRequestConfirm && (
        <div className="fui-data-loc-confirm">
          <div className="fui-data-loc-confirm-title">Restart to Move Data?</div>
          <div className="fui-about-toggle-desc">{describeDataMovePrompt(nextToLocal)}</div>
          <span className="fui-data-loc-path fui-mono">{state.otherDataFolder}</span>
          <div className="fui-data-loc-confirm-actions">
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
          </div>
        </div>
      )}
    </div>
  );
}
