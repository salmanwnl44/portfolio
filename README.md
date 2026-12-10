# salmanwnl.in — portfolio

Personal portfolio for **Salman Ansari**. Static site, built with
[Astro](https://astro.build) and deployed on Vercel. Content comes from my
résumé and my GitHub profile.

Rebuilt from hand-written static HTML in December 2026 — see
[`docs/V2_MIGRATION_PLAN.md`](docs/V2_MIGRATION_PLAN.md) for why, and what the
rebuild had to preserve. The design is v1's, deliberately: the port kept it and
fixed what was underneath.

## Run it

```bash
npm ci
npm run dev        # dev server on :4321
```

| script | what it does |
|---|---|
| `npm run dev` | dev server |
| `npm run build` | static build to `dist/` (18 pages) |
| `npm run preview` | serve the built output — this is what the tests run against |
| `npm run check` | `astro check` (templates + types) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Playwright: builds, previews, runs the suite |
| `npm run test:ui` | the same, in Playwright's UI mode |
| `npm run test:headed` | the same, in a visible browser |
| `npm run test:report` | open the last HTML report |

`npm run dev` resolves routes from the filesystem router and will answer URL
shapes the built site does not have. For anything about routing or URLs, use
`npm run preview`.

## Structure

```
portfolio/
├── src/
│   ├── pages/             # one file per route; `format: 'file'` keeps v1's flat URLs
│   ├── layouts/           # BaseLayout (chrome) + PostLayout (the 11 blog posts)
│   ├── components/        # Nav, Footer, Seo, Figure, Avatar
│   │   ├── home/          # the home page's sections
│   │   └── behaviour/     # the script-bearing islands
│   ├── content/blog/      # the 11 posts, as a content collection
│   ├── data/posts.ts      # post metadata (typed)
│   ├── scripts/           # per-page TS modules — v1's single main.js, split up
│   ├── styles/global.css  # v1's stylesheet, ported and minified at build
│   ├── assets/            # images that go through astro:assets (AVIF/WebP + srcset)
│   └── lib/               # figure resolution, JSON-LD schema
├── public/                # served verbatim: fonts, icons, OG cards, /assets/*
├── tests/                 # Playwright suite — see docs/testing.md
├── scripts/               # one-off migration tooling (see Notes)
├── docs/                  # migration plan, testing, blog port, fonts, images
├── astro.config.mjs
└── vercel.json            # cache headers, cleanUrls, framework preset
```

## URLs

v1's URLs are the contract and are preserved exactly: `/`, `/projects`,
`/blog`, `/resume`, `/analytics`, `/support`, and the 11 `/blog-<slug>` posts.
`build.format: 'file'` plus `trailingSlash: 'never'` and Vercel's `cleanUrls`
are what keep them extensionless. New in v2: `/404`, `/robots.txt`,
`/rss.xml`, `/sitemap-index.xml`.

`tests/routes.ts` is the route inventory, and `routes.spec.ts` fails if a route
is added or removed without being recorded there.

## Editing content

| What | Where |
|---|---|
| Hero: name, handle, bio, status | `src/components/home/Hero.astro` |
| Skills, experience, projects | `src/data/*.ts`, rendered by `src/components/home/` |
| Blog posts | `src/content/blog/*.html` + `src/data/posts.ts` |
| Nav links and active state | `src/components/Nav.astro` |
| Design tokens and every style rule | `src/styles/global.css` |
| Canonical, Open Graph, JSON-LD | `src/components/Seo.astro` |
| Cache headers | `vercel.json` |

## Notes

- **Dark mode only**, by design — no theme toggle.
- Zero JS ships by default; the interactive pieces are per-page modules under
  `src/scripts/`, loaded only on the pages that use them.
- Images go through `astro:assets` to AVIF/WebP with `srcset` and intrinsic
  dimensions. Icons, fonts and OG cards are self-hosted — no third-party image
  or font requests at runtime.
- Respects `prefers-reduced-motion`: marquee, pulse and reveal all stop.
- The GitHub stat tiles and contribution grid ship with static values and are
  refreshed from the public GitHub API when they scroll into view. If the API
  is rate-limited the static values stay on screen.
- One known accessibility defect is recorded rather than fixed: colour contrast
  across the design system (106 nodes, WCAG AA). It is a design-token decision,
  not a bug with a mechanical fix — `docs/testing.md`, finding 5, lays out the
  options. The Playwright suite records it with a `test.fail()` that goes red
  the moment it is fixed.
- `scripts/` holds the one-off Python tooling the migration used —
  `compare_fidelity.py`, `extract_posts.py`, `fix_mojibake.py`,
  `image_report.py`. Two of them read the v1 files that this commit deletes, so
  they are kept as a record of how the port was verified, not as tools that
  still run.

## Deploy

Vercel, from `main`. `vercel.json` sets the framework preset, the build command
and `dist/` as the output; nothing needs configuring in the dashboard.

`CNAME` and `_redirects` are kept as fallbacks for GitHub Pages and Netlify.
Both describe the v1 flat-file layout and are inert on Vercel.

## Credit

Layout and design tokens follow the MIT-licensed design-system reference published at
[ig-imanish/manixh](https://github.com/ig-imanish/manixh) (manixh.dev), which is released
for exactly this purpose. All code here is written from scratch; all content is my own.
