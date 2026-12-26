import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  NotificationStore,
  type NotificationDensity,
  type NotificationHistoryEntry,
  type NotificationInput,
  type NotificationRecord,
  type NotificationSource,
} from "../core/notifications.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { ToastCard } from "./ToastCard.js";

export interface ToastContextValue {
  store: NotificationStore;
  show: (input: NotificationInput, source?: NotificationSource) => number;
  dismiss: (id: number) => void;
  clear: () => void;
  recordMissed: (input: NotificationInput) => void;
  history: readonly NotificationHistoryEntry[];
  unreadCount: number;
  markRead: (id: number) => void;
  markAllRead: () => void;
  removeHistory: (id: number) => void;
  clearHistory: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export interface ToastProviderProps {
  children: ReactNode;
  /** Optional pre-created store (useful when sharing state outside React). */
  store?: NotificationStore;
  /** Bottom inset override (e.g., `72` for Kotodama's 56 px player bar + 16 px gap). */
  bottomOffset?: number | string;
  density?: NotificationDensity;
  showCountdown?: boolean;
  sound?: boolean;
  reducedMotion?: boolean;
  keepHistory?: boolean;
  maxVisible?: number;
  maxHistory?: number;
  /** Set true if the host app does not already mount `attachTooltipHost()`. */
  manageTooltips?: boolean;
  /** Optional custom portal target (defaults to `document.body`). */
  portalTarget?: Element | null;
  /** Optional handler invoked when clicking an in-app toast that carries a `target`. */
  onSelect?: (toast: NotificationRecord) => void;
}

function toCssLength(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}

/**
 * Single app-wide bottom-right toast stack provider (portaled to `document.body`).
 * Hovering any card pauses every timer and freezes every countdown rail.
 */
export function ToastProvider({
  children,
  store: externalStore,
  bottomOffset = 16,
  density = "compact",
  showCountdown = true,
  sound = false,
  reducedMotion = false,
  keepHistory = true,
  maxVisible = 5,
  maxHistory = 50,
  manageTooltips = false,
  portalTarget,
  onSelect,
}: ToastProviderProps) {
  const [internalStore] = useState<NotificationStore | null>(() =>
    externalStore
      ? null
      : new NotificationStore({
          sound,
          reducedMotion,
          keepHistory,
          maxVisible,
          maxHistory,
        }),
  );
  const store = externalStore ?? internalStore!;

  useEffect(() => {
    store.configure({ sound, reducedMotion, keepHistory, maxVisible, maxHistory });
  }, [store, sound, reducedMotion, keepHistory, maxVisible, maxHistory]);

  useEffect(() => {
    if (externalStore || !internalStore) return;
    return () => {
      internalStore.destroy();
    };
  }, [externalStore, internalStore]);

  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const stackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!manageTooltips || !stackRef.current) return;
    return attachTooltipHost(stackRef.current);
  }, [manageTooltips, snapshot.toasts.length]);

  const hasRunningCountdown =
    showCountdown &&
    !reducedMotion &&
    !snapshot.paused &&
    snapshot.toasts.some((toast) => !toast.leaving && !toast.actionBusy && toast.ttlMs !== null);

  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasRunningCountdown) return;
    const handle = window.setInterval(() => setTickNow(Date.now()), 80);
    return () => window.clearInterval(handle);
  }, [hasRunningCountdown]);

  const value = useMemo<ToastContextValue>(
    () => ({
      store,
      show: (input, source) => store.push(input, source),
      dismiss: (id) => store.dismiss(id),
      clear: () => store.clear(),
      recordMissed: (input) => store.recordMissed(input),
      history: snapshot.history,
      unreadCount: snapshot.unreadCount,
      markRead: (id) => store.markRead(id),
      markAllRead: () => store.markAllRead(),
      removeHistory: (id) => store.removeHistory(id),
      clearHistory: () => store.clearHistory(),
    }),
    [store, snapshot.history, snapshot.unreadCount],
  );

  const stackStyle: CSSProperties = {
    ["--fui-toast-bottom" as string]: toCssLength(bottomOffset),
  };

  const target =
    portalTarget === undefined
      ? typeof document !== "undefined"
        ? document.body
        : null
      : portalTarget;

  const stackNode = (
    <div
      ref={stackRef}
      className="fui-toast-stack"
      style={stackStyle}
      data-fui-toast-density={density}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      aria-live="polite"
      aria-relevant="additions text"
    >
      {snapshot.toasts.map((toast) => (
        <div
          key={toast.id}
          className="fui-toast-slot"
          data-leaving={toast.leaving ? "true" : undefined}
          onMouseEnter={() => {
            if (!toast.leaving) store.setPaused(true);
          }}
          onMouseLeave={() => store.setPaused(false)}
        >
          <div className="fui-toast-slot-inner">
            <ToastCard
              tone={toast.tone}
              title={toast.title}
              message={toast.message}
              detail={toast.detail}
              cardStyle={toast.cardStyle}
              badge={toast.badge}
              chips={toast.chips}
              count={toast.count}
              revision={toast.revision}
              action={toast.action}
              actionBusy={toast.actionBusy}
              showCountdown={showCountdown}
              countdownRatio={store.getCountdownRatio(toast, tickNow)}
              app={toast.app}
              target={toast.target}
              onDismiss={() => store.dismiss(toast.id)}
              onAction={toast.action ? () => void store.runAction(toast.id) : undefined}
              onOpen={
                onSelect && toast.target
                  ? () => {
                      store.dismiss(toast.id);
                      onSelect(toast);
                    }
                  : undefined
              }
            />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {target ? createPortal(stackNode, target) : null}
    </ToastContext.Provider>
  );
}

/** Accesses the app's single shared `ToastProvider` stack and history. */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider.");
  }
  return context;
}
