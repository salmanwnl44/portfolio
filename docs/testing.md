# End-to-end tests

Playwright, Chromium only, run against the **built** site served by
`astro preview`. Everything the site does in a browser — the clock, the avatar
flip, the marquee, the copy button, the click sparks, the scroll reveal, the
view-transition router — is behaviour that `astro check` and `astro build`
cannot see. This suite is the only thing that does.

## Running it

```bash
npm ci
npx playwright install --with-deps chromium   # once
npm test                                      # build + preview + run
npm run test:headed                           # watch it
npm run test:ui                               # pick and re-run individual tests
npm run test:report                           # open the last HTML report
```

`playwright.config.ts` owns the server: its `webServer` runs
`npm run build && npm run preview -- --host 127.0.0.1 --port 4321` before the
first test and tears it down after the last. There is nothing to start by hand.

Two details in that command are load-bearing:

- **`npm run build`, every run.** A stale `dist/` is the one failure mode that
  would make this suite lie about the current tree.
- **`--host 127.0.0.1`.** Without it `astro preview` binds to `localhost`,
  which on Windows resolves to `::1` first, and Playwright's readiness probe
  against `127.0.0.1` times out against a server that is already up.

`reuseExistingServer` is on locally and off in CI, so a preview server you
already have on 4321 is reused — handy, but it will serve whatever was last
built.

### Current status

```
126 passed (51.1s)
```

Three of those 126 are marked `test.fail()` — they assert the *intended*
behaviour of a known defect, so they pass by failing and go red the moment the
defect is fixed. They are the three recorded a11y debt rules, findings 5–7.

It started as six. Findings 1, 3 and 4 were fixed upstream while this branch
was in flight, and each of their `test.fail()` tests went red on the next CI
run — which is how the fixes were noticed. Those tests are now ordinary
assertions guarding the fix. This is the intended life cycle of a `test.fail()`
here: when it goes red, convert it, never loosen it.

Nothing in the suite is skipped, and nothing is quarantined.

### Preview and the clean-URL question

Vercel's `cleanUrls: true` serves `/projects` from `projects.html` in
production. **Measured: Astro's preview server does the same thing**, so no
test needs an `.html` suffix anywhere:

| request | preview response |
|---|---|
| `/` | 200 (`index.html`) |
| `/index.html` | 200 |
| `/projects` | 200 (`projects.html`) |
| `/projects.html` | 200 |
| `/blog-yavin-stack` | 200 |
| `/blog/` | 404 — directory-index URLs do not exist, as intended |
| `/this-does-not-exist` | 404, serving `404.html` |
| `/a/b/c` | 404, serving `404.html` — nested paths too (see finding 8) |

The tests use the production URL shape (`/projects`), which is what the route
inventory in `tests/routes.ts` records and what must never change.

## Layout

```
tests/
  routes.ts         the 17 v1 routes + the a11y sample, in one place
  fixtures.ts       extended `test`: network policy + page-error gate
  png.ts            minimal PNG encoder, for deterministic image stand-ins
  e2e/
    routes.spec.ts            URL surface, titles, nav, skip link
    clock.spec.ts             footer IST clock + year, on all 17 routes
    home-interactions.spec.ts marquee, avatar flip, QR, accordions
    clipboard.spec.ts         copy button, toast, mailto links
    sparks.spec.ts            click particle canvas
    reveal.spec.ts            scroll reveal, both motion preferences
    navigation.spec.ts        navigation, prefetch, re-initialisation
    not-found.spec.ts         the 404 page
    a11y.spec.ts              axe-core + structural assertions
    rendering.spec.ts         image aspect ratio and layout shift
```

### Two global fixtures

Both live in `tests/fixtures.ts` and apply to every test.

**Third-party network is blocked.** Three behaviours reach the network at
runtime: the contribution calendar
(`github-contributions-api.jogruber.de`), the stat tiles (`api.github.com`,
rate-limited to 60 requests/hour per IP and shared CI runners burn that), and
image hosts (`cdn.simpleicons.org`, `api.qrserver.com`,
`opengraph.githubassets.com`). Leaving them live would make the suite fail for
reasons that have nothing to do with the site. Every one of those fetches is
written with a `.catch(() => {})`, so blocking exercises the failure path
rather than skipping it. A test that wants a real response calls
`page.unroute('**/*')` and installs its own policy — `rendering.spec.ts` does
exactly that, serving a generated 1280×640 PNG in place of GitHub's OG
endpoint.

