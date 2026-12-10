#!/usr/bin/env python3
"""Port the 11 v1 blog posts into the Astro tree, byte-for-byte.

Why this is a script and not hand-transcription
-----------------------------------------------
The requirement for the v2 rebuild is an *exact* copy of v1's rendered
article content: ~150 KB of hand-written HTML, including hand-rolled syntax
highlighting (`<span class="k">`, `<span class="c">`, `<span class="s">`)
inside `<pre>` blocks and ASCII-art architecture diagrams. Retyping that by
hand -- or through a language model -- risks silent paraphrasing that no
reviewer would catch. So the bytes are moved mechanically and verified
afterwards with `scripts/compare_fidelity.py`.

What it does, per `blog-*.html` at the repo root
------------------------------------------------
1. Reads the file as UTF-8 and runs `scripts/fix_mojibake.repair` over it.
   Every one of the 11 posts is corrupted: the files were UTF-8, decoded as
   cp1252, and re-saved as UTF-8, so em dashes, middots, curly quotes, arrows,
   check marks, the footer heart and -- in blog-yavin-architect.html -- entire
   box-drawing architecture diagrams are all garbage on production today.
2. Extracts the inner HTML of `<article class="article">` verbatim.
3. Splits off `<header class="article-head">`: that chrome is rendered from
   typed data by `src/layouts/PostLayout.astro`, so it must not be duplicated
   into all 11 bodies.
4. Writes the remaining body to `src/content/blog/<slug>.html` with no
   reformatting, re-indenting or re-wrapping. Whitespace inside `<pre>` is
   load-bearing.
5. Collects every metadata field each post carries -- including the ones only
   PR 7 (SEO) will use -- and regenerates the typed manifest
   `src/data/posts.ts`.

Invariants that must hold across all 11 posts are asserted, not assumed: if
v1 ever disagrees with itself, this fails loudly instead of silently
normalising the difference away.

Usage:
    python -X utf8 scripts/extract_posts.py            # write the port
    python -X utf8 scripts/extract_posts.py --dry-run   # report only
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fix_mojibake import repair  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
CONTENT_DIR = REPO / 'src' / 'content' / 'blog'
MANIFEST = REPO / 'src' / 'data' / 'posts.ts'

# The 11 v1 filenames minus '.html'. These are the live URLs -- /blog-yavin-stack
# and friends are indexed and linked from LinkedIn -- so the list is explicit
# rather than globbed: a new file at the repo root must not silently become a
# route, and a renamed one must break the build.
SLUGS = (
    'blog-building-it-myself',
    'blog-connduit-engineering-record',
    'blog-connduit-v0-0-1',
    'blog-connduit-v0-1-0',
    'blog-introducing-yavin',
    'blog-ipc-closure-bug',
    'blog-multi-agent-backend',
    'blog-multi-provider-mcp',
    'blog-sandboxing-test-runs',
    'blog-yavin-architect',
    'blog-yavin-stack',
)

# Chrome that is identical in all 11 posts and therefore lives in PostLayout
# rather than in the manifest. Asserted below so the layout cannot drift from v1.
EXPECTED_BACK_LINK = '<a class="back-link" href="./blog">← all posts</a>'
EXPECTED_POST_META_OPEN = '<div class="post-meta" style="margin-bottom:10px">'
EXPECTED_AUTHOR = (
    '<img src="./assets/portrait-anime.jpg" alt="Salman Ansari" width="36" height="36" />',
    'Salman Ansari',
)

ARTICLE_RE = re.compile(r'<article class="article">(.*)</article>', re.S)
HEAD_RE = re.compile(r'<header class="article-head">(.*?)</header>', re.S)
POST_META_RE = re.compile(r'<div class="post-meta"[^>]*>(.*?)</div>', re.S)
TITLE_H1_RE = re.compile(r'<h1 class="article-title">(.*?)</h1>', re.S)
DESC_RE = re.compile(r'<p class="article-desc">(.*?)</p>', re.S)
AUTHOR_META_RE = re.compile(r'<div class="author-meta">(.*?)</div>', re.S)
AUTHOR_IMG_RE = re.compile(r'<div class="author">\s*(<img[^>]*>)', re.S)
AUTHOR_NAME_RE = re.compile(r'<div class="author-name">(.*?)</div>', re.S)
TIME_RE = re.compile(r'<time datetime="([^"]*)">(.*?)</time>', re.S)
FIGURE_IMG_RE = re.compile(r'<figure class="figure">\s*<img([^>]*)>', re.S)
ATTR_RE = re.compile(r'([a-zA-Z-]+)(?:="([^"]*)")?')
LDJSON_RE = re.compile(
    r'<script type="application/ld\+json">\s*(\{.*?\})\s*</script>', re.S
)
TAG_RE = re.compile(r'<[^>]+>')


def meta_content(doc: str, *, name: str = '', prop: str = '') -> str | None:
    """Read a <meta> content attribute, HTML-entity-decoded."""
    key, value = ('name', name) if name else ('property', prop)
    pattern = rf'<meta {key}="{re.escape(value)}" content="([^"]*)"\s*/?>'
    match = re.search(pattern, doc)
    return html.unescape(match.group(1)) if match else None


def parse_attrs(raw: str) -> dict[str, str]:
    return {m.group(1): html.unescape(m.group(2) or '') for m in ATTR_RE.finditer(raw)}


def text_of(fragment: str) -> str:
    """Plain text of an HTML fragment, for the metadata-only fields."""
    return html.unescape(TAG_RE.sub('', fragment)).strip()


@dataclass
class Post:
    slug: str
    title: str
    description: str
    og_title: str | None
    og_description: str | None
    og_image: str | None
    twitter_card: str | None
    published_time: str | None
    json_ld: dict | None
    title_html: str
    desc_html: str
    meta_html: str | None
    author_meta_html: str
    kicker: list[str]
    date_time: str | None
    date_label: str
    reading_time: str
    hero: dict | None
    body: str
    repaired: int = 0
    repaired_in_pre: int = 0
    warnings: list[str] = field(default_factory=list)


def require(match: re.Match | None, what: str, slug: str) -> re.Match:
    if match is None:
        raise SystemExit(f'{slug}: could not find {what}')
    return match


def count_non_ascii(text: str) -> int:
    return sum(1 for ch in text if ord(ch) > 127)


def extract(slug: str) -> Post:
    source = REPO / f'{slug}.html'
    raw = source.read_text(encoding='utf-8')
    doc = repair(raw)

    # Every non-ASCII character in the repaired document was mojibake in the
    # source: the corruption was applied to whole files, so v1 holds no
    # correctly-encoded non-ASCII at all (raw non-ASCII counts run ~3x these,
    # one per byte of the original sequence).
    repaired = count_non_ascii(doc)
    repaired_in_pre = sum(
        count_non_ascii(block) for block in re.findall(r'<pre.*?</pre>', doc, re.S)
    )

    article = require(ARTICLE_RE.search(doc), '<article class="article">', slug).group(1)
    if doc.count('<article') != 1:
        raise SystemExit(f'{slug}: expected exactly one <article>')

    if article.count('<header class="article-head">') != 1:
        raise SystemExit(f'{slug}: expected exactly one <header class="article-head">')
    head = require(HEAD_RE.search(article), '<header class="article-head">', slug)
    body = article[: head.start()] + article[head.end():]
    head_html = head.group(1)

    if EXPECTED_BACK_LINK not in head_html:
        raise SystemExit(f'{slug}: back-link differs from the other posts')
    author_img = require(AUTHOR_IMG_RE.search(head_html), 'author image', slug).group(1)
    author_name = require(AUTHOR_NAME_RE.search(head_html), 'author name', slug).group(1)
    if (author_img, author_name) != EXPECTED_AUTHOR:
        raise SystemExit(f'{slug}: author block differs from the other posts')

    # `.post-meta` is the kicker line. Two posts (blog-introducing-yavin,
    # blog-sandboxing-test-runs) never had one.
    meta_match = POST_META_RE.search(head_html)
    meta_html: str | None = None
    kicker: list[str] = []
    if meta_match:
        if not head_html[meta_match.start():].startswith(EXPECTED_POST_META_OPEN):
            raise SystemExit(f'{slug}: unexpected .post-meta attributes')
        meta_html = meta_match.group(1).strip()
        kicker = [
            text_of(span)
            for span in re.findall(r'<span(?! class="sep")[^>]*>(.*?)</span>', meta_html, re.S)
        ]

    title_html = require(TITLE_H1_RE.search(head_html), 'article title', slug).group(1)
    desc_html = require(DESC_RE.search(head_html), 'article description', slug).group(1)
    author_meta_html = require(
        AUTHOR_META_RE.search(head_html), 'author meta line', slug
    ).group(1).strip()

    time_match = TIME_RE.search(author_meta_html)
    date_time = time_match.group(1) if time_match else None
    parts = [part.strip() for part in text_of(author_meta_html).split('·')]
    if len(parts) != 2:
        raise SystemExit(f'{slug}: author meta line is not "<date> · <n> min read"')
    date_label, reading_time = parts
    if time_match and text_of(time_match.group(2)) != date_label:
        raise SystemExit(f'{slug}: <time> label disagrees with the meta line')

    hero: dict | None = None
    figure = FIGURE_IMG_RE.search(body)
    if figure:
        attrs = parse_attrs(figure.group(1))
        hero = {
            'src': attrs['src'],
            'alt': attrs['alt'],
            'width': int(attrs['width']) if 'width' in attrs else None,
            'height': int(attrs['height']) if 'height' in attrs else None,
            'loading': attrs.get('loading'),
        }

    og_image = meta_content(doc, prop='og:image')
    warnings: list[str] = []
    if og_image and hero and og_image != hero['src']:
        warnings.append(f'og:image {og_image} is not the hero image {hero["src"]}')
    if og_image and not hero:
        warnings.append(f'og:image {og_image} but the article has no <figure>')

    ld_match = LDJSON_RE.search(doc)
    json_ld = json.loads(ld_match.group(1)) if ld_match else None
    if json_ld is None:
        warnings.append('no JSON-LD in v1 (PR 7 will have to synthesise it)')
    if meta_content(doc, name='author') is None:
        warnings.append('no <meta name="author"> in v1')

    return Post(
        slug=slug,
        title=html.unescape(
            require(re.search(r'<title>(.*?)</title>', doc, re.S), '<title>', slug).group(1)
        ),
        description=meta_content(doc, name='description') or '',
        og_title=meta_content(doc, prop='og:title'),
        og_description=meta_content(doc, prop='og:description'),
        og_image=og_image,
        twitter_card=meta_content(doc, name='twitter:card'),
        published_time=meta_content(doc, prop='article:published_time'),
        json_ld=json_ld,
        title_html=title_html,
        desc_html=desc_html,
        meta_html=meta_html,
        author_meta_html=author_meta_html,
        kicker=kicker,
        date_time=date_time,
        date_label=date_label,
        reading_time=reading_time,
        hero=hero,
        body=body.strip() + '\n',
        repaired=repaired,
        repaired_in_pre=repaired_in_pre,
        warnings=warnings,
    )


def ts(value) -> str:
    """Render a Python value as a TypeScript literal."""
    if value is None:
        return 'null'
    if isinstance(value, bool):
        return 'true' if value else 'false'
    if isinstance(value, int):
        return str(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (list, tuple)):
        return '[' + ', '.join(ts(item) for item in value) + ']'
    raise TypeError(type(value))


MANIFEST_HEADER = '''/**
 * Typed manifest for the 11 v1 blog posts.
 *
 * GENERATED by `python -X utf8 scripts/extract_posts.py` -- edit that script,
 * not this file. The bodies live beside it in `src/content/blog/<slug>.html`
 * and are injected verbatim by `src/pages/[post].astro`.
 *
 * Why raw HTML partials instead of Markdown or MDX:
 *   - the posts carry hand-rolled syntax highlighting (`<span class="k">`,
 *     `<span class="c">`, `<span class="s">`) inside `<pre>`. Markdown would
 *     re-render those code blocks through Shiki and emit different markup.
 *   - MDX would parse `{` in the JavaScript, Rust and TOML samples as a JSX
 *     expression and fail to compile.
 *   - the prose uses custom-classed `.alert`, `.figure`, `.code`, `.list`,
 *     `.pillar`, `.quote-card` and `.mark` structures that have no Markdown
 *     spelling.
 * Raw HTML + `set:html` is the only option that is byte-exact, which is the
 * requirement: v1's rendered article content must survive the port unchanged.
 *
 * The `*Html` fields are verbatim v1 inner HTML and are injected with
 * `set:html`, which is what keeps apostrophes and ampersands from being
 * re-escaped into `&#39;`/`&amp;`. The plain-text fields beside them are for
 * PR 7 (Open Graph, Twitter cards, generated OG images, JSON-LD, sitemap,
 * RSS), so that PR never has to re-parse the v1 HTML.
 */

/** The `application/ld+json` BlogPosting v1 already embedded, where it had one. */
export interface BlogPostJsonLd {
  /** `@context` is always https://schema.org and `@type` always BlogPosting. */
  headline: string;
  datePublished: string;
  authorName: string;
  authorUrl: string;
  /** Relative, as v1 wrote it (`./assets/blog/...`). */
  image: string | null;
  /** Comma-separated; only 2 of the 11 posts had any. */
  keywords: string | null;
}

/** The first `<figure class="figure">` image, which v1 also used as og:image. */
export interface BlogPostHero {
  src: string;
  alt: string;
  width: number | null;
  height: number | null;
  loading: string | null;
}

export interface BlogPost {
  /** v1 filename minus `.html`; also the route. Changing one breaks a live URL. */
  slug: string;

  // --- <head>, decoded to plain text. Consumed by PR 7. ---
  /** The full v1 `<title>`, suffix included. */
  title: string;
  description: string;
  ogTitle: string | null;
  ogDescription: string | null;
  /** Relative, as v1 wrote it. 4 of the 11 posts had none. */
  ogImage: string | null;
  twitterCard: string | null;
  /** `article:published_time`. Absent on blog-sandboxing-test-runs. */
  publishedTime: string | null;
  jsonLd: BlogPostJsonLd | null;

  // --- rendered article header: verbatim v1 inner HTML, injected with set:html ---
  /** `<h1 class="article-title">` inner HTML. */
  titleHtml: string;
  /** `<p class="article-desc">` inner HTML; some carry `<strong>` or `<code>`. */
  descHtml: string;
  /** `<div class="post-meta">` inner HTML, or null where v1 had no kicker line. */
  metaHtml: string | null;
  /** `<div class="author-meta">` inner HTML, `<time>` element included. */
  authorMetaHtml: string;

  // --- the same information as data, for PR 7 and future listings ---
  /** Kicker segments with the `·` separators dropped. Empty where there is no kicker. */
  kicker: readonly string[];
  /** `<time datetime>`. Null on blog-sandboxing-test-runs, which printed a bare string. */
  dateTime: string | null;
  /** The visible date, e.g. `24 January 2026` or `Nov 2026`. */
  dateLabel: string;
  /** e.g. `7 min read`. */
  readingTime: string;
  hero: BlogPostHero | null;
}

/**
 * Ordered by slug, not by date: this is a lookup table for the 11 routes, and
 * `publishedTime` is here so the blog index can sort however it likes.
 *
 * `satisfies readonly BlogPost[]` rather than a type annotation, so a missing
 * or misspelt field is a compile error while the literal types stay narrow.
 */
export const posts = [
'''

MANIFEST_FOOTER = '''] as const satisfies readonly BlogPost[];

/** Route slugs, for `getStaticPaths`. */
export const slugs = posts.map((post) => post.slug);
'''


def render_manifest(posts: list[Post]) -> str:
    out = [MANIFEST_HEADER]
    for post in posts:
        if post.json_ld is None:
            ld = 'null'
        else:
            author = post.json_ld.get('author', {})
            ld = (
                '{\n'
                f'      headline: {ts(post.json_ld["headline"])},\n'
                f'      datePublished: {ts(post.json_ld["datePublished"])},\n'
                f'      authorName: {ts(author.get("name"))},\n'
                f'      authorUrl: {ts(author.get("url"))},\n'
                f'      image: {ts(post.json_ld.get("image"))},\n'
                f'      keywords: {ts(post.json_ld.get("keywords"))},\n'
                '    }'
            )
        if post.hero is None:
            hero = 'null'
        else:
            hero = (
                '{\n'
                f'      src: {ts(post.hero["src"])},\n'
                f'      alt: {ts(post.hero["alt"])},\n'
                f'      width: {ts(post.hero["width"])},\n'
                f'      height: {ts(post.hero["height"])},\n'
                f'      loading: {ts(post.hero["loading"])},\n'
                '    }'
            )
        out.append(
            '  {\n'
            f'    slug: {ts(post.slug)},\n'
            f'    title: {ts(post.title)},\n'
            f'    description: {ts(post.description)},\n'
            f'    ogTitle: {ts(post.og_title)},\n'
            f'    ogDescription: {ts(post.og_description)},\n'
            f'    ogImage: {ts(post.og_image)},\n'
            f'    twitterCard: {ts(post.twitter_card)},\n'
            f'    publishedTime: {ts(post.published_time)},\n'
            f'    jsonLd: {ld},\n'
            f'    titleHtml: {ts(post.title_html)},\n'
            f'    descHtml: {ts(post.desc_html)},\n'
            f'    metaHtml: {ts(post.meta_html)},\n'
            f'    authorMetaHtml: {ts(post.author_meta_html)},\n'
            f'    kicker: {ts(post.kicker)},\n'
            f'    dateTime: {ts(post.date_time)},\n'
            f'    dateLabel: {ts(post.date_label)},\n'
            f'    readingTime: {ts(post.reading_time)},\n'
            f'    hero: {hero},\n'
            '  },\n'
        )
    out.append(MANIFEST_FOOTER)
    return ''.join(out)


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument('--dry-run', action='store_true',
                        help='report what would be written, touch nothing')
    args = parser.parse_args()

    posts = [extract(slug) for slug in SLUGS]

    if not args.dry_run:
        CONTENT_DIR.mkdir(parents=True, exist_ok=True)
        MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        for post in posts:
            (CONTENT_DIR / f'{post.slug}.html').write_text(post.body, encoding='utf-8',
                                                           newline='\n')
        MANIFEST.write_text(render_manifest(posts), encoding='utf-8', newline='\n')

    print(f'{"post":40} {"body":>7} {"fixed":>6} {"prose":>6} {"code":>6}')
    totals = [0, 0, 0]
    for post in posts:
        prose = post.repaired - post.repaired_in_pre
        totals = [totals[0] + len(post.body), totals[1] + prose,
                  totals[2] + post.repaired_in_pre]
        print(f'{post.slug:40} {len(post.body):7,} {post.repaired:6,} '
              f'{prose:6,} {post.repaired_in_pre:6,}')
    print(f'{"TOTAL (11 posts)":40} {totals[0]:7,} {totals[1] + totals[2]:6,} '
          f'{totals[1]:6,} {totals[2]:6,}')

    print()
    for post in posts:
        for warning in post.warnings:
            print(f'note: {post.slug}: {warning}')
    if args.dry_run:
        print('\ndry run: nothing written')
    else:
        print(f'\nwrote {len(posts)} bodies to {CONTENT_DIR.relative_to(REPO)}'
              f' and {MANIFEST.relative_to(REPO)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
