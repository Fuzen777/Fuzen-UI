---
type: Agent Instructions
---
# Fuzen-Kit

Shared UI and Tauri platform repository hosting `@fuzen/ui` (pinned GitHub Release `.tgz`) and `tauri-plugin-fuzen-*` crates (pinned Git tag), consumed by Fuzen's web-tech apps.

## Architecture

- **Zero runtime dependencies** (`dependencies: {}`). React 19 is an optional peer dependency so non-React apps can import `@fuzen/ui/core`, `@fuzen/ui/vanilla`, and `@fuzen/ui/styles.css`.
- **Tauri stays apart**: only `src/tauri/` may import `@tauri-apps/api` (an optional peer dependency, all of it in `windowHost.ts`), so the other entry points work in browsers and Electron. `src/core/titleBar.ts` holds what both title bar renderers share.
- **Title bar plugin** (`crates/tauri-plugin-fuzen-title-bar`): Snap Layouts, from a window of its own over the Maximize button. It must build without Tauri's `unstable` feature, which only `playground/desktop` turns on, and its command takes a `Webview`, since Tauri refuses `WebviewWindow` to a window with several web views. Without the plugin, Maximize must still work.
- **Notifications plugin** (`crates/tauri-plugin-fuzen-notifications`): zero-daemon coordinated desktop toast overlay (`WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`, `SHQueryUserNotificationState()` fullscreen/DND suppression, `FUZEN_TOAST_OVERLAY:<app-id>:<corner>` + `Local\FuzenToastOverlayLayout` stacking with `8 px` gap) and Windows `AppUserModelId` + broken Start Menu shortcut repair. Must build without Tauri's `unstable` feature.
- **Updater plugin** (`crates/tauri-plugin-fuzen-updater`): shared signed dual-target updater (`windows-x86_64` NSIS + `windows-x86_64-portable` ZIP in one `latest.json`), copy-kind detection, writability probe, disk staging with SHA-256 verification, atomic multi-file portable swap with rollback and locked-rename fallback, unfocused-idle + busy + fullscreen guards, failed-version suppression, and focus-free window restoration. Must build without Tauri's `unstable` feature.
- **No Tailwind requirement**: all styles live in `src/styles/styles.css` using `--fui-*` CSS variables and `light-dark(...)`.
- **Explicit `.js` extensions** on relative imports inside `src/` so emitted ESM works cleanly everywhere.
- **Design reference**: follows the workspace `DESIGN.md` (solid Surface by default, Argus Semantic category hues, custom `data-tooltip` tooltips — never native `title=`).
- **Changelog entries**: write entries as `**Label** - Definition` (never `**Label**: definition`). Major releases (`X.0.0`) may start with `### Recap`.
- **Versioning and releases**: Hybrid workflow via the shared `/release` skill and `.release.json` — normal dev commits bump the patch version in `package.json`, `package-lock.json`, `Cargo.toml` (`[workspace.package]`) and `Cargo.lock` without editing `CHANGELOG.md` or tagging. Releases and GitHub publishing (`workflow_dispatch` on `release.yml`) run only when the user invokes `/release`.

## Verification

Run before committing or tagging a release:

```bash
npm run check
```

(`typecheck` + `lint` + `test` + `build`).

After a change to the plugin, also run `npm run check:rust` on Windows (format + lint + test).

After a change to the title bar, open it in a real window with `npm run desktop` (`npm run desktop:several` for one web view per part). Without a real mouse: send `WM_NCHITTEST` (it answers 9, `HTMAXBUTTON`) and `WM_NCLBUTTONDOWN` / `WM_NCLBUTTONUP` to the `FUZEN_MAXIMIZE_BUTTON` child window, and drive the page through DevTools. The Snap Layouts flyout itself only shows under a real pointer.
