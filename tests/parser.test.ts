import { describe, expect, it } from "vitest";
import {
  compareVersions,
  filterReleases,
  formatBytes,
  fromChangelogSections,
  isSafeWebUrl,
  normalizeKind,
  parseChangelog,
  parseInlineSpans,
  parseItem,
  parseReleaseBody,
  releasesBetween,
  releasesUpTo,
  shouldRenderFeatureCards,
  summarizeKinds,
} from "../src/core/index.js";

describe("parseItem", () => {
  it("parses canonical /user-docs hyphen format", () => {
    expect(parseItem("**Fast Sync** - Syncs edits immediately.")).toEqual({
      label: "Fast Sync",
      body: "Syncs edits immediately.",
    });
  });

  it("parses canonical en-dash format", () => {
    expect(parseItem("**Fast Sync** – Syncs edits immediately.")).toEqual({
      label: "Fast Sync",
      body: "Syncs edits immediately.",
    });
  });

  it("parses legacy bold-colon formats including U+202F and full-width colon", () => {
    expect(parseItem("**Legacy**: old separator.")).toEqual({
      label: "Legacy",
      body: "old separator.",
    });
    expect(parseItem("**French Space**\u202F: narrow no-break space.")).toEqual({
      label: "French Space",
      body: "narrow no-break space.",
    });
    expect(parseItem("**Full Width**：CJK colon.")).toEqual({
      label: "Full Width",
      body: "CJK colon.",
    });
  });

  it("supports plain colon labels only when opted in and guards URLs/code", () => {
    expect(parseItem("Scan Inbox: right-click the icon.")).toEqual({
      label: null,
      body: "Scan Inbox: right-click the icon.",
    });
    expect(
      parseItem("Scan Inbox: right-click the icon.", { allowPlainColonLabel: true }),
    ).toEqual({
      label: "Scan Inbox",
      body: "right-click the icon.",
    });
    expect(
      parseItem("https://example.com: keep plain.", { allowPlainColonLabel: true }),
    ).toEqual({
      label: null,
      body: "https://example.com: keep plain.",
    });
    expect(
      parseItem("`code`: keep plain.", { allowPlainColonLabel: true }),
    ).toEqual({
      label: null,
      body: "`code`: keep plain.",
    });
  });

  it("does not extract mid-sentence bold phrases as labels", () => {
    expect(parseItem("Fixed **Settings** crash on startup.")).toEqual({
      label: null,
      body: "Fixed **Settings** crash on startup.",
    });
  });
});

describe("parseReleaseBody", () => {
  it("extracts standalone bold notice, intro, and sorts/merges groups", () => {
    const body = parseReleaseBody(`
<!-- through: abc1234 -->

**This release requires extension 0.5.13 or newer.**

First intro paragraph.

### Fixes

- **Bug One** - Fixed crash.

### Added

- **Feature One** - Added widget.

### Recap

- **Major Milestone** - Everything rebuilt cleanly.

### New

- **Feature Two** - Added shortcut.

### Breaking Changes

- **Old API** - Removed endpoint.
`);

    expect(body.notice).toBe("This release requires extension 0.5.13 or newer.");
    expect(body.intro).toEqual(["First intro paragraph."]);
    expect(body.groups.map((g) => g.kind)).toEqual(["recap", "feature", "fix", "breaking"]);
    expect(body.groups[1].items).toHaveLength(2);
  });

  it("does not treat a mixed bold paragraph as a standalone notice", () => {
    const body = parseReleaseBody("**Alpha** intro text **Beta**.\n\n### Fixes\n\n- Fixed bug.");
    expect(body.notice).toBeNull();
    expect(body.intro).toEqual(["**Alpha** intro text **Beta**."]);
  });

  it("handles indented bullet continuations and CRLF endings", () => {
    const body = parseReleaseBody(
      "### Improved\r\n\r\n- **Search** - Matches titles\r\n  and tags.\r\n",
    );
    expect(body.groups[0].items[0]).toEqual({
      label: "Search",
      body: "Matches titles and tags.",
    });
  });

  it("places unheaded bullets into Changes group", () => {
    const body = parseReleaseBody("- Plain item.");
    expect(body.groups).toEqual([
      { kind: "known", title: "Changes", items: [{ label: null, body: "Plain item." }] },
    ]);
  });
});

