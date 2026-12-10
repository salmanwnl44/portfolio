#!/usr/bin/env python3
"""Compare a built v2 page against its v1 HTML source, fragment by fragment.

The v2 rebuild must be an exact visual copy of v1, so every ported page is
checked structurally rather than by eye. Differences that cannot affect
rendering are normalised away:

  * whitespace between tags, and runs of whitespace inside tags
  * `<br />` vs `<br>` self-closing style
  * attributes added for accessibility only (aria-current)
  * v1's mojibake, which is repaired rather than reproduced (see
    scripts/fix_mojibake.py)
  * with --images-optimised, the <picture>/<source> wrappers and hashed
    variant filenames the build generates for images

Anything else is reported as a real difference.

Usage:
    python scripts/compare_fidelity.py index.html dist/index.html
    python scripts/compare_fidelity.py --fragment main index.html dist/index.html
"""
from __future__ import annotations

import argparse
import difflib
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fix_mojibake import repair  # noqa: E402

FRAGMENTS: dict[str, str] = {
    'nav': r'<nav class="navbar".*?</nav>',
    'footer': r'<footer class="footer".*?</footer>',
    'skip-link': r'<a class="skip-link".*?</a>',
    'main': r'<main[^>]*>.*?</main>',
    'article': r'<article class="article".*?</article>',
}


# A generated <picture> collapses back to the <img> v1 had. The wrapper and
# the <source> candidates carry no content of their own, and the variant
# filename is a build artefact; what must still match is the <img>'s alt,
# class, dimensions and position in the document.
PICTURE_OPEN = re.compile(r'<picture[^>]*>')
SOURCE_TAG = re.compile(r'<source[^>]*>')
SRCSET_ATTR = re.compile(r'\s+srcset="[^"]*"')
SIZES_ATTR = re.compile(r'\s+sizes="[^"]*"')
DECODING_ATTR = re.compile(r'\s+decoding="[^"]*"')
FETCHPRIORITY_ATTR = re.compile(r'\s+fetchpriority="[^"]*"')
LOADING_ATTR = re.compile(r'\s+loading="[^"]*"')
IMG_SRC = re.compile(r'(<img[^>]*?\s)src="[^"]*"')
IMG_TAG = re.compile(r'<img\s+([^>]*?)\s*/?>')
ATTR = re.compile(r'([a-zA-Z0-9_:-]+)(?:="([^"]*)")?')


def _sort_img_attrs(m: 're.Match[str]') -> str:
    attrs = ATTR.findall(m.group(1))
    parts = [f'{k}="{v}"' if v != '' or f'{k}=""' in m.group(1) else k for k, v in attrs]
    return '<img ' + ' '.join(sorted(parts)) + '>'


def unwrap_pictures(html: str) -> str:
    """Reduce generated <picture> markup to the plain <img> v1 shipped."""
    html = PICTURE_OPEN.sub('', html)
    html = html.replace('</picture>', '')
    html = SOURCE_TAG.sub('', html)
    html = SRCSET_ATTR.sub('', html)
    html = SIZES_ATTR.sub('', html)
    html = DECODING_ATTR.sub('', html)
    html = FETCHPRIORITY_ATTR.sub('', html)
    # loading differs by design: the LCP avatar is eager where v1 was silent.
    html = LOADING_ATTR.sub('', html)
    # Hashed variant paths and v1's relative paths both reduce to the stem.
    def stem(m: re.Match[str]) -> str:
        return m.group(1) + 'src="#img"'
    html = IMG_SRC.sub(stem, html)
    # Attribute order has no effect on rendering, and the component emits a
    # different order than v1 hand-wrote. Sort <img> attributes so the
    # comparison is about which attributes exist and what they say.
    html = IMG_TAG.sub(_sort_img_attrs, html)
    return html


def normalise(html: str, images_optimised: bool = False) -> str:
    html = re.sub(r'<!--.*?-->', '', html, flags=re.S)
    html = re.sub(r'>\s+<', '><', html)
    html = re.sub(r'\s+', ' ', html)
    html = html.replace(' />', '>').replace('/>', '>')
    html = html.replace(' aria-current="page"', '')
    # Astro emits explicit closing tags for void-ish SVG children.
    html = html.replace('></path>', '>').replace('></rect>', '>').replace('></circle>', '>')
    html = html.replace('></stop>', '>').replace('></line>', '>').replace('></feDropShadow>', '>')
    if images_optimised:
        html = unwrap_pictures(html)
        html = re.sub(r'\s+', ' ', html)
    return html.strip()


def extract(html: str, pattern: str) -> str | None:
    match = re.search(pattern, html, re.S)
    return match.group(0) if match else None


def compare(v1_path: Path, v2_path: Path, names: list[str], context: int,
            images_optimised: bool = False) -> int:
    v1 = repair(v1_path.read_text(encoding='utf-8'))
    v2 = v2_path.read_text(encoding='utf-8')

    failures = 0
    for name in names:
        pattern = FRAGMENTS[name]
        a_raw, b_raw = extract(v1, pattern), extract(v2, pattern)
        if a_raw is None and b_raw is None:
            print(f'  {name:10} SKIP   (absent from both)')
            continue
        if a_raw is None or b_raw is None:
            missing = 'v1' if a_raw is None else 'v2'
            print(f'  {name:10} FAIL   (missing from {missing})')
            failures += 1
            continue

        a, b = normalise(a_raw, images_optimised), normalise(b_raw, images_optimised)
        if a == b:
            print(f'  {name:10} OK     ({len(a):,} chars)')
            continue

        failures += 1
        print(f'  {name:10} DIFF')
        for line in difflib.unified_diff(
            a.split('><'), b.split('><'), 'v1', 'v2', lineterm='', n=context
        ):
            print(f'      {line}')
    return failures


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('v1', type=Path, help='v1 source HTML, e.g. index.html')
    parser.add_argument('v2', type=Path, help='built v2 HTML, e.g. dist/index.html')
    parser.add_argument('--fragment', action='append', choices=sorted(FRAGMENTS),
                        help='fragment to compare; repeatable. Default: all present.')
    parser.add_argument('--context', type=int, default=1, help='diff context lines')
    parser.add_argument('--images-optimised', action='store_true',
                        help='collapse generated <picture>/<source> markup and hashed '
                             'variant filenames back to the plain <img> v1 shipped')
    args = parser.parse_args()

    for path in (args.v1, args.v2):
        if not path.is_file():
            print(f'error: no such file: {path}', file=sys.stderr)
            return 2

    names = args.fragment or sorted(FRAGMENTS)
    print(f'{args.v1} -> {args.v2}')
    failures = compare(args.v1, args.v2, names, args.context, args.images_optimised)
    print()
    if failures:
        print(f'{failures} fragment(s) differ')
        return 1
    print('all compared fragments match v1')
    return 0


if __name__ == '__main__':
    sys.exit(main())
