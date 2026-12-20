# Changelog

All notable changes to `@fuzen/ui` follow Semantic Versioning (`Major.Minor.Patch`).

## 0.1.0 · 2026-12-20

### Features

- **Core Changelog Parser** - Added zero-dependency Markdown parser, inline span sanitizer, semver range slicer, category summary, and filter helpers under `@fuzen/ui/core`.
- **Entry Format Compatibility** - Prefers canonical `**Label** - Definition` (and en-dash `–`), while parsing legacy `**Label**: Body` (including `U+202F` and `：`) and optional plain `Label: Body` entries.
- **Shared CSS Tokens** - Added `@fuzen/ui/styles.css` with solid Surface defaults, `light-dark(...)` theming, Argus Semantic category hues, 2-column feature cards, dot-bulleted rows, smooth accordions, Reduced Motion support, and custom `data-tooltip` styling.
- **React 19 Components** - Added `WhatsNewModal` (Post-Update, History Browser, and 5-phase Update Offer), `WhatsNewAboutRow`, and `WhatsNewFallbackToast` under `@fuzen/ui/react`.
- **Vanilla DOM Renderers** - Added `createWhatsNewModal`, `mountWhatsNewModal`, `createWhatsNewAboutRow`, and `createWhatsNewFallbackToast` under `@fuzen/ui/vanilla` for non-React apps like Markdown BBCode.
