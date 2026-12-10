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
