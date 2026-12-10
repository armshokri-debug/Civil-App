# CIVIL

Independent Qeshm construction-services pilot built with React and Vite. GitHub Actions validates the editable app in `civil-app/` and publishes it to [GitHub Pages](https://armshokri-debug.github.io/Civil-App/). The original ZIP and standalone HTML are historical previews.

## Development

From `civil-app/`, run `npm ci`, `npm test`, and `npm run build -- --base=./`. The Pages workflow runs `tests/browser-acceptance.mjs` with Playwright 1.58.2 in both Chromium and WebKit.

V3 uses a locally hosted Vazirmatn font and an original generated villa concept inspired by the approved Qeshm visual reference. The villa image is illustrative and has responsive 640 and 1200 px WebP versions.

Projects, service requests, favorites, cart, conversations and profiles are stored in the browser. Listings and prices are sample data. The cost estimator uses the entered rates. The assistant provides preset guidance. Live payments, outbound messaging, authentication and AI integration are outside this demo. CIVIL does not connect to Pure Function infrastructure.

## Engineering foundation
See [civil-app/ARCHITECTURE.md](civil-app/ARCHITECTURE.md). Pull requests validate without deploying; main is published only after CI passes. The asset manifest pins committed local media; CI does not import images or push changes back to the repository.
