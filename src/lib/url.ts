/**
 * The one definition of "the URL this page is actually served at".
 *
 * `astro.config.mjs` sets `build.format: 'file'`, so a route is emitted as
 * `projects.html` and `Astro.url.pathname` is `/projects.html` at build time.
 * The URL the site is *served* at is `/projects` -- Vercel's `cleanUrls` and
 * `trailingSlash: false` -- and that is what the sitemap, the feed and every
 * internal link use.
 *
 * Anything deriving a public URL from `Astro.url` therefore has to normalise
 * first. Two places do: `Seo.astro`, for the canonical and `og:url`, and
 * `Nav.astro`, to decide the active link. They had their own copies of the
 * rule and drifted: Nav normalised, Seo did not, so every page shipped a
 * canonical pointing at its own `.html` duplicate while the sitemap listed the
 * clean URL -- the two contradicting each other, which is worse for a crawler
 * than either alone.
 */

/**
 * `/projects.html` -> `/projects`, `/index.html` -> `/`, `/` -> `/`.
 * Idempotent, so it is safe to apply to a path that is already clean.
 */
export function servedPath(pathname: string): string {
  const stripped = pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  return stripped === '' ? '/' : stripped;
}

/**
 * The same path reduced to a comparison key: no trailing slash, except for the
 * root itself. `/projects/` and `/projects` compare equal.
 */
export function routeKey(pathname: string): string {
  const path = servedPath(pathname);
  return path.length > 1 ? path.replace(/\/$/, '') : '/';
}
