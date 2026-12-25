import { ToastCard } from "./ToastCard.js";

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
    <ToastCard
      tone="success"
      title={<span className="fui-tabular">Updated to v{currentVersion}</span>}
      message={
        previousVersion
          ? `See what changed since v${previousVersion}.`
          : "See what changed in this version."
      }
      action={{ label: "What's New" }}
      showCountdown={false}
      onAction={onOpenWhatsNew}
      onDismiss={onDismiss}
    />
  );
}