**Uncaught exceptions fail the test.** An `auto` fixture collects `pageerror`
and asserts it is empty at teardown. This turns the 17-route sweep into a
cheap smoke test for the behaviour modules: a `TypeError` in an init function
shows up as a failing route instead of as silence.

## What is covered

| Behaviour | Where | Notes |
|---|---|---|
| 17 v1 routes: 200, `<title>`, one `<h1>`, nav + footer present | `routes.spec.ts` | the inventory is asserted to be 17 long, so it cannot shrink quietly |
| nav active state, `aria-current`, relative-href resolution | `routes.spec.ts` | `./projects` from a flat `/blog-*` route must resolve to `/projects` |
| skip link: first tab stop, on-screen when focused, jumps to `#main` | `routes.spec.ts` | |
| footer clock + year on **all 17** routes | `clock.spec.ts` | placeholder `--:--:-- IST` must be replaced; UTC+5:30 conversion pinned with `clock.setFixedTime` at two instants, including the midnight 12-hour boundary |
| home 12-hour clock, and its absence elsewhere | `clock.spec.ts`, `routes.spec.ts` | |
| marquee cloned **exactly once** | `home-interactions.spec.ts` | child count must be even *and* the second half an exact repeat of the first — a double clone gives 3× and fails both |
| the marquee clone is hidden from assistive technology | `home-interactions.spec.ts` | exactly half hidden, and specifically the second half — hiding the whole track would pass a loose check while silencing the skills list |
| avatar flip by click and by Enter/Space, `aria-expanded`, Space does not scroll | `home-interactions.spec.ts` | |
| QR open/close, relabelling, close-on-face, QR-beats-flip precedence | `home-interactions.spec.ts` | |
| experience accordions: `data-open` + `aria-expanded`, isolation between items | `home-interactions.spec.ts` | |
| copy button: clipboard contents, toast text, `is-copied` lifetime, 3s dismiss, single toast node | `clipboard.spec.ts` | needs the Chromium clipboard grant, see below |
| `mailto:` links: copy + toast, document survives the protocol handoff, one listener | `clipboard.spec.ts` | see below |
| click sparks: lazy canvas, one canvas, `<body>` parent, primary button only, DPR transform does not compound | `sparks.spec.ts` | |
| scroll reveal with motion allowed: `.reveal` on every target, `.is-visible` on entry, the 0–240 ms stagger | `reveal.spec.ts` | |
| scroll reveal under `prefers-reduced-motion: reduce`: **no `.reveal` and no `.is-visible` at all** | `reveal.spec.ts` | tested as the opposite state, not as "no animation" |
| other behaviours keep working under reduced motion | `reveal.spec.ts` | the click effect is deliberately not gated, as in v1 |
| every route has its own `<title>` after an in-browser navigation | `navigation.spec.ts` | v1's router swapped content and left the title alone; the guard stays whichever mechanism is in place |
| navigation is a **full document load**, not a client-side swap | `navigation.spec.ts` | a `window` sentinel that must *not* survive — this is what notices if a router is reintroduced |
| hovering a nav link emits `<link rel="prefetch">` and issues the request | `navigation.spec.ts` | `prefetch: { prefetchAll: true, defaultStrategy: 'hover' }` is what replaced the router, so it is the mechanism the whole navigation story rests on |
| prefetching does not navigate, and does not run the prefetched page's scripts | `navigation.spec.ts` | four hovers in a row leave the marquee counts, footer count and `<main>` count unchanged |
| each load initialises each behaviour exactly once: marquee, avatar listener, copy listener, clock interval, reveal classes | `navigation.spec.ts` | driven through real link clicks; the clock test wraps `setInterval`/`clearInterval` and counts live 1 s timers |
| back-button restores the previous title, content and live behaviours | `navigation.spec.ts` | |
| 404: status, title, chrome, `noindex`, every recovery link fetchable, behaviours run, recovery actually leaves the page | `not-found.spec.ts` | also at a *nested* unknown path — see finding 8 |
| axe-core WCAG 2.0/2.1 A+AA on 8 routes | `a11y.spec.ts` | split into a gate and recorded debt, see below |
| one `h1`, no skipped heading levels, `alt` on every image, accessible names on buttons/links/embeds, one of each landmark, no focus trap | `a11y.spec.ts` | |
| figure images render at their intrinsic ratio; banner images reserve their box, with no CLS at 390 px or 1280 px | `rendering.spec.ts` | regression guards on two one-line CSS fixes that landed upstream — findings 3 and 4. The CLS tests serve a generated 1280×640 PNG in place of GitHub's OG endpoint, so the number is reproducible |

