import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  VIRTUAL_CHANGELOG_ICONS_ID,
  extractLucideSvgFromPackage,
  fuzenChangelogIcons,
} from "../src/vite/index.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fuzen-ui-vite-"));
  tempDirs.push(dir);
  return dir;
}

function writeFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("extractLucideSvgFromPackage", () => {
  it("extracts and normalizes lucide-static SVG files", () => {
    const root = makeTempDir();
    writeFile(
      path.join(root, "node_modules/lucide-static/icons/rocket.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" class="lucide"><path d="M5 12h14"/></svg>',
    );

    const svg = extractLucideSvgFromPackage("rocket", [root]);
    expect(svg).toBe(
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
    );
  });

  it("extracts lucide-react v1.12 __iconNode, v1.82 __iconData.node, and follows alias re-exports", () => {
    const root = makeTempDir();
    const iconsDir = path.join(root, "node_modules/lucide-react/dist/esm/icons");

    writeFile(
      path.join(iconsDir, "legacy-icon.mjs"),
      `const __iconNode = [\n  ["path", { d: "M1 1l2 2", key: "abc" }],\n  ["circle", { cx: "12", cy: "12", r: "4", key: "def" }]\n];\nexport { __iconNode };`,
    );
    writeFile(
      path.join(iconsDir, "modern-icon.mjs"),
      `const __iconData = {\n  name: "modern-icon",\n  size: 24,\n  node: [\n    ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2", key: "k1" }]\n  ]\n};\nexport { __iconData };`,
    );
    writeFile(
      path.join(iconsDir, "alias-icon.mjs"),
      `export { default } from './modern-icon.mjs';`,
    );

    expect(extractLucideSvgFromPackage("legacy-icon", [root])).toBe(
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 1l2 2"/><circle cx="12" cy="12" r="4"/></svg>',
    );
    expect(extractLucideSvgFromPackage("modern-icon", [root])).toBe(
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/></svg>',
    );
    expect(extractLucideSvgFromPackage("alias-icon", [root])).toBe(
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/></svg>',
    );
  });

  it("rejects invalid slugs / traversal attempts and returns null when missing", () => {
    const root = makeTempDir();
    expect(extractLucideSvgFromPackage("../secret", [root])).toBeNull();
    expect(extractLucideSvgFromPackage("missing-icon", [root])).toBeNull();
  });
});

describe("fuzenChangelogIcons Vite plugin", () => {
  it("bundles package-extracted icons and built-in fallbacks while skipping unknown names", () => {
    const root = makeTempDir();
    writeFile(
      path.join(root, "node_modules/lucide-react/dist/esm/icons/anchor.mjs"),
      `const __iconNode = [["circle", { cx: "12", cy: "5", r: "3", key: "a" }]];`,
    );
    writeFile(
      path.join(root, "CHANGELOG.md"),
      `## 1.0.0 · 2026-12-25
### Features
- **Pinned** - Uses package icon. <!-- icon: anchor -->
- **Translate** - Uses built-in fallback. <!-- icon: languages -->
- **Unknown** - Silently skipped. <!-- icon: does-not-exist-999 -->
`,
    );

    const plugin = fuzenChangelogIcons({ changelog: "CHANGELOG.md" });
    plugin.configResolved?.({ root });
    const resolvedId = plugin.resolveId?.(VIRTUAL_CHANGELOG_ICONS_ID);
    expect(resolvedId).toBe(`\0${VIRTUAL_CHANGELOG_ICONS_ID}`);

    const code = plugin.load?.(resolvedId ?? "");
    expect(code).toContain('export const changelogIcons = ');
    expect(code).toContain('"anchor":');
    expect(code).toContain('"languages":');
    expect(code).not.toContain('"does-not-exist-999"');
  });
});
