# Images: the v2 optimisation pipeline

v1 ships **2.1 MB of raster images** across the site and serves every one of
them at full resolution regardless of the box it is displayed in. The worst
offender is `portrait-anime.jpg`: a 1024x1024, 308 KB JPEG rendered at
**128x128** on the homepage and **36x36** in eleven blog bylines.

PR 5 builds the pipeline and two components. It deliberately does **not** wire
them into any page — `src/pages/**`, `src/layouts/**` and `src/content/**` are
owned by the pages and blog PRs. Nothing in `assets/` or any root `*.html` was
touched; the v1 site is byte-for-byte intact until the cutover PR.

---

## 1. How it works

```
assets/<img>            v1 original, still shipped by the v1 site. Never deleted.
  └─ copied to
src/assets/<img>        the build input. astro:assets can only process images
                        that live outside public/, so they are copied, not moved.
                        portrait-color.jpg is the exception: unused, not copied.
  └─ imported by a page, passed to
src/components/Figure.astro   blog hero figures (width-based srcset)
src/components/Avatar.astro   fixed-size square portraits (density-based srcset)
  └─ at build time, via getImage() + sharp
dist/_astro/<name>.<hash>.{avif,webp,jpeg,png}
```

Both components call `getImage()` from `astro:assets` **three times** — once
per output format — and assemble the `<picture>` by hand, rather than using
Astro's `<Picture>`. The reason is quality: `<Picture>` applies a single
`quality` number to every format, and one number cannot be right for three
codecs whose quality scales mean different things. Section 3 shows the
measurements that make that concrete.

No new dependency was added. `sharp` was already a dependency and
`astro.config.mjs` already sets `image.responsiveStyles: true`.

### Markup contract

The components emit the structure v1's CSS already styles, so
`src/styles/global.css` needs no changes:

```html
<!-- Figure -->
<figure class="figure">
  <picture style="display: contents">
    <source type="image/avif" srcset="… 400w, … 800w" sizes="…">
    <source type="image/webp" srcset="… 400w, … 800w" sizes="…">
    <img src="…800w.jpeg" srcset="… 400w, … 800w" sizes="…"
         alt="…" width="800" height="412" loading="lazy" decoding="async">
  </picture>
  <figcaption>…</figcaption>
</figure>

<!-- Avatar -->
<picture style="display: contents">
  <source type="image/avif" srcset="… 1x, … 2x, … 3x">
  <source type="image/webp" srcset="… 1x, … 2x, … 3x">
  <img src="…1x.jpeg" srcset="… 1x, … 2x, … 3x" alt="…" class="avatar"
       width="128" height="128" loading="eager" decoding="async" fetchpriority="high">
</picture>
```

`style="display: contents"` on the `<picture>` is load-bearing. It makes the
`<img>` the direct layout child of whatever contains it, which is what v1's CSS
assumes in three places:

* `.figure img { width: 100% }` — a block `<img>` inside an inline `<picture>`
  would split the inline box.
* `.author { display: flex; gap: 10px }` — the `<img>`, not a wrapper, must be
  the flex item.
* `.avatar-face { position: absolute; inset: 0 }` — the 3D-flip hero card.

It is an inline style rather than a scoped `<style>` block deliberately: an
Astro scoped block would stamp `data-astro-cid-*` onto `<figure>`, `<img>` and
`<figcaption>` too, which `scripts/compare_fidelity.py` would then have to
whitelist.

`srcset`/`sizes` are set on the `<img>` as well as on the `<source>`s, so a
browser with no AVIF and no WebP still gets a correctly-sized fallback rather
than the largest variant.

---

## 2. Format and quality decisions

All quality constants live at the top of the two components and are read out of
those files by `scripts/image_report.py` with a regex, so the script and the
pipeline cannot drift.

| | AVIF | WebP | fallback |
|:--|--:|--:|--:|
| `Figure.astro` (blog screenshots) | q50 | q74 | JPEG **q76** |
| `Avatar.astro` (portraits, logos) | q50 | q74 | JPEG/PNG **q82** |

PSNR figures below are each candidate measured against **the v1 file**, both
resampled to the box the image actually occupies. That is the right reference
here because the constraint on this rebuild is fidelity *to what v1 renders*,
not to some pristine original — and v1's JPEGs are themselves already lossy.

