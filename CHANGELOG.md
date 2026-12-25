# Changelog

All notable changes to `@fuzen/ui` follow Semantic Versioning (`Major.Minor.Patch`).

## 0.4.0 · 2026-12-25

### Features

- **Left-Rail Change Cards** - Labeled entries outside Features now render in a two-column left-rail layout with a semantic accent bar, collapsing to one column on narrow views and spanning full width when a section has a single item.
- **Optional Per-Item Icons** - Changelog entries can include a hidden `<!-- icon: name -->` comment to display an inline title icon that lights up in the category color on hover, backed by a built-in curated Lucide set and a new `@fuzen/ui/vite` plugin for bundling any referenced Lucide icon at build time.

### Improved

- **Icon and Divider Headers** - Category headers now pair a semantic icon, tinted count badge, and hairline divider rule, with matching icons on summary pills and History filter chips.
- **Priority Section Order** - Upgrading and Breaking sections now appear ahead of Features (right below Recap on major releases) so action-required changes stand out first.
- **Single-Item Feature Cards** - A Features section with one labeled entry now spans full width instead of sitting half-width.

## 0.3.1 · 2026-12-24

### Improved

- **Tooltip Arrow** - Tooltips point at what they name with an arrow. When a tooltip has several lines, the first one stands out and the others are softer.

### Fixed

- **Tooltips Near the Window's Edge** - A tooltip shown right after another one near the right edge no longer comes out misplaced.

## 0.3.0 · 2026-12-24

### Features

- **Shared Title Bar** - Tauri apps can draw one shared title bar with left, center and right slots, window buttons and a theme button. It comes for React under `@fuzen/ui/tauri/react` and for plain JavaScript under `@fuzen/ui/tauri/vanilla`.
- **Snap Layouts** - Hovering Maximize on Windows 11 opens Snap Layouts, once the app adds the new `tauri-plugin-fuzen-title-bar` plugin. It also works in windows with several web views.

### Improved

- **Multi-Line Tooltips** - Tooltips keep the line breaks in their text.

### Fixed

- **Tooltips Under Reduced Motion** - Tooltips disappear again when Reduced Motion is on, instead of staying on screen.

## 0.2.0 · 2026-12-21

### Features

- **Major Release Recap Drawer** - Added first-class `Recap` support ordered above `Features` and rendered inside a collapsible Milestone Drawer (expanded by default) with a signature top hairline and two-column Surface Mini-Cards that gracefully fall back for unlabeled legacy bullets.
- **Dynamic Category Filters** - History Browser filter chips now show only categories present in the loaded changelog (while keeping `Upgrading` supported whenever a release uses it).

## 0.1.1 · 2026-12-21

### Fixed

- **Valid CSS `light-dark()` Tokens** - Replaced non-color `light-dark()` arguments on `--fui-badge-text-mix`, `--fui-shadow-float`, and `--fui-tooltip-shadow` with valid CSS so category pill label tints and shadows render consistently in both dev and LightningCSS production builds.

## 0.1.0 · 2026-12-20

### Features

- **Core Changelog Parser** - Added zero-dependency Markdown parser, inline span sanitizer, semver range slicer, category summary, and filter helpers under `@fuzen/ui/core`.
- **Entry Format Compatibility** - Prefers canonical `**Label** - Definition` (and en-dash `–`), while parsing legacy `**Label**: Body` (including `U+202F` and `：`) and optional plain `Label: Body` entries.
- **Shared CSS Tokens** - Added `@fuzen/ui/styles.css` with solid Surface defaults, `light-dark(...)` theming, Argus Semantic category hues, 2-column feature cards, dot-bulleted rows, smooth accordions, Reduced Motion support, and custom `data-tooltip` styling.
- **React 19 Components** - Added `WhatsNewModal` (Post-Update, History Browser, and 5-phase Update Offer), `WhatsNewAboutRow`, and `WhatsNewFallbackToast` under `@fuzen/ui/react`.
- **Vanilla DOM Renderers** - Added `createWhatsNewModal`, `mountWhatsNewModal`, `createWhatsNewAboutRow`, and `createWhatsNewFallbackToast` under `@fuzen/ui/vanilla` for non-React apps like Markdown BBCode.