### The clipboard permission

`navigator.clipboard.writeText` rejects with `NotAllowedError` without a
grant, even on localhost, and the handler's failure branch is silent apart
from the missing toast — so the tests would fail for the wrong reason.
`playwright.config.ts` grants `clipboard-read` and `clipboard-write`. Those
permission names are Chromium-only, which is one of the reasons the suite runs
a single project.

### The `mailto:` navigation

`initMailtoLinks` ends with `window.location.href = 'mailto:...'`. That cannot
be intercepted by `page.route`, and if it ever unloaded the document the toast
assertion would race a dying frame.

Measured over five consecutive clicks: Chromium neither navigates nor unloads
(there is no registered `mailto:` handler on the runner), `page.url()` is
unchanged, and a `window` sentinel set before the click survives. The test
asserts exactly that. The first version of the test used a `framenavigated`
listener instead and was flaky — not because of the site, but because
`framenavigated` can deliver a late event from the *preceding* `page.goto`.
The sentinel is deterministic; the listener was not.

### The a11y sample: 8 routes, not 18

One per template, because a11y defects live in templates:

| route | template |
|---|---|
| `/` | `index.astro` — the only page with the avatar/QR widget, the marquees, the accordions and the contribution grid |
| `/projects` | `projects.astro` — card grid, repo banners |
| `/blog` | `blog.astro` — the post-card listing |
| `/resume` | `resume.astro` — the embedded PDF `<object>` |
| `/analytics` | `analytics.astro` — live stat tiles and language bars |
| `/support` | `support.astro` — mailto/anchor card grid |
| `/blog-yavin-stack` | `[post].astro` + `PostLayout` — the longest post, the only one with code blocks and tables |
| `/404` | `404.astro` — new in v2 |

The other ten posts render through the same `PostLayout`, so scanning them
would re-scan one template against different prose for ~10 s of CI time. The
`<h1>` count is checked on all 18 routes by `routes.spec.ts` regardless.

The scans run under `prefers-reduced-motion: reduce` **deliberately**: the
scroll reveal leaves below-the-fold elements at `opacity: 0`, axe skips
elements it considers invisible, and a motion-enabled scan would therefore
quietly not check most of the page.

### Gate vs recorded debt

`a11y.spec.ts` has two axe describe blocks. The **gate** runs every WCAG A/AA
rule except three and must stay at zero. The three the design system currently
fails get one `test.fail()` test each, which keeps the real node counts in the
report and goes red the moment one is fixed. See the findings below.

## What is deliberately not covered, and why

- **SEO metadata** — canonical, Open Graph, Twitter, JSON-LD, sitemap, robots,
  RSS. That is the `<Seo>` component's business and arrived in its own change;
  assertions here would duplicate its tests and pin its output shape from the
  outside. Two exceptions: `<title>` *is* asserted, because it is page content
  and because v1's router losing track of it is the specific regression this
  port had to avoid; and `noindex` on `/404` is asserted, because that page is
  new here — as a `/noindex/` substring match, since the exact directive
  string (`noindex, nofollow`) is `<Seo>`'s to decide.
- **Firefox and WebKit.** The clipboard permission names in
  `playwright.config.ts` are Chromium-only, and `page.clock`, the
  `layout-shift` PerformanceObserver and `devicePixelRatio` assertions all
  behave differently or not at all elsewhere. Cross-browser coverage is worth
  having, but it is a separate piece of work with its own API-compatibility
  shims, not a `projects` array entry.
- **Organic CLS as a gate.** On the tree before the `aspect-ratio` fix the
  number moved between 0.0000 and 0.1564 with no code changing, purely on
  machine load, so it is logged rather than asserted. The deterministic
  variant — delay the image past the scroll — *is* gated. See finding 4.
- **Visual regression / screenshots.** No baselines. Font rasterisation
  differs between a Windows developer machine and an Ubuntu runner, so
  pixel baselines would either be generated in CI (and never checked by a
  human) or permanently red locally.
