import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface WhatsNewFallbackToastProps {
  currentVersion: string;
  previousVersion?: string | null;
  onOpenWhatsNew: () => void;
  onDismiss: () => void;
}

export function WhatsNewFallbackToast({
  currentVersion,
  previousVersion,
  onOpenWhatsNew,
  onDismiss,
}: WhatsNewFallbackToastProps) {
  return (
    <div className="fui-toast" role="status" aria-live="polite">
      <SvgIcon svg={ICONS.checkCircle} className="fui-toast-icon" />
      <div className="fui-toast-body">
        <div className="fui-toast-title fui-tabular">Updated to v{currentVersion}</div>
        <div className="fui-toast-desc">
          {previousVersion
            ? `See what changed since v${previousVersion}.`
            : "See what changed in this version."}
        </div>
        <div className="fui-toast-actions">
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            onClick={onOpenWhatsNew}
          >
            What's New
          </button>
        </div>
      </div>
      <button
        type="button"
        className="fui-btn fui-btn-ghost fui-btn-icon"
        aria-label="Dismiss"
        data-tooltip="Dismiss"
        onClick={onDismiss}
      >
        <SvgIcon svg={ICONS.close} />
      </button>
    </div>
  );
}
