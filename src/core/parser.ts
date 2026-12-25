import {
  KIND_LABELS,
  KIND_ORDER,
  type ChangeKind,
  type ChangelogGroup,
  type ChangelogItem,
  type ChangelogRelease,
  type InlineSpan,
  type KindSummary,
  type ParseChangelogOptions,
  type RawChangelogSection,
  type ReleasesBetweenOptions,
} from "./types.js";

const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const ICON_COMMENT_RE = /<!--\s*icon\s*:\s*([a-z0-9][a-z0-9-]*)\s*-->/gi;
const SINGLE_ICON_COMMENT_RE = /^<!--\s*icon\s*:\s*([a-z0-9][a-z0-9-]*)\s*-->$/i;
const VERSION_SECTION_RE =
  /^##\s+(?:\[v?(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?)\]\([^)]*\)|v?(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?))(?:\s*[·\-–]\s*(\d{4}-\d{2}-\d{2}))?\s*$/;
const ANY_H2_RE = /^##\s+/;
const H3_HEADING_RE = /^###\s+(.*)$/;
const BULLET_RE = /^(?:[-*]|\d+\.)\s+(.*)$/;
const CONTINUATION_INDENT_RE = /^\s+/;

// Label extraction rules in strict precedence order.
// 1. Canonical `/user-docs` format: `**Label** - Definition` (or en-dash `–`).
const CANONICAL_HYPHEN_LABEL_RE = /^\*\*(.+?)\*\*\s+[-–]\s+(.+)$/;
// 2. Legacy bold-colon format (including U+202F narrow no-break space, U+00A0, full-width colon).
const LEGACY_BOLD_COLON_LABEL_RE = /^\*\*(.+?)\*\*[\u0020\u00A0\u202F]*[:：]\s*(.+)$/;
// 3. Optional plain-colon format for unbolded legacy changelogs.
const PLAIN_COLON_LABEL_RE = /^([A-Z][^:`\n]{1,48}):\s+(.+)$/;

const INLINE_TOKEN_RE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
const SAFE_WEB_URL_RE = /^https?:\/\//i;
const SEMVER_RE = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/;

const HEADING_KIND_MAP: Record<string, ChangeKind> = {
  recap: "recap",
  new: "feature",
  added: "feature",
  features: "feature",
  feature: "feature",
  improved: "improved",
  improvements: "improved",
  changed: "improved",
  changes: "improved",
  performance: "improved",
  fixed: "fix",
  fixes: "fix",
  bugfixes: "fix",
  "bug fixes": "fix",
  breaking: "breaking",
  "breaking changes": "breaking",
  upgrading: "upgrade",
  upgrade: "upgrade",
  migration: "upgrade",
  notes: "upgrade",
  known: "known",
  "known issues": "known",
};

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[] | null;
}

function parseSemver(version: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(version.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: match[3] !== undefined ? Number(match[3]) : 0,
    prerelease: match[4] ? match[4].split(".") : null,
  };
}

/**
 * Compares two version strings (`v` prefix optional, two-part `1.3` treated as `1.3.0`).
 * Returns negative when `a < b`, positive when `a > b`, and `0` when equal.
 */
export function compareVersions(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) {
    return a.trim().localeCompare(b.trim(), undefined, { numeric: true });
  }
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  if (left.patch !== right.patch) return left.patch - right.patch;

  if (left.prerelease === null && right.prerelease === null) return 0;
  if (left.prerelease === null) return 1;
  if (right.prerelease === null) return -1;

  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let i = 0; i < length; i++) {
    const lp = left.prerelease[i];
    const rp = right.prerelease[i];
    if (lp === undefined) return -1;
    if (rp === undefined) return 1;
    if (lp === rp) continue;
    const lNum = /^\d+$/.test(lp);
    const rNum = /^\d+$/.test(rp);
    if (lNum && rNum) return Number(lp) - Number(rp);
    if (lNum) return -1;
    if (rNum) return 1;
    return lp.localeCompare(rp);
  }
  return 0;
}

/** Maps a `###` category heading to a normalized `ChangeKind`. */
export function normalizeKind(heading: string): ChangeKind {
  const key = heading.trim().toLowerCase();
  return HEADING_KIND_MAP[key] ?? "known";
}

/** Returns `true` only for `http://` and `https://` URLs. */
export function isSafeWebUrl(url: string): boolean {
  return SAFE_WEB_URL_RE.test(url.trim());
}

/**
 * Checks whether an entire paragraph is wrapped in a single bold span (`**...**`).
 * Rejects paragraphs like `**First** text **second**`.
 */
function unwrapStandaloneBold(paragraph: string): string | null {
  const trimmed = paragraph.trim();
  if (!trimmed.startsWith("**") || !trimmed.endsWith("**") || trimmed.length <= 4) {
    return null;
  }
  const inner = trimmed.slice(2, -2);
  if (inner.includes("**")) return null;
  return inner.trim() || null;
}

/** Parses one bullet item, extracting an optional icon comment and label by strict precedence. */
export function parseItem(rawText: string, options?: ParseChangelogOptions): ChangelogItem {
  let icon: string | undefined;
  ICON_COMMENT_RE.lastIndex = 0;
  const iconMatch = ICON_COMMENT_RE.exec(rawText);
  if (iconMatch) {
    icon = iconMatch[1].toLowerCase();
  }
  const text = rawText.replace(ICON_COMMENT_RE, "").trim();

  const build = (label: string | null, body: string): ChangelogItem =>
    icon ? { label, body, icon } : { label, body };

  const canonical = CANONICAL_HYPHEN_LABEL_RE.exec(text);
  if (canonical) {
    return build(canonical[1].trim(), canonical[2].trim());
  }

  const boldColon = LEGACY_BOLD_COLON_LABEL_RE.exec(text);
  if (boldColon) {
    return build(boldColon[1].trim(), boldColon[2].trim());
  }

  if (options?.allowPlainColonLabel) {
    const plainColon = PLAIN_COLON_LABEL_RE.exec(text);
    if (plainColon) {
      const candidate = plainColon[1].trim();
      const lower = candidate.toLowerCase();
      if (!lower.includes("http") && !candidate.includes("`") && !candidate.includes("**")) {
        return build(candidate, plainColon[2].trim());
      }
    }
  }

  return build(null, text);
}

/** Extracts unique sorted lowercase kebab-case icon slugs from `<!-- icon: name -->` comments. */
export function extractChangelogIconNames(markdown: string): string[] {
  const names = new Set<string>();
  ICON_COMMENT_RE.lastIndex = 0;
  for (const match of markdown.matchAll(ICON_COMMENT_RE)) {
    names.add(match[1].toLowerCase());
  }
  return [...names].sort();
}

function stripComments(text: string): string {
  return text.replace(HTML_COMMENT_RE, (match) => (SINGLE_ICON_COMMENT_RE.test(match) ? match : ""));
}

function sortAndMergeGroups(groups: ChangelogGroup[]): ChangelogGroup[] {
  const byKind = new Map<ChangeKind, ChangelogGroup>();
  for (const group of groups) {
    if (group.items.length === 0) continue;
    const existing = byKind.get(group.kind);
    if (existing) {
      existing.items.push(...group.items);
    } else {
      byKind.set(group.kind, {
        kind: group.kind,
        title: group.title,
        items: [...group.items],
      });
    }
  }
  return [...byKind.values()].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
  );
}

/** Parses the Markdown body beneath a version `##` heading into structured sections. */
export function parseReleaseBody(
  markdown: string,
  options?: ParseChangelogOptions,
): Omit<ChangelogRelease, "version" | "date"> {
  const cleaned = stripComments(markdown.replace(/\r\n/g, "\n"));
  const lines = cleaned.split("\n");

  let notice: string | null = null;
  const intro: string[] = [];
  const groups: ChangelogGroup[] = [];

  let activeGroup: { kind: ChangeKind; title: string; rawItems: string[] } | null = null;
  let paragraphLines: string[] = [];
  let sawAnyGroup = false;
  let sawFirstParagraph = false;

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join(" ").replace(ICON_COMMENT_RE, "").trim();
    paragraphLines = [];
    if (!joined) return;

    if (!sawAnyGroup) {
      const standalone = !sawFirstParagraph ? unwrapStandaloneBold(joined) : null;
      sawFirstParagraph = true;
      if (standalone) {
        notice = standalone;
      } else {
        intro.push(joined);
      }
    }
  };

  const flushGroup = () => {
    if (!activeGroup) return;
    if (activeGroup.rawItems.length > 0) {
      groups.push({
        kind: activeGroup.kind,
        title: activeGroup.title,
        items: activeGroup.rawItems.map((raw) => parseItem(raw, options)),
      });
    }
    activeGroup = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed === "") {
      flushParagraph();
      continue;
    }

    const h3 = H3_HEADING_RE.exec(trimmed);
    if (h3) {
      flushParagraph();
      flushGroup();
      sawAnyGroup = true;
      const headingText = h3[1].trim();
      const kind = normalizeKind(headingText);
      const isMapped = Object.prototype.hasOwnProperty.call(
        HEADING_KIND_MAP,
        headingText.toLowerCase(),
      );
      activeGroup = {
        kind,
        title: isMapped ? KIND_LABELS[kind] : headingText || KIND_LABELS[kind],
        rawItems: [],
      };
      continue;
    }

    const bullet = BULLET_RE.exec(trimmed);
    if (bullet && !CONTINUATION_INDENT_RE.test(rawLine)) {
      flushParagraph();
      if (!activeGroup) {
        sawAnyGroup = true;
        activeGroup = {
          kind: "known",
          title: "Changes",
          rawItems: [],
        };
      }
      activeGroup.rawItems.push(bullet[1].trim());
      continue;
    }

    if (activeGroup && activeGroup.rawItems.length > 0 && CONTINUATION_INDENT_RE.test(rawLine)) {
      const lastIndex = activeGroup.rawItems.length - 1;
      activeGroup.rawItems[lastIndex] = `${activeGroup.rawItems[lastIndex]} ${trimmed}`;
      continue;
    }

    if (activeGroup && activeGroup.rawItems.length > 0) {
      // Non-indented line after a bullet inside a group: treat as continuation paragraph only
      // when there was no group change; preserve text cleanly on the last item if still in group.
      const lastIndex = activeGroup.rawItems.length - 1;
      activeGroup.rawItems[lastIndex] = `${activeGroup.rawItems[lastIndex]} ${trimmed}`;
      continue;
    }

    paragraphLines.push(trimmed);
  }

  flushParagraph();
  flushGroup();

  return {
    notice,
    intro,
    groups: sortAndMergeGroups(groups),
  };
}

