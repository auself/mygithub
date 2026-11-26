# My Tools

A collection of independent browser-based utilities with a shared dashboard.

## Run
Open `index.html` in a modern browser. Bootstrap and Lucide load from jsDelivr. An internet connection is needed to load CDN assets; already-loaded scripts remain available while the page stays open.

## Structure
- `index.html` — dashboard shell
- `global/app.css` — shared styles and themes
- `global/app.js` — dashboard navigation and interactions
- `global/tools.js` — central category and tool registry
- `global/utils.js` — shared browser storage and helpers
- `global/api.js` — shared API request helper
- `assets/` — shared images, icons and fonts
- `vendor/` — optional local library copies
- `PDF Tools/` — independent PDF utilities

## Register a tool
Add an entry to `window.TOOLS` in `global/tools.js` with `id`, `name`, `category`, `description`, `keywords`, `icon`, `path`, and `status: "available"`. Only available tools appear in the catalogue.

## Principles
- Keep each tool independently runnable.
- Prefer client-side processing for user files.
- Never put private API keys in browser JavaScript.
- Validate uploaded files and render untrusted content safely.
- Pin CDN dependency versions.
- Test local-file storage behavior in target browsers; `file://` storage can vary.