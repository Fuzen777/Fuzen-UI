import fs from "node:fs";
import path from "node:path";
import { ITEM_ICONS } from "../core/icons.js";
import { extractChangelogIconNames } from "../core/parser.js";

/** Virtual module ID provided by `fuzenChangelogIcons()`. */
export const VIRTUAL_CHANGELOG_ICONS_ID = "virtual:fuzen-changelog-icons";
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_CHANGELOG_ICONS_ID}`;

const ICON_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const ALIAS_EXPORT_RE =
  /export\s*\{\s*default(?:\s+as\s+\w+)?\s*\}\s*from\s*["']\.\/([a-z0-9-]+)\.(?:mjs|js)["']/;
const ALLOWED_SVG_TAGS = new Set([
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "ellipse",
]);
const SVG_WRAP_OPEN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

export interface FuzenChangelogIconsOptions {
  /** Changelog Markdown path(s) resolved relative to Vite `root`. Defaults to `["CHANGELOG.md"]`. */
  changelog?: string | readonly string[];
  /** Extra Lucide kebab-case icon names to always bundle alongside scanned changelog entries. */
  icons?: readonly string[];
  /** Additional directories to walk upward from when searching for `node_modules`. */
  searchDirs?: readonly string[];
}

/** Structural Vite plugin shape kept dependency-free for compatibility with Vite 5/6/7+. */
export interface FuzenVitePlugin {
  name: string;
  configResolved?: (config: { root: string }) => void;
  resolveId?: (id: string) => string | null;
  load?: (id: string) => string | null;
  configureServer?: (server: { watcher: { add: (file: string) => void } }) => void;
  handleHotUpdate?: (ctx: {
    file: string;
    server: {
      moduleGraph: {
        getModuleById: (id: string) => unknown;
        invalidateModule: (mod: never) => void;
      };
    };
  }) => void;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function normalizeStaticSvg(rawSvg: string): string | null {
  const match = /<svg\b[^>]*>([\s\S]*?)<\/svg>/i.exec(rawSvg);
  if (!match) return null;
  const openTag = match[0].slice(0, match[0].indexOf(">") + 1);
  const viewBoxMatch = /viewBox=["']([^"']+)["']/i.exec(openTag);
  const viewBox = viewBoxMatch ? escapeAttr(viewBoxMatch[1]) : "0 0 24 24";
  const inner = match[1].replace(/\r?\n\s*/g, "").trim();
  if (!inner) return null;
  return `<svg viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

function sliceBalancedArray(source: string, startIndex: number): string | null {
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "[") {
      depth++;
    } else if (ch === "]") {
      depth--;
      if (depth === 0) return source.slice(startIndex, i + 1);
    }
  }
  return null;
}

function parseJsString(source: string, index: number): { value: string; next: number } | null {
  const quote = source[index];
  if (quote !== '"' && quote !== "'") return null;
  let out = "";
  let i = index + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      const nextCh = source[i + 1];
      if (nextCh === undefined) return null;
      if (nextCh === "n") out += "\n";
      else if (nextCh === "r") out += "\r";
      else if (nextCh === "t") out += "\t";
      else out += nextCh;
      i += 2;
      continue;
    }
    if (ch === quote) return { value: out, next: i + 1 };
    out += ch;
    i++;
  }
  return null;
}

function skipWsAndCommas(source: string, index: number): number {
  let i = index;
  while (i < source.length && /[\s,]/.test(source[i])) i++;
  return i;
}

function parseLucideIconNodes(arrayLiteral: string): string | null {
  let i = skipWsAndCommas(arrayLiteral, 0);
  if (arrayLiteral[i] !== "[") return null;
  i++;

  const elements: string[] = [];

  while (i < arrayLiteral.length) {
    i = skipWsAndCommas(arrayLiteral, i);
    if (arrayLiteral[i] === "]") break;
    if (arrayLiteral[i] !== "[") return null;
    i++;

    i = skipWsAndCommas(arrayLiteral, i);
    const tagParsed = parseJsString(arrayLiteral, i);
    if (!tagParsed) return null;
    const tag = tagParsed.value.toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tag)) return null;
    i = skipWsAndCommas(arrayLiteral, tagParsed.next);

    if (arrayLiteral[i] !== "{") return null;
    i++;

    const attrs: string[] = [];
    while (i < arrayLiteral.length) {
      i = skipWsAndCommas(arrayLiteral, i);
      if (arrayLiteral[i] === "}") {
        i++;
        break;
      }

      let key: string;
      if (arrayLiteral[i] === '"' || arrayLiteral[i] === "'") {
        const keyParsed = parseJsString(arrayLiteral, i);
        if (!keyParsed) return null;
        key = keyParsed.value;
        i = keyParsed.next;
      } else {
        const keyMatch = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(arrayLiteral.slice(i));
        if (!keyMatch) return null;
        key = keyMatch[0];
        i += key.length;
      }

      i = skipWsAndCommas(arrayLiteral, i);
      if (arrayLiteral[i] !== ":") return null;
      i = skipWsAndCommas(arrayLiteral, i + 1);

      let value: string;
      if (arrayLiteral[i] === '"' || arrayLiteral[i] === "'") {
        const valParsed = parseJsString(arrayLiteral, i);
        if (!valParsed) return null;
        value = valParsed.value;
        i = valParsed.next;
      } else {
        const primMatch = /^[A-Za-z0-9._-]+/.exec(arrayLiteral.slice(i));
        if (!primMatch) return null;
        value = primMatch[0];
        i += primMatch[0].length;
      }

      if (key !== "key") {
        attrs.push(`${key}="${escapeAttr(value)}"`);
      }
    }

    i = skipWsAndCommas(arrayLiteral, i);
    if (arrayLiteral[i] !== "]") return null;
    i++;

    elements.push(`<${tag} ${attrs.join(" ")}/>`);
  }

  if (elements.length === 0) return null;
  return `${SVG_WRAP_OPEN}${elements.join("")}</svg>`;
}

