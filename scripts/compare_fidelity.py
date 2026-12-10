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


def normalise(html: str) -> str:
    html = re.sub(r'<!--.*?-->', '', html, flags=re.S)
    html = re.sub(r'>\s+<', '><', html)
    html = re.sub(r'\s+', ' ', html)
    html = html.replace(' />', '>').replace('/>', '>')
    html = html.replace(' aria-current="page"', '')
    # Astro emits explicit closing tags for void-ish SVG children.
    html = html.replace('></path>', '>').replace('></rect>', '>').replace('></circle>', '>')
    html = html.replace('></stop>', '>').replace('></line>', '>').replace('></feDropShadow>', '>')
    return html.strip()


def extract(html: str, pattern: str) -> str | None:
    match = re.search(pattern, html, re.S)
    return match.group(0) if match else None


def compare(v1_path: Path, v2_path: Path, names: list[str], context: int) -> int:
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

        a, b = normalise(a_raw), normalise(b_raw)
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
    args = parser.parse_args()

    for path in (args.v1, args.v2):
        if not path.is_file():
            print(f'error: no such file: {path}', file=sys.stderr)
            return 2

    names = args.fragment or sorted(FRAGMENTS)
    print(f'{args.v1} -> {args.v2}')
    failures = compare(args.v1, args.v2, names, args.context)
    print()
    if failures:
        print(f'{failures} fragment(s) differ')
        return 1
    print('all compared fragments match v1')
    return 0


if __name__ == '__main__':
    sys.exit(main())