/** Parses a complete `CHANGELOG.md` document into structured releases (file order preserved). */
export function parseChangelog(
  markdown: string,
  options?: ParseChangelogOptions,
): ChangelogRelease[] {
  const normalized = stripComments(markdown.replace(/\r\n/g, "\n"));
  const lines = normalized.split("\n");
  const releases: ChangelogRelease[] = [];

  let current: { version: string; date: string | null; lines: string[] } | null = null;

  const commitCurrent = () => {
    if (!current) return;
    const body = parseReleaseBody(current.lines.join("\n"), options);
    releases.push({
      version: current.version,
      date: current.date,
      ...body,
    });
    current = null;
  };

  for (const line of lines) {
    const versionMatch = VERSION_SECTION_RE.exec(line.trim());
    if (versionMatch) {
      commitCurrent();
      current = {
        version: (versionMatch[1] ?? versionMatch[2]).trim(),
        date: versionMatch[3] ?? null,
        lines: [],
      };
      continue;
    }
    if (ANY_H2_RE.test(line.trim())) {
      commitCurrent();
      continue;
    }
    if (current) {
      current.lines.push(line);
    }
  }

  commitCurrent();
  return releases;
}

/** Converts pre-split changelog sections (for example from a Rust backend) into parsed releases. */
export function fromChangelogSections(
  sections: readonly RawChangelogSection[],
  options?: ParseChangelogOptions,
): ChangelogRelease[] {
  return sections.map((section) => ({
    version: section.version.replace(/^v/i, "").trim(),
    date: section.date?.trim() || null,
    ...parseReleaseBody(section.body, options),
  }));
}

