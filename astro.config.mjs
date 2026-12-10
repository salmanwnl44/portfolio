// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';

/**
 * The live site is served from the `www` host; `salmanwnl.in` 308s to it.
 * `site` must match the canonical host exactly or every generated canonical
 * URL, sitemap entry and absolute og:image will point at a redirect.
 */
export const SITE_URL = 'https://www.salmanwnl.in';

export default defineConfig({
  site: SITE_URL,
  output: 'static',
  trailingSlash: 'never',

  // Vercel's `cleanUrls` serves /about from about.html, so emit flat files
  // rather than directory-index files. This keeps the v1 URL shape byte-identical.
  build: {
    format: 'file',
    inlineStylesheets: 'auto',
  },

  // Astro's HTML compressor trims whitespace at text-node boundaries, which
  // silently changes rendered text: v1's `always <span>shipping</span>` became
  // `always<span>shipping</span>` ("alwaysshipping"), and `</svg> India </li>`
  // lost the space after the icon. Fidelity beats the few hundred bytes, which
  // gzip recovers anyway.
  compressHTML: false,

  // Replaces the view-transitions router. `hover` fetches the document a
  // moment before the click lands, which is enough to make an ordinary
  // navigation feel instant, for ~1 KB instead of the router's 16.7 KB.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },

  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/404'),
    }),
  ],

  image: {
    // AVIF/WebP generation happens at build time via sharp.
    responsiveStyles: true,
  },

  vite: {
    build: {
      cssMinify: 'lightningcss',
    },
  },
});
