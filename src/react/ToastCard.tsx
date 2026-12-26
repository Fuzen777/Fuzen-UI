import { type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import type {
  NotificationAppIdentity,
  NotificationCardStyle,
  NotificationChip,
  NotificationTarget,
  NotificationTone,
} from "../core/notifications.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface ToastCardAction {
  label: string;
  variant?: "secondary" | "danger";
}

export interface ToastCardProps {
  tone: NotificationTone;
  title: ReactNode;
  message?: ReactNode;
  detail?: ReactNode;
  cardStyle?: NotificationCardStyle;
  badge?: string;
  chips?: readonly NotificationChip[];
  /** Optional custom sub-content (e.g. skipped export details). */
  children?: ReactNode;
  count?: number;
  revision?: number;
  action?: ToastCardAction;
  actionBusy?: boolean;
  /** Remaining countdown fraction in `[0, 1]`, or `null` for sticky/unbounded cards. */
  countdownRatio?: number | null;
  showCountdown?: boolean;
  variant?: "in-app" | "desktop";
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  className?: string;
  onDismiss: () => void;
  onAction?: () => void;
  onOpen?: () => void;
  onContextDismiss?: () => void;
}

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

function appMonogram(app: NotificationAppIdentity): string {
  const source = (app.shortName ?? app.name).trim();
  return source.slice(0, 2).toUpperCase() || "?";
}

/**
 * Style A2 toast card: 12 px radius, single 1 px border, no side stripe,
 * soft wash on Warning (5% amber) and Error (6% red), bare lead icon (in-app)
 * or Avatar + Tone Dot (desktop), optional action button with busy spinner,
 * and 2 px bottom countdown rail.
 */
export function ToastCard({
  tone,
  title,
  message,
  detail,
  cardStyle,
  badge,
  chips,
  children,
  count = 1,
  revision = 0,
  action,
  actionBusy = false,
  countdownRatio = null,
  showCountdown = true,
  variant = "in-app",
  app,
  target,
  className,
  onDismiss,
  onAction,
  onOpen,
  onContextDismiss,
}: ToastCardProps) {
  const isDesktop = variant === "desktop";
  const classes = className ? `fui-toast-card ${className}` : "fui-toast-card";
  const clampedRatio =
    countdownRatio === null ? null : Math.max(0, Math.min(1, countdownRatio));

  const handleCardClick = () => {
    if (onOpen) {
      onOpen();
      return;
    }
    onDismiss();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onDismiss();
    }
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (!isDesktop) return;
    event.preventDefault();
    if (onContextDismiss) {
      onContextDismiss();
    } else {
      onDismiss();
    }
  };

  const appDisplay = app?.shortName ?? app?.name;
  const openCue =
    isDesktop && target
      ? appDisplay
        ? `Click to open in ${appDisplay} › ${target.label} · Right-click to dismiss`
        : `Click to open in ${target.label} · Right-click to dismiss`
      : null;

  return (
    <div
      className={classes}
      data-tone={tone}
      data-card-style={cardStyle === "milestone" ? "milestone" : undefined}
      data-variant={variant}
      role={tone === "error" ? "alert" : "status"}
      onClick={handleCardClick}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
    >
      <div className="fui-toast-inner">
        {isDesktop && app ? (
          <div className="fui-toast-avatar" data-tooltip={app.name}>
            {app.iconSvg ? (
              <SvgIcon svg={app.iconSvg} />
            ) : (
              <span className="fui-toast-avatar-fallback" aria-hidden="true">
                {appMonogram(app)}
              </span>
            )}
            <span className="fui-toast-avatar-dot" aria-hidden="true" />
          </div>
        ) : (
          <SvgIcon svg={TONE_ICONS[tone]} className="fui-toast-lead-icon" />
        )}

        <div className="fui-toast-content">
          <div className="fui-toast-title-row">
            <div className="fui-toast-card-title">{title}</div>
            {badge && <span className="fui-toast-badge">{badge}</span>}
            {count > 1 && (
              <span
                key={`${count}-${revision}`}
                className={
                  revision > 0 ? "fui-toast-count fui-toast-count-bump" : "fui-toast-count"
                }
              >
                ×{count}
              </span>
            )}
          </div>
          {message !== undefined && message !== null && message !== "" && (
            <div className="fui-toast-message">{message}</div>
          )}
          {detail !== undefined && detail !== null && detail !== "" && (
            <div className="fui-toast-detail">{detail}</div>
          )}
          {chips && chips.length > 0 && (
            <div className="fui-toast-chips">
              {chips.map((chip, index) => (
                <span
                  key={`${chip.label}-${index}`}
                  className="fui-toast-chip"
                  data-chip-tone={chip.tone && chip.tone !== "neutral" ? chip.tone : undefined}
                >
                  <span className="fui-toast-chip-value">{chip.value}</span>
                  <span>{chip.label}</span>
                </span>
              ))}
            </div>
          )}
          {children && <div className="fui-toast-extra">{children}</div>}
          {action && onAction && (
            <div className="fui-toast-action-row">
              <button
                type="button"
                disabled={actionBusy}
                className={
                  action.variant === "danger"
                    ? "fui-toast-action-btn fui-toast-action-btn--danger"
                    : "fui-toast-action-btn"
                }
                onClick={(event) => {
                  event.stopPropagation();
                  onAction();
                }}
              >
                {actionBusy ? (
                  <SvgIcon svg={ICONS.loader} className="fui-spin" />
                ) : action.label === "Undo" ? (
                  <SvgIcon svg={ICONS.undo} />
                ) : null}
                <span>{action.label}</span>
              </button>
            </div>
          )}
          {openCue && <div className="fui-toast-open-cue">{openCue}</div>}
        </div>

        <button
          type="button"
          className="fui-toast-close"
          aria-label="Dismiss"
          data-tooltip="Dismiss"
          onClick={(event) => {
            event.stopPropagation();
            onDismiss();
          }}
        >
          <SvgIcon svg={ICONS.close} />
        </button>
      </div>

      {showCountdown && clampedRatio !== null && (
        <div className="fui-toast-countdown" aria-hidden="true">
          <div
            className="fui-toast-countdown-fill"
            style={{ transform: `scaleX(${clampedRatio.toFixed(3)})` }}
          />
        </div>
      )}
    </div>
  );
}
