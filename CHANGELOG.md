# Changelog

All notable changes to `@fuzen/ui` follow Semantic Versioning (`Major.Minor.Patch`).

## 0.9.2 · 2026-12-26

### Improved

- **Compact Data Location Switcher** - `DataLocationRow` and `createDataLocationRow` now swap the toggle directly to Cancel / Restart & Move inline with zero extra height, display the active and target paths cleanly, and support an optional **Open Folder** button.
- **Inline About Header Status** - `WhatsNewAboutCard` and `createWhatsNewAboutCard` now show the version pill beside the app name and display quiet update statuses directly underneath instead of in a separate banner row.

## 0.9.0 · 2026-12-26

### Features

- **Shared Launch Helpers** - Added the pure-Rust `fuzen-launch` crate for automatic Windows de-elevation on launch, extensible `.meta.json` install metadata with legacy `.portable.txt` and `Portable.txt` migration, standardized adjacent `data\` folders, and safe restart-to-move data migration.
- **Data Location Switcher Row** - Added standalone `DataLocationRow` and `createDataLocationRow` Settings controls (`@fuzen/ui/react` and `@fuzen/ui/vanilla`) with active folder readout, inline Restart & Move confirmation, read-only folder guards, and move-error display.
- **Orphaned Installation Recovery** - The shared updater now verifies `uninstall.exe` against the Windows Uninstall registry so copies left behind after a Windows reinstall or folder move pause automatic NSIS updates and offer in-app **Switch to Portable** and verified interactive **Repair Install** actions in Settings → About.

### Improved

- **Unified Metadata Preservation** - Portable updates now preserve `.meta.json` alongside user data folders and store staged updates inside `data\updates` whenever local data storage is active.

## 0.8.3 · 2026-12-26

### Improved

- **Faster Background Update Timing** - Shortened the default updater startup check delay to 3 seconds with immediate download chaining once an update is found, lowered the default Auto-mode unfocused idle threshold to 30 seconds (checked every 5 seconds), and surfaced the configured idle duration dynamically in Settings → About.

## 0.8.2 · 2026-12-26

### Fixed

- **Updater Plugin Startup Deadlock** - Removed synchronous plugin registration inside `tauri-plugin-fuzen-updater` startup so desktop apps with `plugins.updater` configured no longer hang before creating their main window, and added `Builder::register(...)` alongside a safe lazy fallback.

## 0.8.1 · 2026-12-26

### Fixed

- **Full Changelog Scrolling** - What's New now scrolls smoothly all the way to the last entry in both React and plain JavaScript apps when many releases are listed.

## 0.8.0 · 2026-12-26

### Features

- **Shared Tauri Updater Plugin** - Added the `tauri-plugin-fuzen-updater` crate for signed per-user installed and portable updates from a single manifest, with copy-kind and writability detection, disk staging, atomic portable swapping with rollback, unfocused-idle and fullscreen guards, failed-version suppression, and silent background window restoration.
- **Shared Updater UI and Controllers** - Added a unified About and Updates card (`WhatsNewAboutCard` / `createWhatsNewAboutCard`) with a four-level segmented mode selector (`Manual`, `Notify`, `Download`, `Auto`), an opt-in minimal Title Bar update indicator, React and plain JavaScript Tauri controllers, and ready/result update toast builders.

### Improved

- **Repository Renamed to Fuzen-Kit** - Moved the repository to `Fuzen777/Fuzen-Kit` to reflect shared UI and Tauri platform crates while keeping `@fuzen/ui`, release tarball names, and `tauri-plugin-fuzen-*` crate names unchanged.

## 0.7.0 · 2026-12-26

### Features

- **Shared Icon Picker Popover** - Added a zero-dependency searchable Lucide icon picker popover for React and plain JavaScript with keyboard navigation, clear/default action, and custom tooltip support.
- **Milestone Notification Cards** - Added a tinted milestone toast variant with a status pill badge, inline summary count chips, clickable in-app routing, and an ascending three-note completion chime preset across React, plain JavaScript, and the Tauri desktop overlay plugin.

## 0.6.0 · 2026-12-25

### Features

- **Shared Context Menu** - Added a shared right-click context menu for React and plain JavaScript with keyboard navigation, submenus, viewport-aware positioning, and native right-click menu suppression.

### Improved

- **Frameless Title Bar Border Sync** - Automatically syncs Windows' native top caption border and dark-mode frame hint with the app's active title bar theme.

### Fixed

- **Desktop Notification Overlay Freezing** - Desktop notifications no longer freeze the overlay or host application when showing, resizing, clicking, or dismissing.
- **Overlay Shutdown Stability** - Clearing notifications when an app exits no longer triggers a shutdown error.

## 0.5.0 · 2026-12-25

### Features

- **Shared Color Picker Popover** - Added a zero-dependency color picker popover (`@fuzen/ui/react` and `@fuzen/ui/vanilla`) with a full-bleed saturation/brightness canvas, stacked hue slider, segmented HEX/RGB/HSL inputs, smart Copy and Paste detection, adaptive contrast-normalized split swatch, and optional presets/reset footer, backed by pure color math helpers under `@fuzen/ui/core`.
- **Shared Notifications System** - Added unified Style A2 toast notifications (`12 px` radius, no side stripe, subtle Warning/Error wash, `2 px` countdown rail, silent default, burst coalescing, global hover pause, and async Undo/Retry states) along with a Notification Bell and right slide-over Notification History drawer for both React and plain JavaScript.
- **Tauri Desktop Toast Overlay** - Added the zero-daemon `tauri-plugin-fuzen-notifications` plugin (`@fuzen/ui/tauri/react` and `@fuzen/ui/tauri/vanilla`) for floating desktop notifications that coordinate stacking across simultaneous Fuzen apps, suppress during fullscreen or Do Not Disturb, and manage Windows `AppUserModelId` registration and Start Menu shortcut repair.

### Improved

- **Scoped Tooltip Hosting** - Scoped tooltip containers now prevent duplicate tooltips when a document-level tooltip host is also active, and stay quiet while dragging color sliders.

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