- **The spark particle physics.** A canvas of red streaks has no stable
  observable surface; pixel-comparing it would be a flake machine. The canvas
  element's existence, parent, count and transform are asserted instead.
- **The live GitHub data** — the contribution calendar, the stat tiles, the
  language bars. They depend on two third-party APIs, one of them rate-limited
  to 60 requests/hour per IP. Testing them properly means stubbing the
  responses and asserting the render, which is worth doing when those fetches
  move to build time (as the migration plan intends) and stop being runtime
  behaviour at all.
- **The real IST wall clock.** The runner's timezone is arbitrary and
  `istParts()` derives IST from the local offset, so pinning the expected value
  against the live clock would mean reimplementing the conversion in the test
  and asserting it against itself. The shape and the tick are asserted on every
  route; the exact conversion is pinned at two fixed instants with
  `page.clock.setFixedTime`.
- **The WebAudio blip on click.** There is no way to observe it from the page
  without mocking `AudioContext`, at which point the test asserts the mock.
- **Mobile emulation beyond viewport size.** `rendering.spec.ts` measures at
  390 px, but there is no touch-event or device-scale-factor coverage.

## Findings

Everything below was measured on this branch, Chromium, against the built
site, after merging `v2`. Nothing is fixed here: `src/scripts/**`,
`src/styles/**` and `src/components/**` are outside this change's ownership.

**Three of the nine were fixed upstream while this branch was in flight** —
findings 1, 3 and 4 — so their tests are now regression guards rather than
complaints. That is the suite doing its job: each one went red the moment the
defect was fixed, which is how the fix was noticed at all. The before-numbers
are kept with each, because every one of the three fixes is a line or two that
is easy to lose again, and a guard without the cost of losing it recorded is
just an assertion nobody will dare delete.

The remaining six are live. They are marked `test.fail()`, so the suite records
them without going red and turns red when they are fixed — at which point the
right move is to convert the test, as findings 1, 3 and 4 show.

### 1. The marquee clone was not hidden from assistive technology — fixed

`src/scripts/interactions.ts`, `initMarquee`, as ported from v1:

```ts
const clone = track.cloneNode(true) as HTMLElement;
clone.setAttribute('aria-hidden', 'true');
Array.from(clone.children).forEach((child) => { track.appendChild(child); });
```

The `aria-hidden` lands on `clone`, which is then thrown away — only its
*children* are moved into the original track, and they carried nothing.
Measured: **24 children in the first marquee track, 0 of them `aria-hidden`**.
A screen reader read "Python TypeScript JavaScript … Python TypeScript
JavaScript". v1's bug, faithfully ported.

**Fixed upstream** by setting the attribute on each moved child. Re-measured:
24 children, 12 `aria-hidden`, and the hidden twelve are the second half.

This is a good example of why the test asserts "exactly half" rather than "more
than zero". The broken version *looks* right at a glance — there is an
`aria-hidden` on the line above the loop — and the obvious over-correction,
hiding the whole track, would also pass a loose check while silencing the
skills list entirely. The test now also asserts that the *first* half is not
hidden, so neither mistake can come back.

Test: `home-interactions.spec.ts` → "the duplicated marquee items are hidden
from assistive technology".

### 2. Scroll reveal does nothing on any of the 11 blog posts

`reveal.ts` uses v1's selector list verbatim:

```
.hero-top, .hero-bio, .hero-cards, .social-row, .section-title,
.marquee, .boxed, .project, .card, .page-head
```

A blog post's chrome is `.article-head` / `.article-foot` and its body is
`.figure`, `.alert`, `.code`, `.list`, `.pillar`, `.quote-card`. Not one of
them is in the list. Measured: **0** elements gain `.reveal` on
`/blog-yavin-stack`, against 3 on `/blog`.

So the animation simply does not happen on the 11 posts. Not a regression —
v1 behaved identically — but invisible and surprising. Adding `.article-head`
to the list is a one-line change in `src/scripts/reveal.ts`.

Test: `reveal.spec.ts` → "FINDING: the 11 blog posts have no reveal targets at
all" (passing, as a record of the current state).

### 3. `.figure img` was vertically stretched — fixed, and here is what it cost

`.figure img { width: 100% }` overrides the `width` presentational hint but
leaves the `height` hint standing, so the box became (container width ×
attribute height). `getComputedStyle` showed the mechanism exactly:
`width: 664px; height: 411px; aspect-ratio: auto 800 / 411` — the width
following the container, the height straight from the content attribute, and
the UA's ratio hint powerless because both axes were already definite.