### AVIF q50 — the format's own scale, not JPEG's

`assets/blog/yavin-agent-steps.jpg` (800x507 screenshot, v1 = 71.1 KB), at the
664 px box it renders in:

| setting | bytes | vs v1 | PSNR |
|:--|--:|--:|--:|
| avif q40 | 24.2 KB | −66% | 33.5 dB |
| avif q45 | 29.4 KB | −59% | 35.7 dB |
| **avif q50** | **34.2 KB** | **−52%** | **37.1 dB** |
| avif q55 | 38.7 KB | −46% | 38.4 dB |
| avif q60 | 45.2 KB | −36% | 40.3 dB |

q50 is AVIF's reference quality and lands above the v1 JPEG's own fidelity
ceiling at half the bytes. q45 is where the 1 px text in these editor
screenshots starts to smear, so 50 is a floor chosen from the curve, not a
default accepted.

### JPEG fallback q76 for figures — below 80 on purpose

This is the only setting under 80, and the justification is the opposite of the
usual one: **q80 would make the fallback path a regression.**

| setting | bytes | vs v1 | PSNR |
|:--|--:|--:|--:|
| jpeg q70 | 66.2 KB | −6.9% | 38.4 dB |
| jpeg q74 | 70.3 KB | −1.1% | 40.3 dB |
| **jpeg q76** | **71.1 KB** | **0.0%** | **42.1 dB** |
| jpeg q78 | 73.4 KB | +3.1% | 45.2 dB |
| jpeg q80 | 74.4 KB | +4.6% | 52.1 dB |

v1's own JPEGs were encoded at roughly q76. Re-encoding an already-lossy JPEG
at q80 spends 4–6% *more* bytes than v1 ships today reproducing v1's existing
compression artefacts — no visible gain, a real cost. q76 is byte-neutral with
v1 (0.0% / +0.7% / −2.6% across the three figures measured) at 39.6–52.4 dB,
which is comfortably past the point of visible difference at 664 px. So the
no-AVIF/no-WebP path is never worse than today, which is the bar that matters.

### WebP q74 — shipped, but it is the weak link

Honest result: **WebP is the worst of the three formats on this content.** Its
fidelity plateaus and no quality setting fixes it.

| setting | bytes | RGB PSNR | luma PSNR |
|:--|--:|--:|--:|
| webp q74 | 47.6 KB | 33.5 dB | 33.9 dB |
| webp q82 | 58.5 KB | 34.0 dB | 34.3 dB |
| webp q90 | 76.6 KB | 34.9 dB | 35.2 dB |
| webp q95 | 97.0 KB | 35.2 dB | 35.4 dB |
| *avif q50* | *34.2 KB* | *37.1 dB* | *37.7 dB* |
| *jpeg q76* | *71.1 KB* | *42.1 dB* | *43.2 dB* |

q95 costs 37% **more** than v1 and is still 7 dB behind the q76 JPEG. The
plateau is present in luma as well as RGB, so it is libwebp's transform on
sharp text, not chroma subsampling. q74 is therefore the knee of the curve:
everything above it is bytes spent for nothing.

