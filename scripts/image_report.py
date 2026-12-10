#!/usr/bin/env python3
"""Measure the v2 image pipeline against v1's unoptimised payload.

v1 ships every image at full resolution as a single JPEG/PNG, regardless of the
size it is displayed at. v2 serves AVIF first, WebP second and a raster
fallback last, each resized to the box it actually occupies
(`src/components/Figure.astro`, `src/components/Avatar.astro`).

This script answers one question per image: *how many bytes does a visitor
download?* It encodes each variant with the project's own `sharp` at the exact
quality the components use -- the quality constants are read out of the
component sources rather than restated here, so the two cannot drift -- then
compares:

  v1              the single file v1 serves, as it sits in `assets/`
  v2 modern 2x    the one AVIF variant a current browser on a 2x screen picks
  v2 worst case   the raster fallback a browser with neither AVIF nor WebP picks

"Worst case" is the honest ceiling: it is what an old Safari or a social-card
scraper gets, and it is the number to use when claiming a floor on the saving.

Nothing here changes a file. Requires `node` and the repo's `node_modules`
(`npm ci`); no Python dependencies beyond the standard library.

Usage:
    python -X utf8 scripts/image_report.py
    python -X utf8 scripts/image_report.py --dist dist   # also audit built output
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FIGURE_COMPONENT = ROOT / 'src' / 'components' / 'Figure.astro'
AVATAR_COMPONENT = ROOT / 'src' / 'components' / 'Avatar.astro'

#: `.wrap` is max-width 700px with 18px of padding either side.
FIGURE_CSS_WIDTH = 664
#: Density ladder Avatar.astro serves.
AVATAR_DENSITIES = (1, 2, 3)

# Every image v1 ships, with how v1 uses it. `box` is the CSS pixel width the
# image is displayed at; `None` means "shown at its intrinsic size" (the
# og:image, which social scrapers fetch whole).
#
#   kind: 'figure' -> width-based srcset via Figure.astro
#         'avatar' -> density-based srcset via Avatar.astro
#         'og'     -> head metadata only; scrapers want a plain JPEG
#         'unused' -> referenced nowhere in v1; ships zero bytes in v2
MANIFEST: list[dict] = [
    {
        'file': 'assets/portrait.jpg',
        'kind': 'og',
        'box': None,
        'used_for': 'og:image in index.html head (not rendered on any page)',
    },
    {
        'file': 'assets/portrait-color.jpg',
        'kind': 'unused',
        'box': None,
        'used_for': 'nothing - no reference in any v1 HTML, CSS or JS',
    },
    {
        'file': 'assets/portrait-anime.jpg',
        'kind': 'avatar',
        'box': 128,
        'used_for': 'hero avatar front face (128x128)',
    },
    {
        'file': 'assets/portrait-anime.jpg',
        'kind': 'avatar',
        'box': 36,
        'used_for': 'blog byline avatar (36x36), 11 posts',
    },
    {
        'file': 'assets/portrait-real.jpg',
        'kind': 'avatar',
        'box': 128,
        'used_for': 'hero avatar back face (128x128)',
    },
    {
        'file': 'assets/openclaw.png',
        'kind': 'avatar',
        'box': 32,
        'used_for': 'OpenClaw logo (32x32)',
    },
    {
        'file': 'assets/roboflow.png',
        'kind': 'avatar',
        'box': 32,
        'used_for': 'Roboflow logo (32x32)',
    },
    {
        'file': 'assets/blog/yavin-welcome.jpg',
        'kind': 'figure',
        'box': FIGURE_CSS_WIDTH,
        'used_for': 'blog hero figure (800x411)',
    },
    {
        'file': 'assets/blog/yavin-launch.jpg',
        'kind': 'figure',
        'box': FIGURE_CSS_WIDTH,
        'used_for': 'blog hero figure (800x520)',
    },
    {
        'file': 'assets/blog/yavin-agent-steps.jpg',
        'kind': 'figure',
        'box': FIGURE_CSS_WIDTH,
        'used_for': 'blog hero figure (800x507)',
    },
    {
        'file': 'assets/blog/yavin-pending-approval.jpg',
        'kind': 'figure',
        'box': FIGURE_CSS_WIDTH,
        'used_for': 'blog figure (800x424)',
    },
    {
        'file': 'assets/blog/yavin-stack-2.jpg',
        'kind': 'figure',
        'box': FIGURE_CSS_WIDTH,
        'used_for': 'blog hero figure (800x412)',
    },
    {
        'file': 'assets/blog/yavin-stack-1.jpg',
        'kind': 'figure',
        'box': FIGURE_CSS_WIDTH,
        'used_for': 'blog figure (1154x834)',
    },
]

# Replicates astro:assets' sharp service: strip metadata (sharp's default),
# apply EXIF orientation, resize by width only, encode once per format.
NODE_PROBE = r"""
// The script lives in a temp dir, so `require('sharp')` would miss the repo's
// node_modules; resolve it against the project root instead (cwd).
const path = require('node:path');
const { createRequire } = require('node:module');
const sharp = createRequire(path.join(process.cwd(), 'package.json'))('sharp');

