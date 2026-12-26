import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ICONS } from "../core/icons.js";
import {
  filterNotificationHistory,
  formatNotificationTime,
  type NotificationHistoryEntry,
  type NotificationHistoryFilter,
  type NotificationTone,
} from "../core/notifications.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface NotificationHistoryDrawerProps {
  open: boolean;
  entries: readonly NotificationHistoryEntry[];
  onClose: () => void;
  onSelect?: (entry: NotificationHistoryEntry) => void;
  onRemove?: (id: number) => void;
  onMarkAllRead?: () => void;
  onClearAll?: () => void;
  /** Title bar height override so the drawer always starts strictly below window controls. */
  titleBarHeight?: number | string;
  reducedMotion?: boolean;
  title?: string;
  emptyTitle?: string;
  emptyDescription?: string;
}

const TONE_LABELS: Record<NotificationTone, string> = {
  info: "Info",
  success: "Success",
  warning: "Warning",
  error: "Error",
};

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

function toCssLength(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}

/**
 * Right slide-over Notification History drawer strictly below the title bar,
 * with wrapping chips (`All`, `Unread`, `Issues`, `Missed`), zero horizontal
 * scrolling, inline-confirm `Clear All`, and `Escape` dismissal.
 */
export function NotificationHistoryDrawer({
  open,
  entries,
  onClose,
  onSelect,
  onRemove,
  onMarkAllRead,
  onClearAll,
  titleBarHeight,
  reducedMotion = false,
  title = "Notifications",
  emptyTitle = "All Caught Up",
  emptyDescription = "No notifications match this filter.",
}: NotificationHistoryDrawerProps) {
  const [filter, setFilter] = useState<NotificationHistoryFilter>("all");
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const unreadCount = useMemo(
    () => entries.reduce((total, entry) => total + (entry.read ? 0 : 1), 0),
    [entries],
  );
  const filtered = useMemo(
    () => filterNotificationHistory(entries, filter),
    [entries, filter],
  );

  if (!open) return null;

  const chips: readonly { id: NotificationHistoryFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "unread", label: unreadCount > 0 ? `Unread (${unreadCount})` : "Unread" },
    { id: "issues", label: "Issues" },
    { id: "missed", label: "Missed" },
  ];

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      if (confirmTimerRef.current !== null) clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = setTimeout(() => {
        setConfirmClear(false);
        confirmTimerRef.current = null;
      }, 3000);
      return;
    }
    if (confirmTimerRef.current !== null) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmClear(false);
    onClearAll?.();
  };

  const drawerStyle: CSSProperties | undefined =
    titleBarHeight !== undefined
      ? { ["--fui-title-bar-height" as string]: toCssLength(titleBarHeight) }
      : undefined;

  return (
    <>
      <div
        className="fui-notif-drawer-backdrop"
        style={drawerStyle}
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        className="fui-notif-drawer"
        style={drawerStyle}
        data-fui-reduced-motion={reducedMotion ? "true" : undefined}
        role="dialog"
        aria-label={title}
      >
        <div className="fui-notif-drawer-head">
          <div className="fui-notif-drawer-title-group">
            <h2 className="fui-notif-drawer-title">{title}</h2>
            {unreadCount > 0 && (
              <span className="fui-notif-drawer-unread-pill">{unreadCount} unread</span>
            )}
          </div>
          <div className="fui-notif-drawer-actions">
            {onMarkAllRead && (
              <button
                type="button"
                className="fui-toast-action-btn"
                disabled={unreadCount === 0}
                onClick={onMarkAllRead}
              >
                Mark All Read
              </button>
            )}
            {onClearAll && (
              <button
                type="button"
                className={
                  confirmClear
                    ? "fui-toast-action-btn fui-toast-action-btn--danger"
                    : "fui-toast-action-btn"
                }
                disabled={entries.length === 0}
                onClick={handleClearClick}
              >
                {confirmClear ? "Confirm Clear" : "Clear All"}
              </button>
            )}
          </div>
        </div>

        <div className="fui-notif-drawer-filters" role="group" aria-label="Filter Notifications">
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="fui-notif-filter-chip"
              aria-pressed={filter === chip.id}
              onClick={() => setFilter(chip.id)}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="fui-notif-drawer-list">
          {filtered.length === 0 ? (
            <div className="fui-notif-empty">
              <div className="fui-notif-empty-icon">
                <SvgIcon svg={ICONS.bell} />
              </div>
              <h3 className="fui-notif-empty-title">{emptyTitle}</h3>
              <p className="fui-notif-empty-desc">{emptyDescription}</p>
            </div>
          ) : (
            filtered.map((entry) => {
              const originParts = [
                entry.app?.shortName ?? entry.app?.name,
                entry.target?.label,
              ].filter(Boolean);
              return (
                <div
                  key={entry.id}
                  className="fui-notif-row"
                  data-unread={entry.read ? "false" : "true"}
                  onClick={() => onSelect?.(entry)}
                >
                  <span className="fui-notif-row-icon" data-tone={entry.tone}>
                    <SvgIcon svg={entry.app?.iconSvg ?? TONE_ICONS[entry.tone]} />
                  </span>
                  <div className="fui-notif-row-body">
                    <div className="fui-notif-row-top">
                      {!entry.read && <span className="fui-notif-unread-dot" aria-hidden="true" />}
                      <span className="fui-notif-row-title">{entry.title}</span>
                      <span className="fui-notif-row-time">
                        {formatNotificationTime(entry.createdAt)}
                      </span>
                    </div>
                    {entry.message && <div className="fui-notif-row-msg">{entry.message}</div>}
                    {entry.chips && entry.chips.length > 0 && (
                      <div className="fui-toast-chips">
                        {entry.chips.map((chip, index) => (
                          <span
                            key={`${chip.label}-${index}`}
                            className="fui-toast-chip"
                            data-chip-tone={
                              chip.tone && chip.tone !== "neutral" ? chip.tone : undefined
                            }
                          >
                            <span className="fui-toast-chip-value">{chip.value}</span>
                            <span>{chip.label}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="fui-notif-row-meta">
                      <span className="fui-notif-tone-chip" data-tone={entry.tone}>
                        {entry.badge ?? TONE_LABELS[entry.tone]}
                      </span>
                      {originParts.length > 0 && (
                        <span className="fui-notif-row-origin">{originParts.join(" · ")}</span>
                      )}
                      {entry.source === "dnd" && (
                        <span
                          className="fui-notif-missed-badge"
                          data-tooltip="Suppressed during fullscreen or Do Not Disturb"
                        >
                          Missed
                        </span>
                      )}
                    </div>
                  </div>
                  {onRemove && (
                    <button
                      type="button"
                      className="fui-toast-close"
                      aria-label="Remove"
                      data-tooltip="Remove"
                      onClick={(event) => {
                        event.stopPropagation();
                        onRemove(entry.id);
                      }}
                    >
                      <SvgIcon svg={ICONS.close} />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </>
  );
}
