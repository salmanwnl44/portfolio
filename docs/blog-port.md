# Blog port (PR 4)

How the 11 v1 blog posts moved into Astro, what was repaired on the way, and
what a later PR still has to do.

## Scope

| Path | What it is |
| --- | --- |
| `scripts/extract_posts.py` | Does the port. Re-runnable; regenerates everything below. |
| `src/content/blog/<slug>.html` | 11 raw HTML body partials, verbatim v1 bytes. |
| `src/data/posts.ts` | Generated, typed manifest of every metadata field each post carries. |
| `src/layouts/PostLayout.astro` | The article chrome v1 repeated in all 11 files. |
| `src/pages/[post].astro` | The dynamic route; `getStaticPaths` returns exactly the 11 slugs. |
| `public/assets/blog/*.jpg` | The 6 post images, copied bit-for-bit from `assets/blog/`. |

v1's files (`*.html` at the repo root, `assets/`) are untouched. They are
deleted at cutover, not here.

## URLs do not change

The posts are live, indexed, and linked from LinkedIn, so the route is the v1
filename minus `.html`:

```
blog-yavin-stack.html   ->   src/pages/[post].astro  ->   dist/blog-yavin-stack.html   ->   /blog-yavin-stack
```

`build.format: 'file'` plus `trailingSlash: 'never'` emit flat files, and
Vercel's `cleanUrls` serves them without the extension. The 11 slugs are an
explicit tuple in `scripts/extract_posts.py`, not a glob: a new file at the
repo root must not silently become a route, and a renamed one must break the
build.

## The encoding corruption

All 11 posts were UTF-8 text that got decoded as cp1252 and re-saved as UTF-8.
Every non-ASCII character in them is garbage, and has been for as long as the
posts have been live:

| v1 serves today | should be | where |
| --- | --- | --- |
| `â† all posts` | `← all posts` | back-link, all 11 posts |
| `Build log Â· Yavin v1.2.0` | `Build log · Yavin v1.2.0` | kicker lines |
| `intelligence as infrastructure â€”` | `intelligence as infrastructure —` | titles, prose, standfirsts |
| `<span class="ico">âœ“</span>` | `<span class="ico">✓</span>` | `.alert-tip` icons |
| `Designed &amp; Made with â¤ï¸` | `Designed & Made with ❤️` | footer, all 11 posts |
| `â”Œâ”€â”€â”¬â”€â”€â”` | `┌──┬──┐` | `blog-yavin-architect` architecture diagrams |

`scripts/fix_mojibake.py` reverses it. It is a generic cp1252/UTF-8
round-trip, not a character allowlist: an allowlist was tried and rejected
because it missed cases nobody thought to list, the `❤️` in the footer among
them (two codepoints, `U+2764 U+FE0F`, six mojibake characters). A pass is
only committed if the whole string survives the round trip, so legitimately
accented text would be left alone, and it is idempotent.

Characters repaired, per file:

| post | total | prose | inside `<pre>` |
| --- | --- | --- | --- |
| `blog-building-it-myself` | 20 | 20 | 0 |
| `blog-connduit-engineering-record` | 42 | 41 | 1 |
| `blog-connduit-v0-0-1` | 96 | 22 | 74 |
| `blog-connduit-v0-1-0` | 26 | 26 | 0 |
| `blog-introducing-yavin` | 35 | 35 | 0 |
| `blog-ipc-closure-bug` | 22 | 19 | 3 |
| `blog-multi-agent-backend` | 31 | 27 | 4 |
| `blog-multi-provider-mcp` | 27 | 27 | 0 |
| `blog-sandboxing-test-runs` | 17 | 13 | 4 |
| `blog-yavin-architect` | 1,039 | 13 | 1,026 |
| `blog-yavin-stack` | 39 | 39 | 0 |
| **total** | **1,394** | **282** | **1,112** |

"Total" is the count of non-ASCII characters in the repaired document. Every
one of them was corrupted in the source: the raw files hold ~3x as many
non-ASCII characters (one per byte of each original sequence) and no
correctly-encoded non-ASCII at all, because the damage was applied to whole
files. The 282 prose characters are the ~292 figure from the original survey;
the rest is `blog-yavin-architect`'s box-drawing art and the Rust/TOML samples
in the Connduit posts.

## Why raw HTML partials, not Markdown or MDX

The requirement is an exact copy of v1's rendered article content. Markdown and
MDX both fail it:

- **Markdown** re-renders fenced code through Shiki. v1's `<pre>` blocks carry
  hand-rolled highlighting (`<span class="k">`, `<span class="c">`,
  `<span class="s">`) that Shiki would replace with its own markup and theme.
