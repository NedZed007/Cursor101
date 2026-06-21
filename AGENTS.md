# AGENTS.md

## Cursor Cloud specific instructions

### What this project is
A single self-contained static web page: `index.html` (inline CSS + JS) plus two local images in `images/`. It renders a profile page and an interactive "ASX100 GTM territory" planner that computes annual Cursor bookings client-side. There is no backend, build step, package manager, or test suite.

### Running it (dev)
Serve the repo root over a static HTTP server and open `index.html` in a browser. Opening the file directly via `file://` also works, but a server is preferred so relative image paths and any future fetches behave correctly:

```
python3 -m http.server 8000   # then open http://localhost:8000/
```

### Notes / gotchas
- The planner auto-seeds and builds its table on page load (see the bottom of the `<script>` in `index.html`, calls `seedAccountsCsvFromAsx100()` then `buildTableFromTextarea()`), so the summary bar and table are already populated before you click anything. Clicking "Load / Refresh Accounts" rebuilds from the textarea; the visible effect only appears if you first change a control (e.g. plan or seats).
- Bookings math: `seats * pricePerSeatPerMonth * 12` per account. Default Teams ($40) × 50 seats × 100 accounts = $2,400,000.
- There is no lint, test, or build tooling. The only "build/run" is serving the static file.