describe("parseChangelog & slicing", () => {
  const md = `# Changelog

## [0.3.0](https://example.com/0.3.0) - 2026-12-20

### Features

- **Big Feature** - Does something useful.

## 0.2.10 · 2026-12-18

### Fixed

- **Patch Fix** - Fixed typo.

## 0.2.9 - 2026-12-15

### Improved

- **Speed** - Faster load.

## 1.3 · 2026-12-12

### New

- Plain bullet.

## Unreleased notes

- Ignored.
`;

  it("parses all supported version header styles and skips non-version headings", () => {
    const parsed = parseChangelog(md);
    expect(parsed.map((r) => [r.version, r.date])).toEqual([
      ["0.3.0", "2026-12-20"],
      ["0.2.10", "2026-12-18"],
      ["0.2.9", "2026-12-15"],
      ["1.3", "2026-12-12"],
    ]);
  });

  it("compares two-part, three-part, and prerelease versions", () => {
    expect(compareVersions("1.3", "1.3.0")).toBe(0);
    expect(compareVersions("0.2.9", "0.2.10")).toBeLessThan(0);
    expect(compareVersions("1.0.0-alpha.1", "1.0.0-alpha.2")).toBeLessThan(0);
    expect(compareVersions("1.0.0-beta.1", "1.0.0")).toBeLessThan(0);
  });

  it("slices releasesBetween and suppresses fresh install by default", () => {
    const parsed = parseChangelog(md);
    expect(releasesBetween(parsed, null, "0.3.0")).toEqual([]);
    expect(
      releasesBetween(parsed, null, "0.3.0", { includeCurrentIfUnseen: true }).map((r) => r.version),
    ).toEqual(["0.3.0"]);
    expect(releasesBetween(parsed, "0.2.9", "0.3.0").map((r) => r.version)).toEqual([
      "0.3.0",
      "0.2.10",
    ]);
    expect(releasesBetween(parsed, "0.3.0", "0.3.0")).toEqual([]);
    expect(releasesUpTo(parsed, "0.2.10").map((r) => r.version)).toEqual(["0.2.10", "0.2.9"]);
  });

  it("converts pre-split backend sections via fromChangelogSections", () => {
    const releases = fromChangelogSections([
      { version: "v1.2.0", date: "2026-12-10", body: "### Added\n\n- **One** - Two." },
    ]);
    expect(releases[0].version).toBe("1.2.0");
    expect(releases[0].groups[0].items[0]).toEqual({ label: "One", body: "Two." });
  });
});

describe("helpers", () => {
  it("normalizes category headings", () => {
    expect(normalizeKind("Recap")).toBe("recap");
    expect(normalizeKind("Added")).toBe("feature");
    expect(normalizeKind("Performance")).toBe("improved");
    expect(normalizeKind("Bug Fixes")).toBe("fix");
    expect(normalizeKind("Breaking Changes")).toBe("breaking");
    expect(normalizeKind("Migration")).toBe("upgrade");
    expect(normalizeKind("Custom Heading")).toBe("known");
  });

  it("sanitizes unsafe inline links", () => {
    expect(isSafeWebUrl("https://github.com/Fuzen777/Fuzen-UI")).toBe(true);
    expect(isSafeWebUrl("javascript:alert(1)")).toBe(false);
    expect(parseInlineSpans("**Bold** `code` [Safe](https://example.com) [Bad](javascript:x)")).toEqual([
      { kind: "bold", text: "Bold" },
      { kind: "text", text: " " },
      { kind: "code", text: "code" },
      { kind: "text", text: " " },
      { kind: "link", text: "Safe", url: "https://example.com" },
      { kind: "text", text: " " },
      { kind: "text", text: "Bad" },
    ]);
  });

  it("decides feature cards strictly when every feature item is labeled", () => {
    expect(
      shouldRenderFeatureCards({
        kind: "feature",
        title: "Features",
        items: [{ label: "A", body: "One" }],
      }),
    ).toBe(true);
    expect(
      shouldRenderFeatureCards({
        kind: "feature",
        title: "Features",
        items: [
          { label: "A", body: "One" },
          { label: null, body: "Two" },
        ],
      }),
    ).toBe(false);
    expect(
      shouldRenderFeatureCards({
        kind: "fix",
        title: "Fixed",
        items: [{ label: "A", body: "One" }],
      }),
    ).toBe(false);
  });

  it("summarizes, filters, and formats bytes", () => {
    const releases = parseChangelog(`
## 1.0.0 · 2026-12-21
### Recap
- **Unified Flow** - One release workflow across all apps.
## 0.2.0 · 2026-12-20
### Features
- **Alpha** - Added search.
### Fixed
- **Beta** - Fixed sync.
## 0.1.0 · 2026-12-01
### Fixed
- **Gamma** - Fixed typo.
`);
    expect(summarizeKinds(releases)).toEqual([
      { kind: "recap", label: "Recap", count: 1 },
      { kind: "feature", label: "Features", count: 1 },
      { kind: "fix", label: "Fixed", count: 2 },
    ]);
    expect(filterReleases(releases, "fix", "typo").map((r) => r.version)).toEqual(["0.1.0"]);
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024 * 14)).toBe("14.0 KB");
    expect(formatBytes(1024 * 1024 * 28.4)).toBe("28.4 MB");
  });
});
