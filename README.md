# ratscroll

Userscripts that make Instagram on the web (instagram.com, mobile layout) usable without the slot machine:

- no Reels tab or Reels feed, and no swiping from one reel into the next
- no reels mixed into the home feed
- no ads and no suggested posts
- no "Use the app" banners, app-store links, deep links or notification prompts

**DMs keep working, and so does a single reel someone sends you.** That is the one rule every change has to keep.

Built for one person's iPhone (Safari + the Userscripts app). Native-app usage is handled separately with Screen Time.

---

## Install

| Platform | Manager | Notes |
|---|---|---|
| iPhone / iPad Safari | [Userscripts](https://apps.apple.com/app/userscripts/id1463298887) (open source, quoid) | Enable it in Settings → Apps → Safari → Extensions and allow instagram.com. Open a raw `.user.js` link in Safari, then tap **aA → Userscripts → Install**. Updates are manual: install the badge script so a prompt shows up. |
| Android | Firefox + Violentmonkey | Installs from the raw link and auto-updates from `@updateURL`. |
| Desktop (testing) | Edge/Chrome/Firefox + Violentmonkey | Use DevTools device mode with an iPhone preset and reload, so Instagram serves the mobile layout. |

| File | What it does |
|---|---|
| [`ratscroll.user.js`](https://raw.githubusercontent.com/ReadySetDive/ratscroll/main/ratscroll.user.js) | The filter. Runs at `document-start`, **inside the page** (`@inject-into page`, `@grant none`). |
| [`ratscroll-update-badge.user.js`](https://raw.githubusercontent.com/ReadySetDive/ratscroll/main/ratscroll-update-badge.user.js) | Optional. Checks GitHub once a day and shows a blue ⬆ in the bottom-left when a newer `@version` exists. Tapping it opens the raw file so Userscripts offers the update. Runs in the extension's content world, because it needs `GM.xmlHttpRequest`. |

---

## For agents patching this: read first

### Architecture (`ratscroll.user.js`, top to bottom)

1. **Data layer.** Wraps `JSON.parse` and `Response.prototype.json`. When a parsed payload contains `feed__timeline` / `injected_story_units`, it walks it and removes edges from `xdt_api__v1__feed__timeline__connection.edges` whose node is a reel, ad or suggestion (see `why()`). Items removed here never render, which is the whole point. **This is the primary mechanism for feed content.** It also covers the preloaded first page when Instagram parses it with `JSON.parse`.
2. **Navigation.** Wraps `history.pushState`/`replaceState` and listens for `popstate`. A capture-phase click listener cancels clicks on `/reels…` links and on `instagram://` / `intent://` deep links. `route()` sends any `/reels…` path to `/direct/inbox/`. Single reels at `/reel/{id}/` are **allowed on purpose**, because that is what a reel shared in a DM opens.
3. **CSS.** Hides links to `/reels` and the nav item with `svg[aria-label="Reels"]`. Defines `.nr-blank` (`visibility:hidden`) for the DOM fallback.
4. **DOM fallback (`sweep()`).** Catches whatever the data layer missed:
   - **Feed `<article>`s:** contains `a[href^="/reel/"]` → reel; a text node equal to `Ad`/`Sponsored`/`Paid partnership…`, or a CTA such as `Learn more` → ad; `Suggested for you` → suggested. Matches are **blanked in place** (`.nr-blank`) and keep their full height (see Lessons, below).
   - **App banners and links:** text like "Use the app" / "Open Instagram", or `href`s to the App Store, Play Store or deep links. `bar()` climbs to the nearest `position: fixed|sticky` ancestor, otherwise to the largest wrapper under 80px. It never climbs into anything containing `article, nav, main, [role=main], [role=feed], [role=dialog]`. The element is then removed with `display:none`.
   - **Dialogs ("Turn on notifications", "Add Instagram to your home screen"):** clicks **Not now / Cancel / Close** so Instagram itself removes the backdrop and scroll lock. Hiding the dialog is the fallback, after which `unlockScroll()` forces `overflow` back on.
5. **Reel jail.** Stops swiping from the reel you opened into "Suggested" reels:
   - (a) A vertical **scroll-snap** container that holds a `<video>` is frozen at its current `scrollTop`.
   - (b) **Full-screen reel = no scrolling.** While any `<video>` at least 85% of the viewport tall is on screen, capture-phase `touchmove`, `wheel` and `pointermove` listeners on `window` cancel the gesture. Feed videos are at most 4:5, about 75% of a phone's Safari viewport, so they aren't affected. Sheets over the reel, such as comments (a `[role=dialog]` that doesn't contain the video), still scroll. This covers the **DM reel viewer**, an overlay where the URL stays `/direct/t/{thread}/` and the header reads "‹ Suggested", without depending on any of its text. (v2.1 matched the "Send to chat" label instead. That was fragile and could have blocked DM scrolling. It was removed in v2.2.)
6. **Optional telemetry block (`OPT.noTelemetry`, off by default).** Wraps `fetch`, XHR and `sendBeacon`, and fakes success for URLs matching `TELEMETRY` (`logging_client_events`, `/ajax/bz`, `/ajax/logging`, `logging/falco`). Those patterns are guesses, so verify them in the Network tab. **Never block GraphQL "Seen" mutations**, because they drive read receipts and seen state. Risk: Meta uses some of these signals for bot detection, so expect occasional "confirm it's you" checks. Bans for passive blocking aren't known. Counted in `__noReels.telemetry`.
7. **Scheduling.** A `MutationObserver` calls `requestAnimationFrame(sweep)`, so it runs once per frame just before paint. A 1s `setInterval(sweep)` is the safety net.

### Debugging hooks

- `__noReels` in the page console gives `{ reel, ad, suggested, domFallback }` counters.
  - `undefined`: page-context injection failed (CSP or manager). Only CSS and DOM behavior that doesn't need page access might still work. Check the manager's injection mode.
  - Data counters at 0 while `domFallback` climbs: **Instagram renamed the feed fields.** Open a feed GraphQL response in the Network tab and update `why()` / `clean()`.
- Every element the script touches gets a `data-nr="<reason>"` attribute (`reel`, `ad`, `suggested`, `applink`, `apptext`, `prompt`) or `data-nr-jail="snap"`:
  ```js
  [...document.querySelectorAll('[data-nr],[data-nr-jail]')].map(e => [e.dataset.nr || e.dataset.nrJail, e.tagName, e.className.slice(0, 30)])
  ```
- Check the ad label on an ad: select any element in it and run `$0.closest('article').innerText.split('\n').slice(0, 3)`.

### Known URLs (mobile web, Dec 2026)

| Page | Path |
|---|---|
| Reels feed | `/reels/` → becomes `/reels/{shortcode}/` as you swipe |
| Single reel (shared/linked) | `/reel/{shortcode}/` |
| Profile reels tab | `/{username}/reels/` (not blocked) |
| Post | `/p/{shortcode}/` |
| DMs | `/direct/inbox/`, `/direct/t/{thread_id}/` (the DM reel viewer opens as an overlay here) |
| Following-only feed | `/?variant=following` (`OPT.followingFeed`, off by default and unverified on mobile) |

### Data-layer field names: confidence

| Field | Meaning | Source / confidence |
|---|---|---|
| `xdt_api__v1__feed__timeline__connection.edges[].node` | Home feed items | "Instagram Distraction Free" (GreasyFork 562400, 2026). Medium. |
| `node.ad`, `node.media.ad_id`, `node.media.is_sponsored`, `node.media.product_type === 'ad'` | Ads | Same script. Medium. |
| `node.suggested_users` | Suggested-accounts carousel | Same script. Medium. |
| `node.explore_story` | Suggested posts from accounts you don't follow | Same script. Medium. |
| `xdt_injected_story_units.ad_media_items` | Story ads | Same script. Medium. |
| `node.media.product_type === 'clips'` | Reel | Seen in profile-reel API dumps. **Unverified for the home feed.** |

### Fragility map: what breaks first, and the backup

| Feature | Primary | Breaks when | Backup already in code | Next backup if both fail |
|---|---|---|---|---|
| Reels tab | `a[href^="/reels"]` + path redirect | Instagram changes the `/reels` path | `svg[aria-label="Reels"]` (English only) | Hide the nth nav item, or the nav row via `:has()` |
| Feed reels | `product_type === 'clips'` | Field rename | `article` with an `a[href^="/reel/"]` link | Look for the reels icon svg inside the article; compare one in DevTools |
| Ads | Data fields | Field rename | Text `Ad`/`Sponsored` + CTA text | If Meta scrambles the label as it does on Facebook (per-letter spans, fake characters), match on the CTA bar plus the absence of a timestamp link, or compare `innerText` |
| Suggested | Data fields | Field rename | Text label (English only) | Hide everything after the "You're all caught up" marker (`img[src*="illo-confirm-refresh"]`) |
| Reel swiping | Scroll-snap freeze + full-screen-video gesture block | Reel viewer shrinks below 85% height, or swipes run on events we don't cancel | Each layer backs up the other | Block the "next reels" GraphQL request: find its `fb_api_req_friendly_name` in the Network tab and drop it in a `fetch`/XHR wrapper |
| App banners | Text/href + fixed-ancestor climb | Copy changes | Href list | Add strings; never loosen the climb guards |

### Lessons learned (don't repeat these)

- **`display:none` on feed `<article>`s stops infinite scroll.** Instagram virtualizes the feed (a container with a large `padding-bottom` spacer). Zero-height items confuse its window math, and it stops loading.
- **Collapsing articles to 1px makes the page jump badly.** The virtualizer re-measures, and anything above the viewport shifts everything. Blanking at full height (`visibility:hidden`) changes nothing in the layout. Better still, remove the item in the data layer so it never exists.
- **Climbing from a match by text length hid the entire app.** On load the feed is mostly images with little text, so "climb while the parent has under 60 characters" reached the app root. Climb by **on-screen size or `position: fixed`**, and never into structural elements.
- **`closest('section')` can be the whole page.** Don't use broad ancestor tags as containers.
- **Do not match the text "Not now" globally.** Instagram uses it on lots of buttons.
- **Safari has no `overflow-anchor` before iOS 27**, so don't rely on browser scroll anchoring.
- **The Reels tab sends you straight to `/reels/{id}/`, and the DM viewer never changes the URL.** URL checks alone can't stop swiping.
- **Userscripts (Safari) has no automatic updates** right now (auto-check temporarily disabled, upstream issue #895). That's why the badge script exists.

### Making a change

1. Edit `ratscroll.user.js`.
2. Bump **both** `@version` and the `noReelsVersion` line (the badge compares them). Use semver.
3. Run `node --check ratscroll.user.js`.
4. Test in desktop DevTools with an iPhone preset and Violentmonkey, using the checklist below, then on the real iPhone.
5. Commit and push to `main`. Raw GitHub can take a few minutes to update, and the badge checks at most once a day.

### Manual test checklist

- [ ] Home feed loads and keeps loading past roughly 30 posts. No blank page, no jumping.
- [ ] No Reels tab in the bottom bar. Typing `/reels/` lands in the DM inbox.
- [ ] An ad (label "Ad" under the account name) is not visible. `__noReels.ad > 0` or an article has `data-nr="ad"`.
- [ ] No "Suggested for you" posts or carousels.
- [ ] No "Use the app" bar. Notification prompts are dismissed and the page still scrolls.
- [ ] Opening a reel from a DM plays it, but swiping up does **not** go into "Suggested" reels.
- [ ] Opening `/reel/{id}/` directly plays that one reel only.
- [ ] On an open reel, the comments sheet still scrolls, and the back button still works.
- [ ] The feed scrolls normally past regular (non-reel) video posts.
- [ ] DMs send and receive. Photos and videos in DMs load.

## License

MIT