- **MDX** parses `{` as the start of a JSX expression. The posts contain
  JavaScript, Rust and TOML samples full of braces; they would not compile.
- The prose also uses custom-classed `.alert`, `.figure`, `.code`, `.list`,
  `.pillar`, `.quote-card`, `.tag-row` and `.mark` structures that have no
  Markdown spelling, and SVG icons inline in the body.

So the bodies stay as HTML and are injected with `set:html`. They are
build-time repo content generated from v1's own files, never user input, so
there is no injection surface.

Same reasoning drives the `*Html` fields in `src/data/posts.ts`. Astro escapes
`&`, `<`, `>`, `"` and `'` in text expressions, so interpolating
*"I rebuilt what already existed, and I'd do it again"* as text emits `&#39;`
where v1 has a bare apostrophe, and `Issues & PRs` would round-trip through
`&amp;`. The renderable header fragments are therefore stored as verbatim v1
inner HTML and injected; the plain-text fields beside them exist for PR 7.

## Why a script, not transcription

~150 KB of hand-written HTML. Retyping it -- or passing it through a language
model -- risks silent paraphrasing that no reviewer would catch in a diff that
size. `scripts/extract_posts.py` moves the bytes mechanically and asserts the
invariants it relies on instead of assuming them: exactly one `<article>` and
one `<header class="article-head">` per file, an identical back-link and author
block across all 11, an unchanged `.post-meta` attribute set, a `<time>` label
that agrees with the visible date, and an `og:image` that matches the hero
figure wherever both exist. If v1 ever disagrees with itself the script exits
rather than normalising the difference away.

To re-run it:

```sh
python -X utf8 scripts/extract_posts.py            # rewrite bodies + manifest
python -X utf8 scripts/extract_posts.py --dry-run   # report only
```

## Verification

```sh
python -X utf8 scripts/fix_mojibake.py              # 21-case self-test
ASTRO_TELEMETRY_DISABLED=1 npm run check            # 0 errors
ASTRO_TELEMETRY_DISABLED=1 npm run build            # 11 routes + index
python -X utf8 scripts/compare_fidelity.py \
  --fragment article --fragment nav --fragment footer \
  blog-yavin-stack.html dist/blog-yavin-stack.html
```

All 11 posts report `all compared fragments match v1` for `article`, `nav` and
`footer`. `compare_fidelity.py` collapses whitespace, which is the one thing
that matters inside `<pre>`, so the 15 `<pre>` blocks across the 11 posts were
additionally compared byte-for-byte against the repaired v1 source; all 15 are
identical.

## Per-post metadata quirks found

- **`blog-sandboxing-test-runs`** is the outlier: no `<meta name="author">`, no
  `og:image`, no `article:published_time`, no `twitter:card`, no JSON-LD, and
  its date is a bare `Nov 2026` string rather than a `<time datetime>`
  element. `publishedTime`, `jsonLd` and `dateTime` are `null` for it in the
  manifest.
- **5 of 11** posts have no `og:image`: the three Connduit posts,
  `blog-yavin-architect` and `blog-sandboxing-test-runs`. Those are exactly the
  five with no `<figure>` in the body.
- **2 of 11** posts have no kicker line (`blog-introducing-yavin`,
  `blog-sandboxing-test-runs`); `metaHtml` is `null` and `kicker` is `[]`.
- **2 of 11** posts have JSON-LD `keywords` (`blog-introducing-yavin`,
  `blog-yavin-stack`).
- Where `og:image` exists it is always the first `<figure class="figure">`
  image, which is why `hero` doubles as the OG image source.

## Left for later PRs

- **SEO (PR 7).** Open Graph, Twitter cards, generated OG images, JSON-LD,
  sitemap and RSS. Every field needed is already in `src/data/posts.ts`
  (`ogTitle`, `ogDescription`, `ogImage`, `twitterCard`, `publishedTime`,
  `jsonLd`, `hero`, `dateTime`, `readingTime`, `kicker`), so that PR never has
  to re-parse v1 HTML. `PostLayout` forwards a `head` slot for it.
- **Images (image-optimisation PR).** The `<img>` tags are v1's exactly,
  `width`/`height`/`loading` included, and the JPEGs are plain copies under
  `public/assets/blog/`. Nothing here runs through `astro:assets` yet.
- **`public/assets/portrait-anime.jpg`.** The author avatar is referenced by
  `PostLayout` with v1's own path but ships with the static pages (PR 5);
  `public/assets/blog/` is the only image directory in this PR's scope. Until
  that lands, the avatar 404s in a local `dist` preview.
- **The blog index.** `blog.html` is a static page and belongs to the static
  pages PR. `src/data/posts.ts` exports `posts` and `slugs` for it; note the
  array is ordered by slug, so an index should sort on `publishedTime` itself.
