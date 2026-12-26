# Fuzen-Kit (@fuzen/ui)

Shared UI core, token-mapped CSS, React 19 components, vanilla DOM renderers, and Tauri platform plugins for Fuzen apps.

## Features

- Zero runtime dependencies; React 19 and `@tauri-apps/api` 2 are optional peer dependencies.
- Title bar for Tauri windows, with Windows' Snap Layouts.
- Zero Tailwind dependency; styled via `--fui-*` CSS custom properties and `light-dark(...)`.
- Solid Surface by default, inheriting each host app's backdrop setting.
- Argus Semantic category hues (Features Green, Improved Amber, Fixed Blue, Breaking Red, Upgrading Purple, Known/Other Muted).
- Canonical `**Label** - Definition` bullet-row rendering with backward-compatible legacy colon parsing.
- Custom `data-tooltip` tooltip host (no native `title=` attributes).
- Reduced Motion support via `prefers-reduced-motion` and `reducedMotion` / `data-fui-reduced-motion`.

## Install (Pinned Release Tarball)

On npm 12+, add `allow-remote=root` to your consuming project's `.npmrc` so npm permits direct URL dependencies from `package.json` while keeping transitive remote URLs blocked:

```ini
allow-remote=root
```

```json
{
  "dependencies": {
    "@fuzen/ui": "https://github.com/Fuzen777/Fuzen-Kit/releases/download/v0.2.0/fuzen-ui-0.2.0.tgz"
  }
}
```

## Entry Points