let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', async () => {
  const jobs = JSON.parse(raw);
  const out = [];
  for (const job of jobs) {
    const meta = await sharp(job.path).metadata();
    const base = {
      ...job,
      srcWidth: meta.width,
      srcHeight: meta.height,
      srcFormat: meta.format,
    };
    if (job.metaOnly) {
      out.push(base);
      continue;
    }
    const pipeline = sharp(job.path, { failOn: 'none', limitInputPixels: false }).rotate();
    if (job.width && job.width < meta.width) pipeline.resize({ width: job.width });
    const buf = await pipeline.toFormat(job.format, { quality: job.quality }).toBuffer();
    const encoded = await sharp(buf).metadata();
    out.push({ ...base, bytes: buf.length, outWidth: encoded.width, outHeight: encoded.height });
  }
  process.stdout.write(JSON.stringify(out));
});
"""


def read_quality(component: Path, name: str) -> int:
    """Pull a `const NAME = 74;` quality constant out of a component source."""
    match = re.search(rf'^const {name} = (\d+);', component.read_text(encoding='utf-8'), re.M)
    if not match:
        sys.exit(f'{component.name}: could not find `const {name} = <n>;`')
    return int(match.group(1))


def run_probe(jobs: list[dict]) -> list[dict]:
    with tempfile.TemporaryDirectory() as tmp:
        script = Path(tmp) / 'probe.cjs'
        script.write_text(NODE_PROBE, encoding='utf-8')
        proc = subprocess.run(
            ['node', str(script)],
            cwd=ROOT,
            input=json.dumps(jobs),
            capture_output=True,
            text=True,
        )
    if proc.returncode != 0:
        sys.exit(f'node/sharp probe failed:\n{proc.stderr.strip()}')
    return json.loads(proc.stdout)


def kb(n: int) -> str:
    return f'{n / 1024:,.1f}'


def pct(before: int, after: int) -> str:
    if before == 0:
        return '--'
    return f'{(before - after) / before * 100:.1f}%'


def build_jobs(quality: dict[str, dict[str, int]]) -> tuple[list[dict], list[dict]]:
    """Expand the manifest into one encode job per (image, format, width)."""
    jobs: list[dict] = []
    for index, entry in enumerate(MANIFEST):
        path = ROOT / entry['file']
        if not path.exists():
            sys.exit(f'missing v1 source: {entry["file"]}')
        if entry['kind'] == 'unused':
            continue

        if entry['kind'] == 'og':
            # Scrapers are not reliably AVIF- or WebP-capable: one plain JPEG.
            widths = {'1x': None}
            formats = {'jpeg': quality['avatar']['raster']}
        elif entry['kind'] == 'avatar':
            widths = {f'{d}x': entry['box'] * d for d in AVATAR_DENSITIES}
            formats = {
                'avif': quality['avatar']['avif'],
                'webp': quality['avatar']['webp'],
                ('png' if path.suffix == '.png' else 'jpeg'): quality['avatar']['raster'],
            }
        else:
            # Figure.astro: half-width for 1x phones, intrinsic width for
            # everything else (664 CSS px at 2x wants 1328px, which no source
            # has, so the intrinsic width *is* the retina variant).
            widths = {'half': None, 'full': None}
            formats = {
                'avif': quality['figure']['avif'],
                'webp': quality['figure']['webp'],
                'jpeg': quality['figure']['raster'],
            }

        for label, width in widths.items():
            for fmt, q in formats.items():
                jobs.append({
                    'entry': index,
                    'path': str(path),
                    'label': label,
                    'width': width,
                    'format': fmt,
                    'quality': q,
                })
    return jobs, MANIFEST


def resolve_figure_widths(jobs: list[dict]) -> None:
    """Figure widths depend on the source's intrinsic width, known only after
    sharp has read it; a cheap first pass fills them in."""
    needs = {job['path'] for job in jobs if job['label'] in ('half', 'full')}
    if not needs:
        return
    probe = run_probe([{'path': p, 'metaOnly': True} for p in sorted(needs)])
    intrinsic = {r['path']: r['srcWidth'] for r in probe}
    for job in jobs:
        if job['label'] == 'full':
            job['width'] = intrinsic[job['path']]
        elif job['label'] == 'half':
            job['width'] = round(intrinsic[job['path']] / 2)


def table(rows: list[list[str]], headers: list[str], align: str) -> str:
    widths = [max(len(headers[i]), *(len(r[i]) for r in rows)) for i in range(len(headers))]
    def line(cells: list[str]) -> str:
        return '| ' + ' | '.join(
            c.rjust(widths[i]) if align[i] == 'r' else c.ljust(widths[i])
            for i, c in enumerate(cells)
        ) + ' |'
    sep = '|' + '|'.join(
        ('-' * (widths[i] + 1) + ':' if align[i] == 'r' else ':' + '-' * (widths[i] + 1))
        for i in range(len(headers))
    ) + '|'
    return '\n'.join([line(headers), sep, *(line(r) for r in rows)])


def audit_dist(dist: Path) -> None:
    assets = dist / '_astro'
    print()
    print('## Built output')
    print()
    if not assets.is_dir():
        print(f'`{assets}` not found -- run `npm run build` first.')
        return
    by_ext: Counter[str] = Counter()
    bytes_by_ext: Counter[str] = Counter()
    for path in sorted(assets.iterdir()):
        if path.suffix.lower() in {'.avif', '.webp', '.jpg', '.jpeg', '.png'}:
            by_ext[path.suffix.lower()] += 1
            bytes_by_ext[path.suffix.lower()] += path.stat().st_size
    if not by_ext:
        print(f'No image variants in `{assets}` -- no page imports an optimised image yet.')
        return
    rows = [
        [ext, str(by_ext[ext]), kb(bytes_by_ext[ext])]
        for ext in sorted(by_ext)
    ]
    rows.append(['total', str(sum(by_ext.values())), kb(sum(bytes_by_ext.values()))])
    print(table(rows, ['format', 'variants', 'KB'], 'lrr'))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, help='also summarise built variants in this dist dir')
    args = parser.parse_args()

    quality = {
        'figure': {
            'avif': read_quality(FIGURE_COMPONENT, 'AVIF_QUALITY'),
            'webp': read_quality(FIGURE_COMPONENT, 'WEBP_QUALITY'),
            'raster': read_quality(FIGURE_COMPONENT, 'JPEG_QUALITY'),
        },
        'avatar': {
            'avif': read_quality(AVATAR_COMPONENT, 'AVIF_QUALITY'),
            'webp': read_quality(AVATAR_COMPONENT, 'WEBP_QUALITY'),
            'raster': read_quality(AVATAR_COMPONENT, 'RASTER_QUALITY'),
        },
    }

    jobs, manifest = build_jobs(quality)
    resolve_figure_widths(jobs)
    results = run_probe(jobs)

    # results grouped by manifest entry
    grouped: dict[int, list[dict]] = {}
    for r in results:
        grouped.setdefault(r['entry'], []).append(r)

    print('# v1 -> v2 image payload')
    print()
    print('Encoder settings read from the components: '
          f'figure AVIF q{quality["figure"]["avif"]} / WebP q{quality["figure"]["webp"]} / '
          f'JPEG q{quality["figure"]["raster"]}; '
          f'avatar AVIF q{quality["avatar"]["avif"]} / WebP q{quality["avatar"]["webp"]} / '
          f'raster q{quality["avatar"]["raster"]}.')
    print()
    print('## Per image, as a visitor downloads it')
    print()

    rows: list[list[str]] = []
    total_v1 = total_modern = total_worst = 0

    for index, entry in enumerate(manifest):
        v1_bytes = (ROOT / entry['file']).stat().st_size
        total_v1 += v1_bytes
        name = entry['file'].replace('assets/', '')
        box = '-' if entry['box'] is None else f'{entry["box"]}px'

        if entry['kind'] == 'unused':
            rows.append([name, box, kb(v1_bytes), '0.0', '0.0', kb(v1_bytes), '100.0%'])
            continue

        variants = grouped[index]
        if entry['kind'] == 'og':
            modern = worst = next(v['bytes'] for v in variants if v['format'] == 'jpeg')
        elif entry['kind'] == 'avatar':
            # A 2x screen picks the 2x descriptor; the fallback-only browser
            # gets the same descriptor in the raster format.
            modern = next(v['bytes'] for v in variants if v['format'] == 'avif' and v['label'] == '2x')
            worst = next(v['bytes'] for v in variants if v['format'] in ('jpeg', 'png') and v['label'] == '2x')
        else:
            # 664 CSS px needs the intrinsic-width variant at any density.
            modern = next(v['bytes'] for v in variants if v['format'] == 'avif' and v['label'] == 'full')
            worst = next(v['bytes'] for v in variants if v['format'] == 'jpeg' and v['label'] == 'full')

        total_modern += modern
        total_worst += worst
        rows.append([
            name, box, kb(v1_bytes), kb(modern), kb(worst),
            kb(v1_bytes - modern), pct(v1_bytes, modern),
        ])

    rows.append([
        'TOTAL', '', kb(total_v1), kb(total_modern), kb(total_worst),
        kb(total_v1 - total_modern), pct(total_v1, total_modern),
    ])

    print(table(
        rows,
        ['image', 'shown at', 'v1 KB', 'v2 AVIF KB', 'v2 fallback KB', 'saved KB', 'saved %'],
        'llrrrrr',
    ))
    print()
    print(f'v1 total {kb(total_v1)} KB -> {kb(total_modern)} KB on a modern 2x browser '
          f'({pct(total_v1, total_modern)} smaller); '
          f'{kb(total_worst)} KB in the no-AVIF/no-WebP worst case '
          f'({pct(total_v1, total_worst)} smaller).')
    print()
    print('Notes:')
    print('  * `portrait-anime.jpg` appears twice because v1 serves the same file at two')
    print('    sizes; both rows are real downloads, on different pages.')
    print('  * `portrait.jpg` is the og:image only. Social scrapers are not reliably')
    print('    AVIF-capable, so its row is a plain JPEG re-encode and is a recommendation')
    print('    for whoever wires up the <head>, not something Figure/Avatar do.')
    print('  * `roboflow.png` at 32px is the one case where AVIF loses: 1.6 KB against')
    print('    1.2 KB for the resized PNG, because AVIF has a fixed container overhead a')
    print('    flat two-colour logo cannot amortise. The saving against v1 is still real')
    print('    (v1 ships a 120px PNG for a 32px box); the format choice is just noise at')
    print('    this size.')

    print()
    print('## Every variant the build emits')
    print()
    vrows: list[list[str]] = []
    for index, entry in enumerate(manifest):
        if entry['kind'] == 'unused':
            continue
        for v in sorted(grouped[index], key=lambda v: (v['format'], v['outWidth'])):
            vrows.append([
                entry['file'].replace('assets/', ''),
                v['format'],
                f'{v["outWidth"]}x{v["outHeight"]}',
                f'q{v["quality"]}',
                kb(v['bytes']),
            ])
    print(table(vrows, ['source', 'format', 'variant', 'quality', 'KB'], 'lllrr'))

    print()
    print('## Where the saving comes from')
    print()
    dead = (ROOT / 'assets' / 'portrait-color.jpg').stat().st_size
    print(table([
        ['portrait-color.jpg', 'dropped - nothing in v1 references it', kb(dead)],
        ['portrait-anime.jpg', '1024px source resized to the 128px / 36px box it occupies', ''],
        ['portrait.jpg', 'og:image re-encoded at q82; v1 ships it at ~q95 and has no ICC/EXIF/XMP, so this is quantisation, not metadata', ''],
        ['blog figures', 'already sized correctly; the win is AVIF over JPEG', ''],
    ], ['source', 'reason', 'KB'], 'llr'))

    if args.dist:
        audit_dist(args.dist)

    return 0


if __name__ == '__main__':
    raise SystemExit(main())
