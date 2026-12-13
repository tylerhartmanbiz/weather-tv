# Notes for Claude

## Updates must be live whenever possible (the owner's standing rule)
The owner does not want to reinstall the APK. Put every change that *can* be live in `docs/`
(served by GitHub Pages and read by the TV at launch / Menu ☰):
`docs/index.html` (all screens), `docs/site-control.js` (remote on the video website),
`docs/site-nav.js` (script put into the website), `docs/browse.json` (home rows, built by
`browse.py` + `.github/workflows/browse.yml`), `docs/config-noclaude.json`.
`docs/videos.json` `allowedHosts` is a live list of extra hosts the app's page may reach
(currently Wikidata / Wikipedia / Wikimedia images for movie details and cast photos).
The app also takes live settings from `site-control.js` (`op=settings`: timeoutMin, sniff).
The app passes "page" events from `site-nav.js` (a request to `/__videotv_event__?n=<name>`
in the website) to the app's page as `{type:'page', name}`: used for autoplay (nearend/ended).
`browse.py` ranks with IMDb's datasets (datasets.imdbws.com) and writes `docs/browse/catalog.json`
for the app's own recommendations (For you / More like this).
Only touch `app/` when something truly cannot be done from `docs/`, say so up front, and
prefer adding a small generic capability to the app so later changes can be live again.

## Workflow
- Push finished changes straight to `main` (no PR, don't ask). `docs/` is live as soon as Pages deploys.
- Never open `docs/config-noclaude.json`.
