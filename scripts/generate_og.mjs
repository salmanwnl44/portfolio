/**
 * Generate the default Open Graph card.
 *
 * Run locally and commit the PNG; it is not generated during `astro build`.
 * Rendering SVG text depends on the fonts the build machine happens to have,
 * and Vercel's build image is not this machine -- committing the output keeps
 * the card identical everywhere and keeps the build free of a font dependency.
 *
 *   node scripts/generate_og.mjs
 *
 * Only pages without their own imagery use this card. The 7 blog posts that
 * have a hero figure point og:image straight at it: those are 800x411, which
 * already clears the 600x315 floor for `summary_large_image`, so resizing
 * them would only cost sharpness.
 *
 * The font stack is the site's own `--font-ui` fallback chain minus Figtree
 * (a woff2 the SVG renderer cannot load), so the card matches what a visitor
 * without Figtree already sees.
 */
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const W = 1200;
const H = 630;

const BG = '#0b0d0e';
const SURFACE = '#1a1b1c';
const TEXT = '#ffffff';
const MUTED = '#b3b3b3';
const FAINT = '#71767b';
const ACCENT = '#dc2626';

const UI = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'Cascadia Mono', 'Consolas', 'DejaVu Sans Mono', monospace";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="glow" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="${ACCENT}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${ACCENT}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="rule" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${ACCENT}"/>
      <stop offset="100%" stop-color="${ACCENT}" stop-opacity="0"/>
    </linearGradient>
  </defs>

  <rect width="${W}" height="${H}" fill="${BG}"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>

  <!-- the site's rounded-square mark -->
  <rect x="88" y="104" width="104" height="104" rx="24" fill="${SURFACE}" stroke="#ffffff14"/>
  <text x="140" y="178" font-family="${MONO}" font-size="62" font-weight="700"
        fill="${TEXT}" text-anchor="middle">S</text>

  <text x="88" y="300" font-family="${UI}" font-size="76" font-weight="700" fill="${TEXT}">Salman Ansari</text>
  <text x="88" y="356" font-family="${MONO}" font-size="30" fill="${ACCENT}">@salmanwnl44</text>

  <rect x="88" y="396" width="420" height="3" fill="url(#rule)"/>

  <text x="88" y="462" font-family="${UI}" font-size="34" fill="${MUTED}">Building AI and computer-vision software.</text>
  <text x="88" y="508" font-family="${UI}" font-size="34" fill="${MUTED}">Creator of Yavin, Connduit and Scarif.</text>

  <text x="88" y="576" font-family="${MONO}" font-size="26" fill="${FAINT}">salmanwnl.in</text>
</svg>`;

await mkdir('public/og', { recursive: true });
const out = 'public/og/default.png';

const buf = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer();
await sharp(buf).toFile(out);

// Fail loudly rather than shipping a card whose text silently did not render.
const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
let light = 0;
for (let i = 0; i < data.length; i += info.channels) if (data[i] > 150) light++;
if (light < 2000) {
  throw new Error(`og card looks empty (${light} light pixels) - the SVG text probably did not render`);
}

console.log(`${out}  ${info.width}x${info.height}  ${buf.length.toLocaleString()} bytes  (${light.toLocaleString()} light px)`);
