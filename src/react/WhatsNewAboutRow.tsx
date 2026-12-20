import type { ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface WhatsNewAboutRowProps {
  appName: string;
  appIcon?: ReactNode;
  version: string;
  hasUnseen?: boolean;
  autoOpen: boolean;
  onOpenWhatsNew: () => void;
  onToggleAutoOpen: (nextValue: boolean) => void;
}

export function WhatsNewAboutRow({
  appName,
  appIcon,
  version,
  hasUnseen = false,
  autoOpen,
  onOpenWhatsNew,
  onToggleAutoOpen,
}: WhatsNewAboutRowProps) {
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
          <div className="fui-about-name">{appName}</div>
          <div className="fui-about-version">Version {version}</div>
        </div>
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
      </div>
      <div className="fui-about-toggle-row">
        <div>
          <div className="fui-about-toggle-title">Show What's New After Updating</div>
          <div className="fui-about-toggle-desc">
            When off, shows a quiet toast instead of opening the modal.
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
    </div>
  );
}
