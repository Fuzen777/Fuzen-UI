import type { ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import { formatBytes } from "../core/parser.js";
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
import { SvgIcon } from "./ReleaseBody.js";

export interface AboutUpdaterProps {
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

export interface WhatsNewAboutRowProps {
  appName: string;
  appIcon?: ReactNode;
  version: string;
  hasUnseen?: boolean;
  autoOpen: boolean;
  onOpenWhatsNew: () => void;
  onToggleAutoOpen: (nextValue: boolean) => void;
  /** Optional shared updater state & callbacks — switches the card into Option A Unified About & Updates mode. */
  updater?: AboutUpdaterProps;
}

function renderHeaderStatus(updater: AboutUpdaterProps) {
  const { snapshot } = updater;
  const target = snapshot.targetVersion ? `v${snapshot.targetVersion.replace(/^v/i, "")}` : "";

  if (snapshot.copyKind === "orphanedInstall") {
    if (snapshot.phase === "checking") {
      return (
        <div className="fui-about-status" role="status">
          <SvgIcon svg={ICONS.loader} className="fui-about-status-icon fui-spin" />
          <span>Checking GitHub Releases…</span>
        </div>
      );
    }
    if (snapshot.phase === "downloading" || snapshot.phase === "applying") {
      return (
        <div className="fui-about-status" role="status">
          <SvgIcon svg={ICONS.loader} className="fui-about-status-icon fui-spin" />
          <span>{snapshot.phase === "applying" ? `Applying ${target}…` : `Downloading ${target}…`}</span>
        </div>
      );
    }
    return (
      <div className="fui-about-status fui-about-status--warn" role="status">
        <SvgIcon svg={ICONS.warning} className="fui-about-status-icon" />
        <span>Windows registration missing</span>
      </div>
    );
  }

  if (!snapshot.canSelfUpdate) {
    return (
      <div className="fui-about-status fui-about-status--warn" role="status">
        <SvgIcon svg={ICONS.warning} className="fui-about-status-icon" />
        <span>Read-only copy</span>
      </div>
    );
  }

  if (snapshot.phase === "checking") {
    return (
      <div className="fui-about-status" role="status">
        <SvgIcon svg={ICONS.loader} className="fui-about-status-icon fui-spin" />
        <span>Checking GitHub Releases…</span>
      </div>
    );
  }

  if (snapshot.phase === "upToDate") {
    const relTime = formatRelativeCheckTime(snapshot.lastCheckedAt);
    return (
      <div className="fui-about-status fui-about-status--ok" role="status">
        <SvgIcon svg={ICONS.check} className="fui-about-status-icon" />
        <span className="fui-tabular">
          {relTime ? `Up to date (checked ${relTime.toLowerCase()})` : "Up to date"}
        </span>
      </div>
    );
  }

  if (snapshot.phase === "available") {
    return (
      <div className="fui-about-status fui-about-status--avail" role="status">
        <SvgIcon svg={ICONS.arrowUpCircle} className="fui-about-status-icon" />
        <span className="fui-tabular">{target} available</span>
      </div>
    );
  }

  if (snapshot.phase === "downloading" || snapshot.phase === "applying") {
    const pct =
      snapshot.phase === "applying"
        ? null
        : getDownloadPercent(snapshot.downloadedBytes, snapshot.sizeBytes);
    return (
      <div className="fui-about-status" role="status">
        <SvgIcon svg={ICONS.loader} className="fui-about-status-icon fui-spin" />
        <span className="fui-tabular">
          {snapshot.phase === "applying"
            ? `Applying ${target}…`
            : pct !== null
              ? `Downloading ${target}… ${pct}%`
              : `Downloading ${target}…`}
        </span>
      </div>
    );
  }

  if (snapshot.phase === "ready") {
    return (
      <div className="fui-about-status fui-about-status--ok" role="status">
        <SvgIcon svg={ICONS.check} className="fui-about-status-icon" />
        <span className="fui-tabular">{target} ready to install</span>
      </div>
    );
  }

  return (
    <div className="fui-about-status fui-about-status--err" role="status">
      <SvgIcon svg={ICONS.warning} className="fui-about-status-icon" />
      <span>Update failed</span>
    </div>
  );
}

function renderUpdateBanner(updater: AboutUpdaterProps, appName: string) {
  const { snapshot } = updater;
  const target = snapshot.targetVersion ? `v${snapshot.targetVersion.replace(/^v/i, "")}` : "";
  const effective = effectiveUpdateMode(snapshot.mode, snapshot.canSelfUpdate);

  if (snapshot.phase === "checking" || snapshot.phase === "upToDate") {
    if (snapshot.copyKind !== "orphanedInstall" && snapshot.canSelfUpdate) {
      return null;
    }
  }

  if (snapshot.copyKind === "orphanedInstall") {
    if (
      snapshot.phase !== "checking" &&
      snapshot.phase !== "downloading" &&
      snapshot.phase !== "applying" &&
      snapshot.phase !== "failed"
    ) {
      return (
        <div className="fui-update-banner fui-update-banner--readonly" role="status">
          <SvgIcon svg={ICONS.warning} className="fui-update-banner-icon" />
          <div className="fui-update-banner-copy">
            <div className="fui-update-banner-title">Installation registration is missing.</div>
            <div className="fui-update-banner-detail">
              {snapshot.blockedReason ??
                "This folder has an uninstaller, but Windows no longer lists it as installed (for example after reinstalling Windows or moving the folder)."}
            </div>
          </div>
          <div className="fui-update-banner-actions">
            {updater.onSwitchToPortable && (
              <button
                type="button"
                className="fui-btn fui-btn-secondary fui-btn-sm"
                data-tooltip="Updates this folder in place without reinstalling"
                onClick={() => void updater.onSwitchToPortable?.()}
              >
                Switch to Portable
              </button>
            )}
            {updater.onRepairInstallation && (
              <button
                type="button"
                className="fui-btn fui-btn-primary fui-btn-sm"
                data-tooltip="Downloads and opens the verified installer so Windows re-registers this app"
                onClick={() => void updater.onRepairInstallation?.()}
              >
                Repair Install
              </button>
            )}
          </div>
        </div>
      );
    }
  } else if (!snapshot.canSelfUpdate) {
    return (
      <div className="fui-update-banner fui-update-banner--readonly" role="status">
        <SvgIcon svg={ICONS.warning} className="fui-update-banner-icon" />
        <div className="fui-update-banner-copy">
          <div className="fui-update-banner-title">Self-update is unavailable for this copy.</div>
          {snapshot.blockedReason && (
            <div className="fui-update-banner-detail">{snapshot.blockedReason}</div>
          )}
        </div>
        {snapshot.phase === "available" && updater.onOpenReleasePage && (
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            data-tooltip="Opens the GitHub release page"
            onClick={updater.onOpenReleasePage}
          >
            Release Page
          </button>
        )}
      </div>
    );
  }

  if (snapshot.phase === "checking") {
    return (
      <div className="fui-update-banner fui-update-banner--quiet" role="status">
        <SvgIcon svg={ICONS.loader} className="fui-update-banner-icon fui-spin" />
        <span className="fui-update-banner-detail">Checking GitHub Releases…</span>
      </div>
    );
  }

  if (snapshot.phase === "upToDate") {
    const relTime = formatRelativeCheckTime(snapshot.lastCheckedAt);
    return (
      <div className="fui-update-banner fui-update-banner--quiet" role="status">
        <SvgIcon svg={ICONS.check} className="fui-update-banner-icon fui-update-banner-icon--ok" />
        <span className="fui-update-banner-detail fui-tabular">
          {appName} v{snapshot.currentVersion.replace(/^v/i, "")} is up to date.
        </span>
        {relTime && <span className="fui-update-banner-meta fui-tabular">Checked {relTime}</span>}
      </div>
    );
  }

  if (snapshot.phase === "available") {
    const metaParts: string[] = [];
    if (snapshot.sizeBytes && snapshot.sizeBytes > 0) metaParts.push(formatBytes(snapshot.sizeBytes));
    if (snapshot.sourceLabel) metaParts.push(snapshot.sourceLabel);
    return (
      <div className="fui-update-banner fui-update-banner--available" role="status">
        <SvgIcon svg={ICONS.arrowUpCircle} className="fui-update-banner-icon" />
        <div className="fui-update-banner-copy">
          <div className="fui-update-banner-title fui-tabular">
            {appName} {target} is available
          </div>
          {metaParts.length > 0 && (
            <div className="fui-update-banner-detail fui-tabular">{metaParts.join(" · ")}</div>
          )}
        </div>
        <div className="fui-update-banner-actions">
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            data-tooltip="Open release notes before updating"
            onClick={updater.onViewUpdate}
          >
            View Update
          </button>
          <button
            type="button"
            className="fui-btn fui-btn-primary fui-btn-sm"
            onClick={updater.onDownloadAndInstall}
          >
            Download &amp; Install
          </button>
        </div>
      </div>
    );
  }

  if (snapshot.phase === "downloading" || snapshot.phase === "applying") {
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
    return (
      <div className="fui-update-banner fui-update-banner--downloading" role="status">
        <div className="fui-update-banner-progress-head">
          <span className="fui-update-banner-title fui-tabular">
            <SvgIcon svg={ICONS.loader} className="fui-spin" />
            <span>{snapshot.phase === "applying" ? `Applying ${target}…` : `Downloading ${target}…`}</span>
          </span>
          <div className="fui-update-banner-actions">
            <span className="fui-update-banner-detail fui-tabular">{metaText}</span>
            {snapshot.phase === "downloading" && (
              <button
                type="button"
                className="fui-btn fui-btn-ghost fui-btn-sm"
                onClick={updater.onCancelDownload}
              >
                Cancel
              </button>
            )}
          </div>
        </div>
        <div className="fui-progress-track">
          <div
            className={
              pct === null ? "fui-progress-fill fui-progress-fill--indeterminate" : "fui-progress-fill"
            }
            style={pct !== null ? { width: `${pct}%` } : undefined}
          />
        </div>
      </div>
    );
  }

  if (snapshot.phase === "ready") {
    const suffix =
      effective === "auto"
        ? `, or quietly after ${formatIdleDuration(snapshot.idleTimeoutSecs)} unfocused.`
        : ".";
    return (
      <div className="fui-update-banner fui-update-banner--ready" role="status">
        <SvgIcon svg={ICONS.check} className="fui-update-banner-icon" />
        <div className="fui-update-banner-copy">
          <div className="fui-update-banner-title fui-tabular">{target} verified and ready</div>
          <div className="fui-update-banner-detail">Will install on next launch{suffix}</div>
        </div>
        <button
          type="button"
          className="fui-btn fui-btn-primary fui-btn-sm"
          onClick={updater.onRestartToUpdate}
        >
          Restart to Update
        </button>
      </div>
    );
  }

  return (
    <div className="fui-update-banner fui-update-banner--failed" role="alert">
      <SvgIcon svg={ICONS.warning} className="fui-update-banner-icon" />
      <div className="fui-update-banner-copy">
        <div className="fui-update-banner-title">
          {snapshot.errorMessage ?? `Couldn't install ${target}. Kept v${snapshot.currentVersion}.`}
        </div>
        {snapshot.errorDetail && (
          <div className="fui-update-banner-detail fui-mono">{snapshot.errorDetail}</div>
        )}
      </div>
      <div className="fui-update-banner-actions">
        {snapshot.copyKind === "orphanedInstall" && updater.onSwitchToPortable && (
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            data-tooltip="Updates this folder in place without reinstalling"
            onClick={() => void updater.onSwitchToPortable?.()}
          >
            Switch to Portable
          </button>
        )}
        <button
          type="button"
          className="fui-btn fui-btn-secondary fui-btn-sm"
          onClick={() => {
            if (snapshot.copyKind === "orphanedInstall" && updater.onRepairInstallation) {
              void updater.onRepairInstallation();
            } else {
              updater.onRetry();
            }
          }}
        >
          Retry
        </button>
      </div>
    </div>
  );
}

export function WhatsNewAboutRow({
  appName,
  appIcon,
  version,
  hasUnseen = false,
  autoOpen,
  onOpenWhatsNew,
  onToggleAutoOpen,
  updater,
}: WhatsNewAboutRowProps) {
  const copyKind = updater?.snapshot.copyKind;
  const isOrphaned = copyKind === "orphanedInstall";
  const badgeTone = updater && !updater.snapshot.canSelfUpdate ? "readonly" : copyKind;
  const badgeLabel = isOrphaned
    ? COPY_KIND_LABELS.orphanedInstall
    : updater && !updater.snapshot.canSelfUpdate
      ? "Read-Only"
      : copyKind
        ? COPY_KIND_LABELS[copyKind]
        : null;
  const isChecking = updater?.snapshot.phase === "checking";
  const isDownloading =
    updater?.snapshot.phase === "downloading" || updater?.snapshot.phase === "applying";
  const activeMode = updater
    ? effectiveUpdateMode(updater.snapshot.mode, updater.snapshot.canSelfUpdate)
    : "notify";

  const displayVersion = version.startsWith("v") || version.startsWith("V") ? version : `v${version}`;

  return (
    <div className="fui-about-card">
      <div className="fui-about-top">
        {appIcon &&
          (typeof appIcon === "string" ? (
            <span className="fui-modal-icon" dangerouslySetInnerHTML={{ __html: appIcon }} />
          ) : (
            <span className="fui-modal-icon">{appIcon}</span>
          ))}
        <div className="fui-about-info">
          <div className="fui-about-name-row">
            <span className="fui-about-name">{appName}</span>
            <span className="fui-about-badge fui-about-version-pill fui-mono">
              {displayVersion}
            </span>
            {badgeLabel && (
              <span className={`fui-about-badge fui-about-badge--${badgeTone ?? "installed"}`}>
                {badgeLabel}
              </span>
            )}
          </div>
          {updater && renderHeaderStatus(updater)}
        </div>
        <div className="fui-about-header-actions">
          <span className="fui-btn-wrap">
            <button
              type="button"
              className="fui-btn fui-btn-secondary fui-btn-sm"
              data-tooltip={`Open ${appName} What's New`}
              onClick={onOpenWhatsNew}
            >
              <SvgIcon svg={ICONS.sparkles} />
              <span>What's New</span>
            </button>
            {hasUnseen && <span className="fui-unseen-dot" aria-label="Unseen updates" />}
          </span>
          {updater && (
            <button
              type="button"
              className="fui-btn fui-btn-secondary fui-btn-sm"
              disabled={isChecking || isDownloading}
              onClick={updater.onCheckNow}
            >
              <SvgIcon svg={isChecking ? ICONS.loader : ICONS.refreshCw} className={isChecking ? "fui-spin" : undefined} />
              <span>{isChecking ? "Checking…" : "Check Now"}</span>
            </button>
          )}
        </div>
      </div>

      {updater && renderUpdateBanner(updater, appName)}

      <div className="fui-about-toggle-row">
        <div>
          <div className="fui-about-toggle-title">Show What's New After Updating</div>
          <div className="fui-about-toggle-desc">
            {updater
              ? "When off, shows a quiet toast instead. Background updates wait until you return to the window."
              : "When off, shows a quiet toast instead of opening the modal."}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoOpen}
          aria-label="Show What's New After Updating"
          className="fui-switch"
          onClick={() => onToggleAutoOpen(!autoOpen)}
        >
          <span className="fui-switch-thumb" />
        </button>
      </div>

      {updater && (
        <div className="fui-about-seg-row">
          <div className="fui-about-toggle-title">Automatic Updates</div>
          <div className="fui-seg" role="radiogroup" aria-label="Automatic Updates">
            {UPDATE_MODE_ORDER.map((modeOption) => {
              const disabled =
                !updater.snapshot.canSelfUpdate &&
                (modeOption === "download" || modeOption === "auto");
              const checked = activeMode === modeOption;
              const btn = (
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={disabled}
                  className="fui-seg-btn"
                  onClick={() => updater.onChangeMode(modeOption)}
                >
                  {UPDATE_MODE_LABELS[modeOption]}
                </button>
              );
              if (disabled) {
                return (
                  <span
                    key={modeOption}
                    className="fui-seg-cell"
                    data-tooltip="Unavailable because this copy's folder is not writable."
                  >
                    {btn}
                  </span>
                );
              }
              return (
                <span key={modeOption} className="fui-seg-cell">
                  {btn}
                </span>
              );
            })}
          </div>
          <div className="fui-about-toggle-desc">
            {describeUpdateMode(
              activeMode,
              updater.idleActivityDetail,
              updater.snapshot.idleTimeoutSecs,
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Semantic alias for the Option A Unified About & Updates Card. */
export const WhatsNewAboutCard = WhatsNewAboutRow;