Measured on `/blog-ipc-closure-bug` — `yavin-welcome.jpg`, declared
`width="800" height="411"`, truly 664×341 as served:

| viewport | rendered | stretch |
|---|---|---|
| 1280 px | 664 × 411 (should be 664 × 341) | **+20.5 %** |
| 390 px | 350 × 411 | **+128.5 %** — taller than it is wide |

Census of every figure on the site at 1280 px, before and after:

| post | image | declared | before | after |
|---|---|---|---|---|
| `/blog-introducing-yavin` | `yavin-launch` | 664×431 | +20.6 % | 0.3 % |
| `/blog-yavin-stack` | `yavin-stack-2` | 664×341 | +20.8 % | 0.6 % |
| `/blog-yavin-stack` | `yavin-stack-1` | 664×479 | **+74.1 %** | 0.3 % |
| `/blog-ipc-closure-bug` | `yavin-welcome` | 664×341 | +20.5 % | 0.3 % |
| `/blog-multi-provider-mcp` | `yavin-agent-steps` | 664×420 | +20.7 % | 0.4 % |
| `/blog-multi-provider-mcp` | `yavin-pending-approval` | 664×351 | +20.8 % | 0.5 % |

Everything declared 800 wide stretched ~20.5 %, because the factor is
(declared width ÷ rendered width). The one declared 1154×834 was downscaled
further and distorted far more. The residual 0.3–0.6 % after the fix is
sub-pixel layout rounding, which is why the test's tolerance is on the ratio
(1 %) rather than demanding an exact match.

Two things were worth establishing before anyone changed anything, and both
are now in the test file:

- **`astro:assets` did not cause it and could not fix it.** Routing the figures
  through `Figure.astro` resampled them to 664 wide but kept emitting
  `width`/`height`, so the distortion was unchanged — I re-measured rather than
  assumed. The attributes are *correct* and must stay: they are what reserves
  the box before the image decodes, and removing them would trade this defect
  for finding 4's. So the fix had to be `height: auto` in the stylesheet, and
  nowhere else.
- **It was deliberate, not an oversight.** `Figure.astro`'s own header said so:
  *"v1 lets the `height` attribute stretch the image on narrow viewports; that
  behaviour is reproduced rather than fixed, because this PR may not change how
  the site looks."* A port that reproduces a defect on purpose is a reasonable
  call, but only if someone later measures what is being reproduced.

**Fixed upstream** with `height: auto` on `.figure img`. The tests now guard
both halves: the rendered ratio matches the intrinsic ratio at both viewports,
the attributes are still emitted, and the computed height is *not* equal to the
attribute — that last one being the specific symptom of the hint winning again.

Tests: `rendering.spec.ts` → the two "rendered ratio matches the intrinsic
ratio" tests, "the height attribute is still emitted, and no longer pins the
box", and the census.

### 4. `.banner img` box reservation — the fix landed, and it works

The 11 GitHub repo-preview images (7 on `/projects`, 4 on `/`) have
`loading="lazy"` and **no** `width`/`height` attributes, because they are
third-party URLs whose size the build cannot know. Nothing in the markup
reserves their space.

This was measured on the pre-`v2-08-perf` tree, where nothing reserved it at
all, and then re-measured after `.banner img { aspect-ratio: 2 / 1 }` landed.
Both sets of numbers, because the before set is what justifies keeping the
guard:

