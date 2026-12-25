export type ChangeKind =
  | "recap"
  | "feature"
  | "improved"
  | "fix"
  | "breaking"
  | "upgrade"
  | "known";

export const KIND_ORDER: readonly ChangeKind[] = [
  "recap",
  "upgrade",
  "breaking",
  "feature",
  "improved",
  "fix",
  "known",
] as const;

export const KIND_LABELS: Record<ChangeKind, string> = {
  recap: "Recap",
  feature: "Features",
  improved: "Improved",
  fix: "Fixed",
  breaking: "Breaking",
  upgrade: "Upgrading",
  known: "Known",
};

export interface ChangelogItem {
  /** Optional short label extracted from `**Label** - Definition` or legacy formats. */
  label: string | null;
  /** Remaining inline Markdown (`**bold**`, `` `code` ``, `[text](https://...)`). */
  body: string;
  /** Optional Lucide kebab-case icon slug extracted from `<!-- icon: name -->`. */
  icon?: string;
}

export interface ChangelogGroup {
  kind: ChangeKind;
  /** Normalized Title Case display label for the category pill. */
  title: string;
  items: ChangelogItem[];
}

export interface ChangelogRelease {
  /** Bare version string without leading `v` (for example `"0.3.0"` or `"1.3"`). */
  version: string;
  /** Raw `YYYY-MM-DD` release date when present, otherwise `null`. */
  date: string | null;
  /** First standalone bold paragraph before any category heading (rendered as a Warning callout). */
  notice: string | null;
  /** Intro paragraph(s) before the first `###` category heading. */
  intro: string[];
  groups: ChangelogGroup[];
}

export interface RawChangelogSection {
  version: string;
  date?: string | null;
  body: string;
}

export interface ParseChangelogOptions {
  /**
   * Opt-in support for unbolded `Label: description` bullets used by older changelogs
   * (for example Kotodama). Guards against URLs (`https://`) and inline code prefixes.
   */
  allowPlainColonLabel?: boolean;
}

export type InlineSpan =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "code"; text: string }
  | { kind: "link"; text: string; url: string };

export interface KindSummary {
  kind: ChangeKind;
  label: string;
  count: number;
}

export type WhatsNewMode = "post-update" | "history" | "offer";

export type UpdateOfferPhase =
  | "available"
  | "downloading"
  | "ready"
  | "portable"
  | "failed";

export interface UpdateOfferState {
  phase: UpdateOfferPhase;
  targetVersion: string;
  releaseDate: string | null;
  channel?: "Stable" | "Beta";
  sizeBytes?: number | null;
  downloadedBytes?: number;
  sourceLabel?: string;
  errorMessage?: string | null;
  errorDetail?: string | null;
}

export interface ReleasesBetweenOptions {
  /**
   * When `fromVersion` is `null` / empty (fresh install), return `[]` by default so
   * first-run users do not see a post-update modal. Set `true` to return the current release.
   */
  includeCurrentIfUnseen?: boolean;
}

export interface WhatsNewCallbacks {
  onClose: () => void;
  onOpenHistory?: () => void;
  onOpenExternal?: (url: string) => void;
  onInstallUpdate?: () => void;
  onCancelDownload?: () => void;
  onRetryUpdate?: () => void;
}
