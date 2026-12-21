# Changelog

All notable changes to `@fuzen/ui` follow Semantic Versioning (`Major.Minor.Patch`).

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