WebP is kept because it is the only modern format for Safari 14–16.3, and at
q74 it is still 33% smaller than the fallback. But if the fidelity of that
cohort ever matters more than its bandwidth, **deleting the WebP `<source>`
from `Figure.astro` is the better move** — those browsers would fall through to
the q76 JPEG at 42 dB. On the portraits WebP is competitive (36.3 dB against
AVIF's 36.6 dB at the 128 px box), so this caveat is figure-specific.

### Avatar raster fallback q82

| variant (256 px, the 2x descriptor) | bytes | PSNR |
|:--|--:|--:|
| avif q50 | 4.29 KB | 36.6 dB |
| webp q74 | 4.81 KB | 36.3 dB |
| jpeg q78 | 8.89 KB | 36.7 dB |
| **jpeg q82** | **9.97 KB** | **37.3 dB** |

q78 saves 1 KB for 0.6 dB. On the one path that has no better option, and
against a v1 baseline of 308 KB, that is not a trade worth making.

### Why no cropping

`Avatar` resizes **by width only** and never passes a height to sharp, even
when asked for a square box. v1 relies on CSS `object-fit: cover` on `.avatar`
and `.author img`, so the browser does the centre-crop. Cropping in sharp would
look the same today but would bake the crop in — and all three avatar sources
are square or near-square anyway, so there is nothing to gain.

Grayscale is likewise left to CSS: `.avatar` applies `filter: grayscale(1)` and
`.avatar-wrap:hover .avatar` removes it, so the colour data has to survive into
the shipped file. The components must not pre-desaturate.

---

## 3. Measured results

Reproduce with:

```
python -X utf8 scripts/image_report.py
python -X utf8 scripts/image_report.py --dist dist    # also audits built output
```

The script shells out to the project's own `sharp` with the same settings
Astro's image service uses, so its numbers match the build exactly — verified
variant by variant against a real `dist/_astro` (e.g. `yavin-agent-steps` AVIF
800w: predicted 34.2 KB, built 34,990 bytes; JPEG 800w: predicted 71.1 KB,
built 72,838 bytes).

**Per image, as a visitor actually downloads it:**

| image | shown at | v1 KB | v2 AVIF KB | v2 fallback KB | saved KB | saved % |
|:--|:--|--:|--:|--:|--:|--:|
| portrait.jpg | – | 607.5 | 97.2 | 97.2 | 510.2 | 84.0% |
| portrait-color.jpg | – | 548.0 | 0.0 | 0.0 | 548.0 | 100.0% |
| portrait-anime.jpg | 128px | 308.3 | 4.3 | 10.0 | 304.1 | 98.6% |
| portrait-anime.jpg | 36px | 308.3 | 0.8 | 1.5 | 307.5 | 99.7% |
| portrait-real.jpg | 128px | 39.6 | 2.8 | 7.3 | 36.8 | 93.0% |
| openclaw.png | 32px | 4.2 | 1.0 | 3.7 | 3.2 | 76.5% |
| roboflow.png | 32px | 6.2 | 1.6 | 1.2 | 4.6 | 74.4% |
| blog/yavin-welcome.jpg | 664px | 9.9 | 4.2 | 9.6 | 5.7 | 57.5% |
| blog/yavin-launch.jpg | 664px | 48.9 | 24.2 | 49.2 | 24.7 | 50.5% |
| blog/yavin-agent-steps.jpg | 664px | 71.1 | 34.2 | 71.1 | 36.9 | 52.0% |
| blog/yavin-pending-approval.jpg | 664px | 45.3 | 22.5 | 45.2 | 22.7 | 50.2% |
| blog/yavin-stack-2.jpg | 664px | 49.6 | 24.0 | 49.4 | 25.6 | 51.5% |
| blog/yavin-stack-1.jpg | 664px | 102.5 | 45.2 | 103.2 | 57.3 | 55.9% |
| **TOTAL** | | **2,149.4** | **261.9** | **448.6** | **1,887.5** | **87.8%** |

**2,149.4 KB → 261.9 KB** on a current browser at 2x (**87.8% smaller**), and
**448.6 KB** in the no-AVIF/no-WebP worst case (**79.1% smaller**).

Caveats on that table, because an inflated number is worse than a small one:

* `portrait-anime.jpg` appears twice. v1 serves the same file at two sizes on
  different pages, so both rows are real downloads — but the 308 KB is counted
  twice in the total. Counting it once gives **1,841 KB → 262 KB (85.8%)**.
* **Two thirds of the headline saving is not the pipeline at all.** 1,058 KB of
  the 1,888 KB comes from `portrait.jpg` and `portrait-color.jpg`, which are
  simply not needed (section 4). The pipeline's own contribution is the other
  ~830 KB.
* `portrait.jpg`'s row is a **recommendation**, not something the components
  do. It is the og:image only, and social scrapers are not reliably
  AVIF-capable, so it wants a plain JPEG re-encode from whoever owns `<head>`.
* `roboflow.png` is the one case where AVIF loses: 1.6 KB against 1.2 KB for
  the resized PNG, because AVIF's fixed container overhead cannot be amortised
  over a flat two-colour logo at 32 px. The saving against v1 is still real
  (v1 ships a 120 px PNG for a 32 px box) and the difference is 0.4 KB, so this
  is noise, not a reason to special-case the logos.
* The blog figures are **already correctly sized in v1** at 800 px. Their win
  is purely codec — roughly 50–56%, not the 90%+ the portraits give. That is
  the realistic number for the blog.

**Built output**, from the verification build (81 variants):

| format | variants | KB |
|:--|--:|--:|
| avif | 27 | 234.0 |
| webp | 27 | 306.6 |
| jpeg | 24 | 487.4 |
| png | 3 | 3.7 |
| **total** | **81** | **1,031.6** |

Note this is *disk* weight, not transfer weight: a visitor downloads one
variant per image, not all 81.

---

## 4. Findings on the two large portraits

Searched every root `*.html`, `assets/styles.css` and `assets/main.js`:

* **`assets/portrait.jpg` (607 KB) is referenced exactly once**, as
  `<meta property="og:image" content="./assets/portrait.jpg">` in
  `index.html:16`. It is never rendered on any page. It also has **no ICC, EXIF
  or XMP** at all — the 607 KB is pure quantisation, so re-encoding at q82
  takes it to 97.2 KB (39.9 dB) at identical dimensions. It is still needed,
  but as a card image, not a payload.
* **`assets/portrait-color.jpg` (548 KB) is referenced nowhere.** No HTML, no
  CSS, no JS. The only mentions anywhere in the repo are prose in `README.md`
  and `docs/V2_MIGRATION_PLAN.md`. It is a 896x1200 colour variant of
  `portrait.jpg` and it is **dead weight**, so it is the one image *not* copied
  into `src/assets/` — shipping 548 KB of documented-unused JPEG into the new
  source tree in a performance PR would be absurd. The v1 copy in `assets/` is
  untouched and still served by the v1 site until the cutover PR; if a page
  turns out to want a colour portrait after all, copy it in then.

That is **1,155 KB of the 2,149 KB total sitting behind one meta tag and one
unused file**, which is the single largest and cheapest win available.

---

## 5. How to use the components (for the pages and blog PRs)

Import the image from `src/assets/` — not a string path, not `public/`. Astro
needs the `ImageMetadata` object so it can resize at build time. The `@/*`
alias maps to `src/*`.

### `Figure` — blog hero figures

```ts
interface Props {
  src: ImageMetadata;      // required. import from src/assets/blog/
  alt: string;             // required. copy v1's alt text verbatim
  caption?: string;        // plain-text caption; omit for no <figcaption>
  width?: number;          // default: src.width
  height?: number;         // default: src.height
  loading?: 'lazy' | 'eager';  // default 'lazy'; 'eager' also sets fetchpriority="high"
  sizes?: string;          // default '(max-width: 760px) calc(100vw - 50px), 664px'
  class?: string;          // appended to class="figure"
}
```

```astro
---
import Figure from '@components/Figure.astro';
import heroImage from '@/assets/blog/yavin-stack-2.jpg';
---
<Figure
  src={heroImage}
  alt="Yavin with an Agent Session panel open on the right: the agent is fixing a ChatPanel syntax error, listing files edited and step-by-step progress updates, with a diff to review and a model selector at the bottom."
  caption="An agent session in Yavin — investigating a syntax error, reading the terminal, editing the file, and handing back a diff to review."
  width={800}
  height={412}
/>
```

For a caption containing markup, use the `caption` slot instead of the prop:

```astro
<Figure src={heroImage} alt="…" width={800} height={412}>
  <span slot="caption">The <code>v1.2.0</code> scaffold.</span>
</Figure>
```

**Pass `width`/`height` exactly as v1's `<img>` had them.** They are emitted
verbatim as the `width`/`height` attributes and are what prevents layout shift.
Two of the v1 figures do *not* use 800x411 — `yavin-launch` is 800x520,
`yavin-agent-steps` is 800x507, `yavin-pending-approval` is 800x424,
`yavin-stack-2` is 800x412, `yavin-stack-1` is 1154x834. Defaulting to the
source's intrinsic size gets this right automatically, so the safe move is to
omit both unless v1 declared something different.

`loading="eager"` only for a figure genuinely above the fold. Every v1 figure
except `blog-introducing-yavin.html`'s hero carries `loading="lazy"`, so lazy
is almost always the faithful choice.

Override `sizes` only if the figure is not inside `.wrap` — the default is
derived from `--container-max: 700px` and `--container-padding: 18px/25px`.

### `Avatar` — fixed-size square portraits

```ts
interface Props {
  src: ImageMetadata;      // required. import from src/assets/
  alt: string;             // required. copy v1's alt text verbatim
  size?: number;           // square box in CSS px, default 128
  width?: number;          // overrides size
  height?: number;         // overrides size
  priority?: boolean;      // default false. true => loading="eager" + fetchpriority="high"
  class?: string;          // goes on the <img>, e.g. "avatar"
  fallbackFormat?: 'jpeg' | 'png' | 'webp';  // default: derived from src.format
}
```

Hero avatar (`index.html` lines 70–78). The front face is the LCP candidate, so
it is the one place `priority` belongs:

```astro
---
import Avatar from '@components/Avatar.astro';
import anime from '@/assets/portrait-anime.jpg';
import real from '@/assets/portrait-real.jpg';
---
<div class="avatar-wrap" data-avatar role="button" tabindex="0" aria-label="Click photo to flip">
  <div class="avatar-card">
    <div class="avatar-face avatar-front">
      <Avatar src={anime} alt="Anime portrait of Salman Ansari" size={128} class="avatar" priority />
    </div>
    <div class="avatar-face avatar-back">
      <Avatar src={real} alt="Real portrait of Salman Ansari" size={128} class="avatar" />
    </div>
  </div>
</div>
```

The back face must **not** be `priority`: it is behind a `rotateY(180deg)` and
`backface-visibility: hidden`, so eager-loading it would compete with the LCP
image for bandwidth.

Blog byline (36x36, no class in v1 — `.author img` styles it positionally):

```astro
<div class="author">
  <Avatar src={anime} alt="Salman Ansari" size={36} />
  <div>
    <div class="author-name">Salman Ansari</div>
    <div class="author-meta">…</div>
  </div>
</div>
```

Project logos, if you want them optimised (`index.html:363`, `:395`). Worth
3.2 KB and 4.6 KB against v1 respectively — real, but small enough that it is
not worth arguing about. `fallbackFormat` is derived correctly for both without
being passed (see gotcha 1):

```astro
<span class="exp-logo"><Avatar src={openclaw} alt="OpenClaw logo" size={32} /></span>
```

---

## 6. Gotchas for whoever integrates this

1. **`assets/openclaw.png` is not a PNG.** Its magic bytes are `ff d8 ff db` —
   it is JPEG data with a `.png` extension. `Avatar` derives
   `fallbackFormat` from `src.format` (what sharp reports, not the filename),
   so it does the right thing automatically. Do not "fix" it by hard-coding
   `fallbackFormat="png"`.
2. **`image.responsiveStyles: true`** in `astro.config.mjs` injects ~1.3 KB of
   `@layer astro.images` CSS into every page that uses `astro:assets`. It is
   **inert for this markup** — those rules are all `:where([data-astro-image])`
   and nothing here sets that attribute, because no `layout` prop is passed.
   Passing `layout` would add `height: auto`, which would change how v1's
   figures render on narrow viewports (see point 3). Don't.
3. **v1 stretches figures on narrow viewports, and v2 reproduces it.**
   `.figure img { width: 100% }` sets no `height`, so the `height` attribute's
   presentational hint applies and the image is vertically stretched below
   ~700 px viewport width. That is a v1 bug. It is **deliberately not fixed
   here** — PR 5 may not change how the site looks. Fix it in a later PR by
   adding `height: auto` to `.figure img` in `global.css`, which is a one-line
   change in a file PR 5 does not own.
4. **The og:image must be absolute and should not be AVIF.** v1's
   `./assets/portrait.jpg` is relative, which breaks every social card. The
   `<head>` owner should emit an absolute URL built from `SITE_URL`, pointing
   at a JPEG — not at an AVIF variant, which many scrapers cannot decode.
5. **Don't put these images in `public/`.** `astro:assets` cannot process
   anything under `public/`; it would be copied through unoptimised.

---

## 7. Verification performed in PR 5

* `npm run check` → 0 errors, 0 warnings, 0 hints (8 files).
* `npm run build` → succeeds.
* 81 variants (27 AVIF, 27 WebP, 24 JPEG, 3 PNG) confirmed in `dist/_astro`,
  with the generated markup inspected end to end. Because PR 5 ships no page
  that imports an image, this was done in a throwaway copy of the project
  outside the repo rather than by adding a demo page — so **the repo's own
  `dist/` legitimately contains no variants yet.** The first page or post to
  import one will produce them.
* `git diff --diff-filter=D` empty: no v1 file deleted or moved.