| | without `aspect-ratio` | with it (current) |
|---|---|---|
| placeholder box | 300 × 24 (the `alt` text's line box) | **300 × 150** |
| box when the image lands | 300 × 150 — a 126 px jump | 300 × 150, **no movement** |
| CLS, image arriving while the banner is on screen, 390 px | **0.1792** (7/7 runs) | **0.0000** |
| CLS, same at 1280 px | 0.0000 (7/7 runs) | 0.0000 |
| CLS, organic (load, scroll, read) | 0.0000 on 14 idle runs, then 0.0032 / 0.0518 / 0.0996 / **0.1564** under parallel load | 0.0000 |

So the `aspect-ratio: 2 / 1` change was correct and did what it was meant to:
at `.banner`'s 300 px it computes to exactly the 150 px the loaded 1280×640
card settles at, so it reserves the right box and changes nothing once loaded
(verified: the loaded box is 2:1 to two decimal places, and identical to the
placeholder box to within 1 px).

Two things in that table are worth keeping in mind:

- **The 390/1280 split is the layout, not luck.** At 390 px
  `.banner { width: 100% }` stacks the image above the card's text, so growth
  pushes everything below it down. At 1280 px the banner is a 300 px column
  beside text already taller than 150 px, so growth is absorbed inside the
  card. A desktop-only measurement would have reported no problem either way,
  which is why the guard runs at a mobile width too.
- **The organic CLS number is not a usable gate.** On the unfixed tree it
  ranged 0.0000 to 0.1564 with no code changing, because Chromium's lazy-load
  lookahead usually fetches these images while they are still below the fold —
  so the growth lands off-screen and scores nothing, but not reliably. The
  early all-zero runs nearly buried a real defect. The gated tests delay the
  stubbed response past the point where the reader has already scrolled the
  banner into view, which is both the real-world slow-connection case and
  perfectly reproducible.

Tests: `rendering.spec.ts` → "the box is reserved in CSS", "the box does not
move when the image arrives", and "no layout shift at 390px / 1280px when a
banner loads while it is on screen" (all passing regression guards on that one
declaration), plus "measurement: organic CLS" (logged, not gated).

### 5. Colour contrast fails WCAG AA across the whole design system

`axe-core`, WCAG 2.0/2.1 A+AA, reduced motion. Failing node counts:

| route | `color-contrast` |
|---|---|
| `/` | 23 |
| `/projects` | 4 |
| `/blog` | 44 |
| `/resume` | 4 |
| `/analytics` | 12 |
| `/support` | 4 |
| `/blog-yavin-stack` | 11 |
| `/404` | 4 |
| **total across the sample** | **106** |

The four shared by every inner page — `/404` included — are the chrome:
`.back-link` at `#666666` on `#0b0d0e` (**3.39:1**, needs 4.5) and the three
footer spans at `#333333` on `#0b0d0e` (**1.54:1**). The rest are the same two
or three tokens applied to small text: `--text-dim` `#666666` (3.39:1),
`--text-muted` `#71767b` (4.24:1), `#333333` (1.54:1). `/blog` is the worst
because the post-card metadata repeats three failing spans per card.

The 404 page added in this change introduces **no** contrast violations of its
own — its 4 are the shared chrome, identical to `/support`'s.

This is a design-token decision, not a bug with a mechanical fix: raising
`--text-dim` and `--text-faintest` changes the look of the site. It needs an
owner, not a patch.

Test: `a11y.spec.ts` → "axe-core recorded debt › color-contrast"
(`test.fail()`).

### 6. `nested-interactive`: the avatar widget has a focusable descendant

One node, `/` only. `.avatar-wrap` is `role="button" tabindex="0"` and contains
the `[data-qr-toggle]` `<button>`, also focusable. A `button` role may not have
focusable descendants: a screen reader in browse mode cannot reliably reach the
inner control.

Both controls do work by keyboard today — `a11y.spec.ts` asserts that Enter on
the wrap flips the avatar and Enter on the toggle opens the QR — so this is a
correctness-of-semantics problem rather than a dead control. The structural fix
is to move the QR button out of the `role="button"` wrapper, in
`src/components/home/Hero.astro`.

Test: `a11y.spec.ts` → "axe-core recorded debt › nested-interactive"
(`test.fail()`).

### 7. `link-in-text-block`: in-prose links are distinguished by colour alone

Six nodes on `/blog-yavin-stack` (the `.link` class in post bodies).
`#3b82f6` against surrounding `#b3b3b3` is **1.75:1**, and against `#999999`
is **1.29:1** — the rule needs 3:1 — and the links carry no underline. So a
reader who cannot distinguish those hues cannot find the links at all.

Fix: `text-decoration: underline` on `.link` in `global.css`, which also
satisfies the rule outright regardless of the hue.

Test: `a11y.spec.ts` → "axe-core recorded debt › link-in-text-block"
(`test.fail()`).

### 8. The shared nav links break on a *nested* unknown path

`src/components/Nav.astro` writes document-relative hrefs (`./projects`,
`./`). On every real route those resolve correctly, because every route is a
flat file at the site root — which is why the route sweep passes and why this
has never mattered.

