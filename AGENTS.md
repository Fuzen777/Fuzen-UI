---
type: Agent Instructions
---
# Fuzen-UI

Shared UI package (`@fuzen/ui`) consumed by Fuzen's web-tech apps as a pinned GitHub Release tarball (`.tgz`) or Git tag.

## Architecture

- **Zero runtime dependencies** (`dependencies: {}`). React 19 is an optional peer dependency so non-React apps can import `@fuzen/ui/core`, `@fuzen/ui/vanilla`, and `@fuzen/ui/styles.css`.
- **No Tailwind requirement**: all styles live in `src/styles/styles.css` using `--fui-*` CSS variables and `light-dark(...)`.
- **Explicit `.js` extensions** on relative imports inside `src/` so emitted ESM works cleanly everywhere.
- **Design reference**: follows the workspace `DESIGN.md` (solid Surface by default, Argus Semantic category hues, custom `data-tooltip` tooltips — never native `title=`).
- **Changelog entries**: write entries as `**Label** - Definition` (never `**Label**: definition`). Major releases (`X.0.0`) may start with `### Recap`.
- **Versioning and releases**: Hybrid workflow via the shared `/release` skill and `.release.json` — normal dev commits bump the patch version in `package.json` and `package-lock.json` without editing `CHANGELOG.md` or tagging. Releases and GitHub publishing (`workflow_dispatch` on `release.yml`) run only when the user invokes `/release`.

## Verification

Run before committing or tagging a release:

```bash
npm run check
```

(`typecheck` + `lint` + `test` + `build`).
