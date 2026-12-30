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

- `8dc8911` (Dec 30 2026): the same files as `8c1487b`, live again while the preloading was rebuilt.
- Don't go back to `b161d93` / `ed48730`: first tries at preloading (sound without picture, black flashes).

## Preloading before Play
The app always draws the website opaque and on top, and its page can't go above it. So when a title
page opens, `docs/index.html` opens the website with a copy of the title page (copyScreen) that
site-nav.js draws over it; underneath it's clicked and paused at the start, really muted (soft 'hold').
Play lifts the copy (reveal, `op=scroll` dx=7654321 dy=1; soft 'go', then '' when a video runs).
Rule: sound only without the copy, and the copy goes as soon as any big video runs (max 10 s).
- Other keys work on the title page and the copy follows (followCopy, dy >= 100000).
- The TV is dark for 1-2 s while the website starts. That happens once, during the change from poster
  to title page (hush + the app's hint box with the title's name). Later (after Back, another season)
  nothing is loaded until Play is pressed. Too slow twice (slowMs) = no more preloading until restart.
- Only with a web engine that puts the script into the player's frame too (navFrames, Chrome 90+);
  otherwise it works as before the preloading.
- navscript may be 200000 characters in all: copyScreen shrinks its pictures.
- Pings: one = "click the middle", two = "it plays". site-control.js also clicks again by itself;
  site-nav.js drops clicks once the video runs. Commands before the "visible" event are lost.
- Button mode from the start (`startMode: 'buttons'` in site-control.js).

## New versions load by themselves
The app keeps its page alive when you leave with Home, and doesn't let the page reload itself. So
index.html looks for a newer version (Last-Modified) and runs it in a full-screen frame over itself
(startAgain), passing on siteEvent / onTvBack. The small date top right on the home screen = version.

## Testing on virtual devices: tvtest/
Pushing `docs/` or `tvtest/` to a `claude/**` branch runs `.github/workflows/tv-test.yml`: the TV's app
(built from 6436764) on Android 11 (old web engine) and 14, against a made-up website (never the real
one), used with the remote's keys (`tvtest/steps.sh`). Pictures, films and the log are its artifacts.
Change anything about opening / preloading / playing: run this before pushing to main.

## Quick start and the next-episode tab
site-nav.js sends one `.m3u8` ping when the player is ready for the middle click and one
when the movie plays (site-control.js clicks / unlocks then; the fixed times are the fallback).
The next episode is loaded by site-nav.js in a hidden, paused frame inside the website (2 min
before the end, or on the first Menu press) and switched to with the Tab key; two pings = switched,
one or none = not possible, then the website is closed and reopened as before.

## Workflow
- Push finished changes straight to `main` (no PR, don't ask). `docs/` is live as soon as Pages deploys.
- Never open `docs/config-noclaude.json`.