But the 404 page is served for *any* unmatched path, nested ones included.
Confirmed on `/a/b/c` (status 404, the site's 404 page): the six nav links
resolve to `/a/b/`, `/a/b/projects`, `/a/b/blog`, `/a/b/resume`,
`/a/b/analytics`, `/a/b/support` — all of which 404 again.

The 404 page added in this change works around it by writing its own recovery
links root-absolute (`/projects`, not `./projects`), which is asserted, so the
page is not a dead end. The underlying fix is to make the nav hrefs
root-absolute; `Nav.astro` is outside this change's ownership.

Test: `not-found.spec.ts` → "FINDING: the shared nav links break on a nested
unknown path" (passing, as a record of the current state) and "a nested unknown
path also gets the 404, with working recovery links".

### 9. Things that were suspected and turned out fine

Worth recording so nobody re-investigates them:

- **Every route has its own `<title>`** after an in-browser navigation,
  including into a blog post and after the back button. The v1 regression —
  its router swapping content and leaving the title alone — is gone.
- **No double-initialisation anywhere.** The `dataset` guards hold. Across two
  away-and-back round trips the marquee child counts are identical, the avatar
  flip fires once per click, the copy button performs exactly one clipboard
  write, and exactly one 1-second interval is live after four navigations.
- **Hover prefetch works and is inert.** Hovering a nav link injects a
  `<link rel="prefetch">` and issues the request; it does not navigate, and it
  does not execute the prefetched page's scripts — hovering four links in a row
  leaves the home page's marquee counts, footer count and `<main>` count
  unchanged.
- **`onPageLoad`'s fallback path carries the load now.** With no router,
  `astro:page-load` never fires, so the `DOMContentLoaded` →
  `setTimeout(0)` path is the only one. It runs on all 18 routes, and runs
  once: exactly one live 1-second clock interval per load.
- **The DPR transform does not compound.** After two viewport resizes the
  canvas transform is still exactly `[dpr, dpr]`, so the `setTransform` fix for
  v1's `ctx.scale(dpr, dpr)` bug works.
- **A blog post's second `<footer class="article-foot">` is fine.** It is
  inside `<article>`, so it is not a `contentinfo` landmark — there is exactly
  one `contentinfo` per page. The landmark assertions count roles, not tags,
  for this reason.
- **The resume PDF embed is named.** It is an `<object class="pdf-frame">`,
  not an `<iframe>`, and it carries `aria-label="Résumé PDF"`.
- **No uncaught exceptions on any of the 18 routes**, with third-party network
  blocked.

### A note on the router

This suite was first written against a tree that still had Astro's
`ClientRouter`, then rebased onto the tree that removed it in favour of
`prefetch`. Three kinds of test were affected, and they were handled
differently rather than uniformly:

- **"`document.title` updates on client-side navigation"** became "every route
  has its own `<title>` after an in-browser navigation". A full page load makes
  it true for free, which is precisely the argument for dropping the router —
  but it is the v1 regression and the assertion is nearly free, so it stays.
- **"navigation is client-side, not a full reload"** was *inverted*, not
  deleted. The `window` sentinel must now **not** survive. That is the test
  that notices if a router is ever reintroduced, which would make all the
  double-initialisation risks live again.
- **The double-initialisation tests** were kept but re-aimed: they now drive
  the behaviours through real link clicks rather than view transitions, and
  guard `onPageLoad`'s fallback path against firing twice on a single load. The
  mechanism changed; the symptom they look for did not.

Nothing was deleted outright, because nothing turned out to be testing only
the router: every one of them had a property worth asserting on the other side
of the change.

## CI

`.github/workflows/e2e.yml`, on pull requests to `main`/`v2` and pushes to
`v2`. One Ubuntu job, ~3–4 minutes, capped at 10:

1. `npm ci`
2. restore `~/.cache/ms-playwright`, keyed on the `@playwright/test` version
   resolved from the lockfile, so the cache turns over exactly when the browser
   would. On a hit, `playwright install-deps chromium` still runs — the apt
   packages `--with-deps` installs live outside the cached directory.
3. `npm run build`, as its own step so a build failure is reported as a build
   failure with its own log instead of as a `webServer` timeout
4. assert 18 `.html` files in `dist/` (17 v1 routes + the 404)
5. `npx playwright test`
6. upload the HTML report always; upload traces and screenshots on failure only
   (`trace: 'retain-on-failure'`)

Artefacts are written to `tests/.playwright/` — report and results — which
`tests/.gitignore` covers.
