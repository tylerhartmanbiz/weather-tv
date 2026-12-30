# Notes for Claude

## Everything must be live: NO app reinstalls, ever (the owner's standing rule)
The owner will not download or reinstall the APK again. Every feature must work with the app
already on the TV (built Nov 27 2026, commit 6436764, or the Nov 26 one). Never ship something
that needs a newer APK: find a way with what that app already offers (below), even if roundabout.
App changes may still be pushed for the future, but nothing may depend on them. Put every change that *can* be live in `docs/`
(served by GitHub Pages and read by the TV at launch / Menu ☰):
`docs/index.html` (all screens), `docs/site-control.js` (remote on the video website),
`docs/site-nav.js` (script put into the website), `docs/browse.json` (home rows, built by
`browse.py` + `.github/workflows/browse.yml`), `docs/config-noclaude.json`.
`docs/videos.json` `allowedHosts` is a live list of extra hosts the app's page may reach
(currently Wikidata / Wikipedia / Wikimedia images for movie details and cast photos).
The app also takes live settings from `site-control.js` (`op=settings`: timeoutMin, sniff).
Newer APKs (Dec 2026, not installed) also pass `/__videotv_event__?n=<name>` as `{type:'page'}`
events; site-nav.js sends both, the page handles both.
`browse.py` ranks with IMDb's datasets (datasets.imdbws.com) and writes `docs/browse/catalog.json`
for the app's own recommendations (For you / More like this).
What the installed app offers the live files: api/fetch (data hosts), api/store, api/open,
api/site ops (hello, center, cursor, move, tap, down, up, scroll, hint, close, focus, navscript,
key, settings), site-nav.js injected into every frame of the website, events to the app's page
(shown, visible, loaded, key, checking, rejected, result), and docs/videos.json allowedHosts.
Website -> app's page signals (every app version): site-nav.js requests a non-existent
`https://tylerhartmanbiz.github.io/weather-tv/signal/<name>-<time>-<i>.m3u8`; the app notices
every .m3u8 request, checks it, rejects it (404) and sends "checking" to the page (autoplay
uses three in a row). Never use .mp4 for this (an .mp4 is accepted without being fetched) and
never create files under docs/signal/.

## Restore points (the owner may say "go back")
- `8c1487b` (Dec 30 2026): last version before the quick start / hidden next-episode tab. To go
  back: restore `docs/index.html`, `docs/site-control.js`, `docs/site-nav.js` from it, push to main.
  (Softer: `quickStart: false` in `docs/site-control.js` brings back only the old waiting times.)

- `d3e62ad` (Dec 30 2026): quick start + next-episode tab, before preloading behind a copy of the
  title page. (Softer: `PRELOAD.on = false` in `docs/index.html` turns only the preloading off.)

- `b161d93` (Dec 30 2026): first version of the preloading (lost the preload when Play was pressed early).

## Preloading before Play
The app always draws the website opaque and on top. So while Play has the focus on a title page,
`docs/index.html` opens the website with a copy of the title page (copyScreen) that site-nav.js draws
over it (PRE); underneath it's muted, clicked and paused at the start. Play lifts the copy (reveal,
sent as `op=scroll` dx=7654321). Keys go to the title page meanwhile (preKey); any key that leaves
Play closes the website. navscript may be 200000 characters in all: copyScreen shrinks its pictures.
Title details are fetched while a poster has the focus (remember/titleOnce), so the preload can start
at once. Play pressed early joins the running preload (or starts one, startPreload(true)); the copy
stays until the video runs (at most 12 s) and says Getting ready / Ready / Starting next to Play.
Pings: one = "click the middle" (repeated by site-nav.js while nothing plays), two = "it plays".
Commands sent before the website's "visible" event are lost. Test with a slow CPU and a late player.
Until the website answers, its view is empty (white), so site-control.js covers it with the hint box.

## Quick start and the next-episode tab
site-nav.js sends one `.m3u8` ping when the player is ready for the middle click and one
when the movie plays (site-control.js clicks / unlocks then; the fixed times are the fallback).
The next episode is loaded by site-nav.js in a hidden, paused frame inside the website (2 min
before the end, or on the first Menu press) and switched to with the Tab key; two pings = switched,
one or none = not possible, then the website is closed and reopened as before.

## Workflow
- Push finished changes straight to `main` (no PR, don't ask). `docs/` is live as soon as Pages deploys.
- Never open `docs/config-noclaude.json`.
