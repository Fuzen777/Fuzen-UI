# @fuzen/ui

Shared UI core, token-mapped CSS, React 19 components, and vanilla DOM renderers for Fuzen apps.

## Features

- Zero runtime dependencies; React 19 is an optional peer dependency.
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
    "@fuzen/ui": "https://github.com/Fuzen777/Fuzen-UI/releases/download/v0.2.0/fuzen-ui-0.2.0.tgz"
  }
}
```

## Entry Points

- `@fuzen/ui/core` — pure changelog parser, types, inline span sanitizer, icons, and tooltip host.
- `@fuzen/ui/styles.css` — self-contained CSS-variable stylesheet.
- `@fuzen/ui/react` — `WhatsNewModal`, `WhatsNewAboutRow`, `WhatsNewFallbackToast`, `ReleaseBody`, `VersionAccordion`.
- `@fuzen/ui/vanilla` — `createWhatsNewModal`, `mountWhatsNewModal`, `createWhatsNewAboutRow`, `createWhatsNewFallbackToast`.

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
npm run pack:release
```

## License

MIT
