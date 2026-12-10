# portfolio v2 — migration plan

Rebuild of `www.salmanwnl.in` from hand-written static HTML onto **Astro 7** (static
output), preserving the v1 design and URL shape byte-for-byte while removing the
performance and SEO defects catalogued below.

## Status: complete

**Cut over on 2026-12-10.** `main` serves the Astro build; v1's 17 hand-written
documents and `assets/` are deleted. All ten PRs landed, plus four follow-ups
(#9, #11, #12, #14).

Verified against production after the cutover, not just in preview: all 17 v1
URLs answer 200 at their original paths, `/robots.txt`, `/rss.xml`,
`/sitemap-index.xml` and `/404` answer, unknown and nested-unknown paths serve
the 404 page, and every page's `rel="canonical"` and `og:url` equal the URL it
is served at and agree with all 17 sitemap entries.

Two things are knowingly left:

- **Colour contrast fails WCAG AA** — 106 nodes, v1's palette unchanged, so not
  a regression. Raising `--text-dim` and `--text-faintest` changes how the site
  looks, which is an owner decision, not a patch. Three options and the full
  node census are in `docs/testing.md`, finding 5. The Playwright suite records
  it with a `test.fail()` that goes red the moment it is fixed.
- **`scripts/`** — the four Python tools the migration used. Two read v1 files
  that no longer exist, so they no longer run; kept as the record of how the
  port was verified.

One defect escaped every gate and was caught on production: canonical and
`og:url` pointed at the `.html` duplicate of all 18 routes while the sitemap
listed the clean URLs. It is written up as finding 10 in `docs/testing.md`,
including why nothing caught it — it lived in the seam between two changes that
were each correct about their own scope. Fixed in #14, and the test exclusion
that hid it is now narrowed.

## Rules of engagement

1. **`main` is never touched until cutover.** Every PR targets the long-lived `v2`
   branch. Production keeps serving v1 for the entire migration.
2. **No v1 file is deleted until PR 10**, and only after explicit sign-off.
3. **The site must be an exact visual copy of v1.** Where a perf fix and visual
   fidelity conflict, fidelity wins and the conflict gets written down.
4. Vercel builds a preview per PR and for `v2` itself. That preview is the review
   surface — not localhost.

## Why v1 is slow

Measured against the live site on 2026-12-10.

| # | Defect | Evidence |
|---|--------|----------|
| 1 | No browser caching | `Cache-Control: public, max-age=0, must-revalidate` on `/assets/styles.css` |
| 2 | 1.5 MB of unoptimised JPEG | `portrait.jpg` 607 KB, `portrait-color.jpg` 548 KB, `portrait-anime.jpg` 308 KB; no WebP/AVIF, no `srcset` |
| 3 | Render-blocking webfonts | Blocking `<link>` to `fonts.googleapis.com` + `fonts.gstatic.com` on every page |
| 4 | 5 blocking-ish runtime API calls | 4x `api.github.com`, 1x `github-contributions-api.jogruber.de`; unauthenticated, rate-limited, cause layout shift |
| 5 | 36 third-party image requests | 24x `cdn.simpleicons.org`, 11x `opengraph.githubassets.com`, 1x `api.qrserver.com` |
| 6 | Hand-rolled SPA router | 124 lines of `fetch` + `DOMParser` in `assets/main.js`; swaps `#main` but **never updates `<meta>`/canonical**, so crawlers and social scrapers see stale metadata |
| 7 | Monolithic bundles | 39 KB CSS + 35 KB JS (incl. canvas spark physics + WebAudio) parsed on *every* page, unminified |
| 8 | 11 duplicated blog documents | Full `<head>`/nav chrome copy-pasted per post |

## SEO defects

| # | Defect |
|---|--------|
| 1 | No `sitemap.xml` |
| 2 | No `robots.txt` |
| 3 | No RSS feed |
| 4 | `rel="canonical"` missing on 15 of 17 pages |
| 5 | `og:image` is a **relative** path (`./assets/portrait.jpg`) — breaks every social card |
| 6 | Blog posts declare `twitter:card=summary_large_image` but ship **no image** |
| 7 | `analytics`, `blog`, `projects`, `resume`, `support` have **zero** Open Graph tags |
| 8 | Home page `<title>` is bare `Salman Ansari` — no role or differentiator |
| 9 | Structured data is `Person` on home + `BlogPosting` on posts only; no `WebSite`, `BreadcrumbList`, or `CollectionPage` |
| 10 | Mojibake in `blog-connduit-v0-1-0.html` `<title>`: `â€”` (UTF-8 em dash read as cp1252) |

## Stack

| Concern | Choice | Rationale |
|---------|--------|-----------|
| Framework | Astro 7, `output: 'static'` | Ships zero JS by default; static output keeps the existing zero-cost Vercel deploy model. Next.js would add a server runtime and a heavier JS baseline for no gain on a content site. |
| Language | TypeScript (`astro/tsconfigs/strict`) | Catches the content/data wiring errors that a 46 KB hand-edited HTML file cannot surface. |
| Styling | **v1 `styles.css` ported as-is**, minified + split per page by Astro | A Tailwind rewrite of 2,137 lines is where pixel drift enters. Fidelity is the hard requirement; the perf win comes from minification and per-page splitting, not from rewriting selectors. |
| Blog | MDX content collections + zod frontmatter | Collapses 11 duplicated documents into one layout; typed frontmatter makes a missing `description` or `ogImage` a build error. |
| Interactivity | Astro islands, hydrated per component | Spark physics and WebAudio stop loading on pages that do not use them. |
| Navigation | Astro `<ClientRouter />` (View Transitions) | Keeps v1's instant-nav feel while updating `<head>` correctly — fixes defect 6 above. |
| Images | `astro:assets` + `sharp` | AVIF/WebP with `srcset` and intrinsic dimensions, generated at build. |
| SEO | `@astrojs/sitemap`, `@astrojs/rss`, build-time OG cards | Addresses SEO defects 1-3, 5, 6. |
| Host | Vercel (unchanged) | Confirmed live host via response headers. `CNAME` and `_redirects` are retained by owner's decision as fallbacks for GitHub Pages / Netlify. |

## URL contract

v1 URLs must survive exactly. Astro is configured with `build.format: 'file'` and
`trailingSlash: 'never'` so `/projects` continues to serve from `projects.html` via
Vercel's `cleanUrls`, and every `/blog-*` slug is preserved verbatim.

| v1 | v2 | Status |
|----|----|--------|
| `/` | `/` | preserved |
| `/projects`, `/blog`, `/resume`, `/analytics`, `/support` | same | preserved |
| `/blog-building-it-myself` … `/blog-connduit-v0-1-0` (11 posts) | same | preserved |
| — | `/sitemap-index.xml`, `/robots.txt`, `/rss.xml` | new |
| — | `/404` | new |

## PR sequence

| PR | Branch | Scope | Landed as |
|----|--------|-------|-----------|
| 1 | `v2-01-scaffold` | Astro + TS toolchain, Vercel build config, CI, this document | ✅ #1 |
| 2 | `v2-02-design-system` | `styles.css` ported, fonts self-hosted, `BaseLayout`/`Nav`/`Footer` | ✅ #2 |
| 3 | `v2-03-islands` | `main.js` → per-page TS modules; SPA router → `ClientRouter`; dead code removed | ✅ #3 |
| 4 | `v2-04-blog` | 11 posts → content collection + one layout; mojibake repaired | ✅ #4 |
| 5 | `v2-05-images` | AVIF/WebP pipeline, 1.5 MB of JPEG optimised | ✅ #6 |
| 6 | `v2-06-pages` | 6 static pages ported; projects/skills/experience → typed `src/data` | ✅ #5 |
| 7 | `v2-07-seo` | Canonicals, absolute + generated OG images, sitemap, robots, RSS, JSON-LD | ✅ #7, corrected by #14 |
| 8 | `v2-08-perf-headers` | Immutable asset caching; runtime API calls → build time with cached fallback | ✅ #8 |
| 9 | `v2-09-qa` | Playwright route + interaction tests, axe a11y, 404 page | ✅ #10, with #9, #11 and #12 |
| 10 | `v2-10-cutover` | Merge `v2` → `main`, delete v1 `.html` and `assets/` | ✅ #13, signed off and merged |

`ClientRouter` was dropped in PR 8 rather than kept: prefetch on hover gives
v1's instant-nav feel without a router to keep `<head>` in sync. The Stack
table above still names it, and the reasoning that replaced it is in
`docs/testing.md` under "A note on the router".

## Rollback

Until PR 10, rollback was a no-op: `main` was unmodified for the whole
migration. PR 10 was merged as a **merge commit** (`7a7c2dc`) rather than
squashed, precisely so that rollback stays one `git revert` of that commit —
which restores v1 in full, since no v1 file was deleted before that point.