/** Returns all releases up to and including `currentVersion`, sorted newest-first. */
export function releasesUpTo(
  releases: readonly ChangelogRelease[],
  currentVersion: string,
): ChangelogRelease[] {
  return [...releases]
    .filter((release) => compareVersions(release.version, currentVersion) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * Slices releases in `(fromVersion, toVersion]`, sorted newest-first.
 * Returns `[]` on a fresh install (`fromVersion` is null/empty) unless `includeCurrentIfUnseen` is set.
 */
export function releasesBetween(
  releases: readonly ChangelogRelease[],
  fromVersion: string | null | undefined,
  toVersion: string,
  options?: ReleasesBetweenOptions,
): ChangelogRelease[] {
  const from = fromVersion?.trim() || null;
  if (!from) {
    if (!options?.includeCurrentIfUnseen) return [];
    const current = releases.find((r) => compareVersions(r.version, toVersion) === 0);
    return current ? [current] : [];
  }
  if (compareVersions(from, toVersion) >= 0) return [];
  return releasesUpTo(releases, toVersion).filter(
    (release) => compareVersions(release.version, from) > 0,
  );
}

/** Parses inline Markdown (`**bold**`, `` `code` ``, `[text](url)`), sanitizing unsafe link schemes. */
export function parseInlineSpans(text: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  let cursor = 0;
  INLINE_TOKEN_RE.lastIndex = 0;

  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      spans.push({ kind: "text", text: text.slice(cursor, start) });
    }
    const [whole, bold, code, linkText, url] = match;
    if (bold !== undefined) {
      spans.push({ kind: "bold", text: bold });
    } else if (code !== undefined) {
      spans.push({ kind: "code", text: code });
    } else if (linkText !== undefined && url !== undefined) {
      if (isSafeWebUrl(url)) {
        spans.push({ kind: "link", text: linkText, url });
      } else {
        spans.push({ kind: "text", text: linkText });
      }
    }
    cursor = start + whole.length;
  }

  if (cursor < text.length) {
    spans.push({ kind: "text", text: text.slice(cursor) });
  }
  return spans;
}

