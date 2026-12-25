import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface NotificationBellProps {
  unreadCount: number;
  open?: boolean;
  onClick: () => void;
  label?: string;
  className?: string;
}

/** Title-bar bell trigger carrying a Signature Fill unread count badge (`99+` cap, hidden at `0`). */
export function NotificationBell({
  unreadCount,
  open = false,
  onClick,
  label = "Notifications",
  className,
}: NotificationBellProps) {
  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);
  const ariaLabel = unreadCount > 0 ? `${label} (${unreadCount} unread)` : label;
  return (
    <button
      type="button"
      className={className ? `fui-notif-bell ${className}` : "fui-notif-bell"}
      aria-label={ariaLabel}
      aria-expanded={open}
      data-tooltip={label}
      onClick={onClick}
    >
      <SvgIcon svg={ICONS.bell} />
      {unreadCount > 0 && (
        <span className="fui-notif-bell-badge" aria-hidden="true">
          {badgeText}
        </span>
      )}
    </button>
  );
}