function readLucideModuleSvg(iconsDir: string, iconName: string, depth = 0): string | null {
  if (depth > 3 || !ICON_SLUG_RE.test(iconName)) return null;
  const candidates = [
    path.join(iconsDir, `${iconName}.mjs`),
    path.join(iconsDir, `${iconName}.js`),
  ];
  let source: string | null = null;
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      source = fs.readFileSync(filePath, "utf8");
      break;
    }
  }
  if (!source) return null;

  const hasNode = /node:\s*\[/.test(source) || /__iconNode\s*=\s*\[/.test(source);
  if (!hasNode) {
    const aliasMatch = ALIAS_EXPORT_RE.exec(source);
    if (aliasMatch) {
      return readLucideModuleSvg(iconsDir, aliasMatch[1], depth + 1);
    }
    return null;
  }

  const nodeMatch = /node:\s*\[/.exec(source) ?? /__iconNode\s*=\s*\[/.exec(source);
  if (!nodeMatch) return null;
  const arrayLiteral = sliceBalancedArray(source, nodeMatch.index + nodeMatch[0].length - 1);
  if (!arrayLiteral) return null;
  return parseLucideIconNodes(arrayLiteral);
}

function collectAncestorNodeModules(searchRoots: readonly string[]): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  for (const startDir of searchRoots) {
    let current = path.resolve(startDir);
    while (true) {
      const candidate = path.join(current, "node_modules");
      const key = process.platform === "win32" ? candidate.toLowerCase() : candidate;
      if (!seen.has(key) && fs.existsSync(candidate)) {
        seen.add(key);
        results.push(candidate);
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }

  return results;
}

/**
 * Extracts a single Lucide icon SVG from `lucide-static`, `lucide-react`, or `lucide`
 * found under any ancestor `node_modules` directory of `searchRoots`.
 */
export function extractLucideSvgFromPackage(
  iconName: string,
  searchRoots: readonly string[],
): string | null {
  const normalized = iconName.trim().toLowerCase();
  if (!ICON_SLUG_RE.test(normalized)) return null;

  const nodeModulesDirs = collectAncestorNodeModules(searchRoots);
  for (const nmDir of nodeModulesDirs) {
    const staticFile = path.join(nmDir, "lucide-static", "icons", `${normalized}.svg`);
    if (fs.existsSync(staticFile)) {
      const svg = normalizeStaticSvg(fs.readFileSync(staticFile, "utf8"));
      if (svg) return svg;
    }

    const reactIconsDir = path.join(nmDir, "lucide-react", "dist", "esm", "icons");
    if (fs.existsSync(reactIconsDir)) {
      const svg = readLucideModuleSvg(reactIconsDir, normalized);
      if (svg) return svg;
    }

    const coreIconsDir = path.join(nmDir, "lucide", "dist", "esm", "icons");
    if (fs.existsSync(coreIconsDir)) {
      const svg = readLucideModuleSvg(coreIconsDir, normalized);
      if (svg) return svg;
    }
  }

  return null;
}

function normalizeFilePath(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/**
 * Vite plugin that scans `CHANGELOG.md` for `<!-- icon: <name> -->` comments and bundles
 * only the referenced Lucide SVGs into `virtual:fuzen-changelog-icons`.
 */
export function fuzenChangelogIcons(options: FuzenChangelogIconsOptions = {}): FuzenVitePlugin {
  let root = process.cwd();
  let changelogPaths: string[] = [];

  const getSearchRoots = () => [root, ...(options.searchDirs ?? [])];

  const computeModuleSource = (): string => {
    const requested = new Set<string>();
    for (const filePath of changelogPaths) {
      if (!fs.existsSync(filePath)) continue;
      const markdown = fs.readFileSync(filePath, "utf8");
      for (const name of extractChangelogIconNames(markdown)) {
        requested.add(name);
      }
    }
    for (const extra of options.icons ?? []) {
      const normalized = extra.trim().toLowerCase();
      if (ICON_SLUG_RE.test(normalized)) requested.add(normalized);
    }

    const searchRoots = getSearchRoots();
    const resolved: Record<string, string> = {};
    for (const name of [...requested].sort()) {
      const svg = extractLucideSvgFromPackage(name, searchRoots) ?? ITEM_ICONS[name] ?? null;
      if (svg) {
        resolved[name] = svg;
      }
    }

    return `export const changelogIcons = ${JSON.stringify(resolved)};\nexport default changelogIcons;\n`;
  };

  return {
    name: "fuzen-changelog-icons",
    configResolved(config) {
      root = config.root;
      const configured = options.changelog ?? ["CHANGELOG.md"];
      const list = Array.isArray(configured) ? configured : [configured];
      changelogPaths = list.map((entry) => path.resolve(root, entry));
    },
    resolveId(id) {
      if (id === VIRTUAL_CHANGELOG_ICONS_ID) return RESOLVED_VIRTUAL_ID;
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_ID) return computeModuleSource();
      return null;
    },
    configureServer(server) {
      for (const filePath of changelogPaths) {
        server.watcher.add(filePath);
      }
    },
    handleHotUpdate(ctx) {
      const changed = normalizeFilePath(ctx.file);
      if (changelogPaths.some((filePath) => normalizeFilePath(filePath) === changed)) {
        const mod = ctx.server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);
        if (mod) {
          ctx.server.moduleGraph.invalidateModule(mod as never);
        }
      }
    },
  };
}