/**
 * Returns `true` when a group qualifies for the bordered feature card layout:
 * it must be a `feature` group where every item has a non-empty extracted label.
 */
export function shouldRenderFeatureCards(group: ChangelogGroup): boolean {
  return (
    group.kind === "feature" &&
    group.items.length > 0 &&
    group.items.every((item) => item.label !== null && item.label.trim().length > 0)
  );
}

/**
 * Returns `true` when a group qualifies for the Option B2 Left-Rail layout:
 * any non-`feature`, non-`recap` group where every item has a non-empty extracted label.
 */
export function shouldRenderRailCards(group: ChangelogGroup): boolean {
  return (
    group.kind !== "feature" &&
    group.kind !== "recap" &&
    group.items.length > 0 &&
    group.items.every((item) => item.label !== null && item.label.trim().length > 0)
  );
}

/** Counts total items inside a release across all groups. */
export function countReleaseChanges(release: ChangelogRelease): number {
  return release.groups.reduce((sum, group) => sum + group.items.length, 0);
}

/** Aggregates item counts by `ChangeKind` across one or more releases, in display order. */
export function summarizeKinds(releases: readonly ChangelogRelease[]): KindSummary[] {
  const counts = new Map<ChangeKind, number>();
  for (const release of releases) {
    for (const group of release.groups) {
      counts.set(group.kind, (counts.get(group.kind) ?? 0) + group.items.length);
    }
  }
  return KIND_ORDER.filter((kind) => (counts.get(kind) ?? 0) > 0).map((kind) => ({
    kind,
    label: KIND_LABELS[kind],
    count: counts.get(kind) ?? 0,
  }));
}

/** Filters releases by category and case-insensitive text query across version, labels, and body. */
export function filterReleases(
  releases: readonly ChangelogRelease[],
  filter: ChangeKind | "all",
  query: string,
): ChangelogRelease[] {
  const normalizedQuery = query.trim().toLowerCase();
  const results: ChangelogRelease[] = [];

  for (const release of releases) {
    const versionMatches =
      normalizedQuery.length > 0 && release.version.toLowerCase().includes(normalizedQuery);
    const groups = release.groups
      .filter((group) => filter === "all" || group.kind === filter)
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (!normalizedQuery || versionMatches) return true;
          const labelMatch = item.label?.toLowerCase().includes(normalizedQuery) ?? false;
          const bodyMatch = item.body.toLowerCase().includes(normalizedQuery);
          return labelMatch || bodyMatch;
        }),
      }))
      .filter((group) => group.items.length > 0);

    if (groups.length > 0) {
      results.push({ ...release, groups });
    }
  }

  return results;
}

/** Formats a byte count with binary/decimal-friendly readability for download readouts. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