- `@fuzen/ui/core` — pure changelog parser, types, inline span sanitizer, curated Lucide icons + registry, color math/parsing/positioning helpers, `NotificationStore`, theme button logic, data-location helpers, and tooltip host.
- `@fuzen/ui/styles.css` — self-contained CSS-variable stylesheet (What's New, Color Picker Popover, Style A2 Notifications, History drawer, Tooltip, Title Bar, Data Location Switcher).
- `@fuzen/ui/react` — `WhatsNewModal`, `WhatsNewAboutRow`, `WhatsNewFallbackToast`, `DataLocationRow`, `ReleaseBody`, `KindHeader`, `KindPill`, `VersionAccordion`, `ColorPickerPopover`, `ToastProvider`, `useToast`, `ToastCard`, `NotificationBell`, `NotificationHistoryDrawer`.
- `@fuzen/ui/vanilla` — `createWhatsNewModal`, `mountWhatsNewModal`, `createWhatsNewAboutRow`, `createWhatsNewFallbackToast`, `createDataLocationRow`, `createColorPickerPopover`, `mountColorPickerPopover`, `createToastHost`, `createNotificationHistoryDrawer`.
- `@fuzen/ui/vite` — `fuzenChangelogIcons` Vite plugin to extract only the Lucide icons referenced in `CHANGELOG.md` (supports `lucide-react`, `lucide`, and `lucide-static`).
- `@fuzen/ui/tauri/react` — `TitleBar`, `WindowControls`, `ThemeButton`, `ToastOverlay`, and desktop notification helpers. Needs `@tauri-apps/api`.
- `@fuzen/ui/tauri/vanilla` — `mountTitleBar`, `mountWindowControls`, `mountThemeButton`, `mountToastOverlay`, and desktop notification helpers. Needs `@tauri-apps/api`.

## Optional Per-Item Changelog Icons

Any changelog bullet may include a hidden HTML comment naming a Lucide icon (invisible on GitHub Releases and Markdown viewers):

```markdown
- **Translate Page** - Shows Japanese text in English. <!-- icon: languages -->
```

Built-in curated icons (`ITEM_ICON_NAMES`) work with zero configuration. To unlock the full Lucide catalog at build time with zero runtime bloat, add the Vite plugin:

```ts
// vite.config.ts
import { fuzenChangelogIcons } from "@fuzen/ui/vite";

export default defineConfig({
  plugins: [react(), fuzenChangelogIcons({ changelog: "../CHANGELOG.md" })],
});
```

```ts
// main.ts / main.tsx
import { registerChangelogIcons } from "@fuzen/ui/core";
import changelogIcons from "virtual:fuzen-changelog-icons";

registerChangelogIcons(changelogIcons);
```

You can also pass `icons={changelogIcons}` or a custom `resolveIcon` callback directly to `WhatsNewModal`, `ReleaseBody`, or `createWhatsNewModal`. Add `@fuzen/ui/vite/client` to `tsconfig.json` `types` (or reference it in a `.d.ts` file) for module typing.

## Title Bar

For a Tauri 2 window with `"decorations": false`. The empty space of the bar moves the window, and a double-click there maximizes or restores it.

1. Add the plugin to `src-tauri/Cargo.toml`, with the same version as the npm package. Snap Layouts need it; without it, everything else works.

   ```toml
   tauri-plugin-fuzen-title-bar = { git = "https://github.com/Fuzen777/Fuzen-Kit", tag = "vX.Y.Z" }
   ```

2. Register it:

   ```rust
   tauri::Builder::default().plugin(tauri_plugin_fuzen_title_bar::init())
   ```

3. Allow what the bar does in `src-tauri/capabilities`:

   ```json
   "core:default",
   "core:window:allow-minimize",
   "core:window:allow-toggle-maximize",
   "core:window:allow-close",
   "core:window:allow-start-dragging",
   "fuzen-title-bar:default"
   ```

4. Draw the bar, and call `attachTooltipHost()` once unless the app already shows `data-tooltip` itself:

   ```tsx
   <TitleBar
     height={56}
     left={<AppName />}
     center={<SearchBox />}
     right={<ThemeButton theme={theme} onChange={saveTheme} />}
   />
   ```

   ```js
   const bar = mountTitleBar(document.querySelector("header"), {
     height: "auto",
     themeButton: { theme, onChange: saveTheme },
   });
   bar.setTheme("dark"); // when it's picked elsewhere
   ```

- **Slots**: `left` takes the remaining room, `center` stays in the middle while it fits, and `right` sits before the window buttons. `mountTitleBar` without slots keeps what the element already holds.
- **Two pieces**: for a bar split between a sidebar and the content, give the sidebar's piece `windowControls={false}`.
- **Close** only asks the window to close, so the app's own handling still decides.
- **Theme icons**: Lucide's Sun, Moon and Sun-Moon, replaceable with `icons`.
- **Several web views** in one window are supported.
- **Drawers and full-window panels** should start below the bar. The plugin's window stays over Maximize, so a click on anything drawn there maximizes the window.

## Notifications

Unified Style A2 toast stack (12 px radius, single 1 px border, no side stripe, 5% amber wash on Warning, 6% red wash on Error, Compact density, bare lead icon, 2 px bottom countdown rail, silent by default), right slide-over Notification History drawer, and optional zero-daemon coordinated desktop overlay.

- **In-app (React)**: Wrap the app root in `<ToastProvider bottomOffset={16}>`, push toasts via `useToast().show(...)`, and mount `<NotificationBell />` + `<NotificationHistoryDrawer />` strictly below the title bar.
- **In-app (Vanilla)**: Call `createToastHost()` and `createNotificationHistoryDrawer()`.
- **Desktop overlay (Tauri 2)**: Add `tauri-plugin-fuzen-notifications = { git = "https://github.com/Fuzen777/Fuzen-Kit", tag = "vX.Y.Z" }`, grant `"fuzen-notifications:default"` in capabilities for both the main window and `"fuzen-toast-overlay"`, and render `<ToastOverlay />` (or `mountToastOverlay`) inside the overlay route (`index.html?window=fuzen-toasts`). Simultaneous overlays from different Fuzen apps stack with an 8 px gap using `Local\FuzenToastOverlayLayout` and `FUZEN_TOAST_OVERLAY:<app-id>:<corner>` discovery — zero background daemon required.

## Updater

Shared signed dual-target updater (`windows-x86_64` per-user NSIS + `windows-x86_64-portable` ZIP in one `latest.json`) with a 4-level segmented control (`Manual | Notify | Download | Auto`).

- **Tauri 2 plugin**: Add `tauri-plugin-fuzen-updater = { git = "https://github.com/Fuzen777/Fuzen-Kit", tag = "vX.Y.Z" }`, call `handle_startup_args()` before the single-instance lock, register with `tauri_plugin_fuzen_updater::Builder::new().register(builder)` when `plugins.updater` is configured (or `.plugin(builder.build())` with lazy registration / `.with_host_updater()` if registering `tauri-plugin-updater` yourself), and grant `"fuzen-updater:default"` in capabilities.
- **Orphaned installation recovery**: On Windows, `uninstall.exe` is cross-checked against `HKCU`/`HKLM` Uninstall registry keys. If Windows no longer lists the folder as installed (for example after reinstalling Windows or moving the folder), the updater reports `copyKind: "orphanedInstall"` and exposes `switch_to_portable` (writes `.meta.json` and removes the orphaned `uninstall.exe`) and `repair_installation` (downloads the latest signed NSIS installer and launches it interactively).
- **React / Vanilla UI**: Pass `updater` to `WhatsNewAboutCard` / `createWhatsNewAboutCard` (Option A Unified About & Updates Card) and mount the opt-in `TitleBarUpdateButton` / `createTitleBarUpdateButton` (Option B icon + dot) wired via `useFuzenUpdater` or `createUpdaterController`.

## Launch Helpers (`fuzen-launch`)

Pure-Rust crate (zero Tauri dependency) shared across desktop apps, CLI tools, and `tauri-plugin-fuzen-updater`:

- **Auto-de-elevation (`deelevate`)**: Drops accidental administrator elevation on Windows launch using the non-elevated Explorer shell token (`CreateProcessWithTokenW`), with configurable CLI flag and env-var opt-outs.
- **Unified `.meta.json` (`meta`)**: Stores `schemaVersion`, `installKind`, `dataLocation`, and `_note` beside the app root (preserving unknown keys), verifies `uninstall.exe` against the Windows Uninstall registry, auto-migrates and cleans up legacy `.portable.txt` / `Portable.txt`, resolves nested `cli\` / `lib\` roots, and standardizes portable storage on adjacent `data\`.
- **Data location switcher (`data_mover` + `DataLocationRow` / `createDataLocationRow`)**: Safe restart-to-move handoff (`--move-data local|appdata <pid>`) with 30 s PID + exe-name wait, WebView2 cache cleanup, `.partial` copy + atomic rename, `.removing` cleanup, `error.log` append on merge, and legacy folder migration (`portable-data\`, `Data\`).

## Customization

Override any `--fui-*` token in your app stylesheet to plug in your app's signature color and theme tokens:

```css
:root {
  --fui-sig-fill: #236e98;
  --fui-sig-fill-hover: #2a7aa8;
  --fui-sig-text: #79b4da;
}
```

## Development

```bash
npm install
npm run dev       # local playground
npm run check     # typecheck + lint + test + build
npm run check:rust # Tauri plugins: format + lint + test (Windows)
npm run desktop   # the title bar in a real window
npm run desktop:several # the same, with a web view for each part of the window
npm run pack:release
```

## License

MIT
