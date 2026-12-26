import { ICONS } from "../core/icons.js";
import type { UpdaterSnapshot } from "../core/updater.js";
import { getDownloadPercent } from "../core/updater.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface TitleBarUpdateButtonProps {
  snapshot: UpdaterSnapshot | null | undefined;
  onClick: () => void;
  className?: string;
}

/**
 * Opt-in Title Bar update indicator (Option B — Minimal Icon + Dot):
 * - Hidden when `upToDate` or `checking` (zero chrome).
 * - Download icon with signature dot on `available`.
 * - Compact spinning icon with tabular percentage on `downloading` / `applying`.
 * - Expands to a solid signature `Restart` pill only when `ready`.
 * - Amber alert icon on `failed`.
 */
export function TitleBarUpdateButton({
  snapshot,
  onClick,
  className,
}: TitleBarUpdateButtonProps) {
  if (!snapshot) return null;
  const { phase, targetVersion, downloadedBytes, sizeBytes } = snapshot;
  if (phase === "upToDate" || phase === "checking") return null;

  const extra = className ? ` ${className}` : "";
  const versionLabel = targetVersion ? `v${targetVersion.replace(/^v/i, "")}` : "Update";

  if (phase === "available") {
    return (
      <button
        type="button"
        className={`fui-titlebar-update fui-titlebar-update--icon${extra}`}
        aria-label={`Update ${versionLabel} available`}
        data-tooltip={`${versionLabel} available — click to view`}
        onClick={onClick}
      >
        <SvgIcon svg={ICONS.download} />
        <span className="fui-titlebar-update-dot" aria-hidden="true" />
      </button>
    );
  }

  if (phase === "downloading" || phase === "applying") {
    const pct = phase === "applying" ? null : getDownloadPercent(downloadedBytes, sizeBytes);
    const label = phase === "applying" ? "Updating…" : pct !== null ? `${pct}%` : "…";
    const tip =
      phase === "applying"
        ? `Applying ${versionLabel}…`
        : pct !== null
          ? `Downloading ${versionLabel} (${pct}%)`
          : `Downloading ${versionLabel}…`;
    return (
      <button
        type="button"
        className={`fui-titlebar-update fui-titlebar-update--downloading fui-tabular${extra}`}
        aria-label={tip}
        data-tooltip={tip}
        onClick={onClick}
      >
        <SvgIcon svg={ICONS.loader} className="fui-spin" />
        <span>{label}</span>
      </button>
    );
  }

  if (phase === "ready") {
    return (
      <button
        type="button"
        className={`fui-titlebar-update fui-titlebar-update--ready${extra}`}
        data-tooltip={`${versionLabel} is verified and ready — click to restart`}
        onClick={onClick}
      >
        <SvgIcon svg={ICONS.refreshCw} />
        <span>Restart</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`fui-titlebar-update fui-titlebar-update--failed${extra}`}
      aria-label="Update failed"
      data-tooltip={`Update to ${versionLabel} failed — click to retry`}
      onClick={onClick}
    >
      <SvgIcon svg={ICONS.warning} />
    </button>
  );
}
