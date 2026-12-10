import { test, expect, waitForBehaviour } from '../fixtures';
import { ALL_ROUTES, TOP_LEVEL_ROUTES, POST_SLUGS } from '../routes';

/**
 * The URL surface.
 *
 * v1's 17 routes are live, indexed and linked from LinkedIn, so the port is
 * only correct if every one of them still answers 200 at the same path with
 * the same title. These tests exist to make a renamed file or a "tidied"
 * /blog/ prefix impossible to land quietly.
 *
 * Almost no SEO metadata is asserted here (Open Graph beyond `og:url`,
 * Twitter, JSON-LD, robots) -- that is the SEO component's business and is
 * covered by its own change. `<title>` is asserted, because it is page content
 * and because v1's router losing track of it is the specific regression this
 * port had to avoid, and `noindex` on `/404` is asserted in not-found.spec.ts
 * because that page is new here.
 *
 * **The canonical, `og:url` and the sitemap are the exception, and they are
 * asserted here deliberately.** They are not metadata in the decorative sense:
 * they are a statement about *which URL this page is*, which makes them part
 * of the URL contract this file owns rather than part of `<Seo>`'s styling of
 * it. Leaving them out cost a live defect. `build.format: 'file'` makes
 * `Astro.url.pathname` `/projects.html` at build time, `<Seo>` built the
 * canonical straight off it, and every page shipped
 * `<link rel="canonical" href=".../projects.html">` while the sitemap listed
 * `.../projects` -- the two contradicting each other, pointing crawlers at the
 * `.html` duplicate of all 18 routes. Nothing caught it, because each piece
 * was somebody else's business. See src/lib/url.ts.
 */

test.describe('routes', () => {
  for (const route of ALL_ROUTES) {
    test(`${route.path} serves 200 with the right title and one h1`, async ({ page }) => {
      const response = await page.goto(route.path);
      expect(response?.status(), `HTTP status for ${route.path}`).toBe(200);

      await expect(page).toHaveTitle(route.title);

      // Exactly one h1. More than one is the usual way a ported page's heading
      // structure breaks; zero means the page head was dropped.
      const h1 = page.locator('h1');
      await expect(h1).toHaveCount(1);
      if (route.h1) {
        await expect(h1).toHaveText(route.h1);
      }

      // Shared chrome: the nav, the footer and the main landmark the skip link
      // targets.
      await expect(page.locator('nav.navbar')).toBeVisible();
      await expect(page.locator('footer.footer')).toBeVisible();
      await expect(page.locator('main#main')).toHaveCount(1);

      await waitForBehaviour(page);
    });
  }

  test('all 17 v1 routes are covered by this file', () => {
    // A guard on the inventory itself: if someone deletes a route from
    // routes.ts the sweep above would silently shrink.
    expect(ALL_ROUTES).toHaveLength(17);
    expect(TOP_LEVEL_ROUTES).toHaveLength(6);
    expect(POST_SLUGS).toHaveLength(11);
  });

  test('the nav marks the current page and links resolve to the v1 URLs', async ({ page }) => {
    const expected: Array<[string, string]> = [
      ['/', 'Home'],
      ['/projects', 'Projects'],
      ['/blog', 'Blog'],
      ['/resume', 'Resume'],
      ['/analytics', 'Analytics'],
      ['/support', 'Support'],
    ];

    for (const [path, label] of expected) {
      await page.goto(path);
      const active = page.locator('.nav-link.is-active');
      await expect(active).toHaveCount(1);
      await expect(active).toHaveText(label);
      await expect(active).toHaveAttribute('aria-current', 'page');
    }

    // All 11 posts light up the Blog tab, as in v1.
    await page.goto('/blog-yavin-stack');
    await expect(page.locator('.nav-link.is-active')).toHaveText('Blog');

    // The nav uses document-relative hrefs (`./projects`); from a flat
    // `/blog-*` route they must still resolve to the top-level URL rather than
    // to a nested one.
    const resolved = await page.locator('.nav-link').evaluateAll((nodes) =>
      nodes.map((n) => new URL((n as HTMLAnchorElement).href).pathname),
    );
    expect(resolved).toEqual(['/', '/projects', '/blog', '/resume', '/analytics', '/support']);
  });

  test('the skip link is reachable by keyboard and jumps to <main>', async ({ page }) => {
    await page.goto('/');

    const skip = page.locator('a.skip-link');
    // Off-screen until focused, so `toBeVisible` is not the right assertion;
    // what matters is that it is the first thing Tab reaches.
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect(skip).toHaveAttribute('href', '#main');

    // Focused, it must actually be on screen -- an off-screen "visible" skip
    // link is the classic broken implementation.
    const box = await skip.boundingBox();
    expect(box, 'focused skip link has a box').not.toBeNull();
    expect(box!.x, 'focused skip link is inside the viewport').toBeGreaterThanOrEqual(0);

    await skip.press('Enter');
    expect(new URL(page.url()).hash).toBe('#main');
    await expect(page.locator('main#main')).toHaveCount(1);
  });

  /**
   * One origin, hard-coded, matching `SITE_URL` in src/lib/schema.ts and
   * `site` in astro.config.mjs. Deriving it from the page under test would
   * make the assertion circular -- the whole point is that the *production*
   * URL is correct while the suite runs against 127.0.0.1.
   */
  const SITE = 'https://www.salmanwnl.in';

  for (const route of ALL_ROUTES) {
    test(`${route.path} canonicalises to itself, without .html`, async ({ page }) => {
      await page.goto(route.path);

      const expected = new URL(route.path, SITE).href;
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', expected);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', expected);
    });
  }

  test('the sitemap lists exactly the canonical URLs, and no .html anywhere', async ({ page }) => {
    // The defect was not that either side was malformed -- it was that the two
    // disagreed. So this compares them as sets rather than checking a shape.
    const xml = await (await page.request.get('/sitemap-0.xml')).text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();

    const expected = ALL_ROUTES.map((r) => new URL(r.path, SITE).href).sort();
    expect(locs).toEqual(expected);
    expect(locs.filter((u) => u.endsWith('.html')), 'no .html in the sitemap').toEqual([]);
  });

  test('every page carries the footer, and only the home page has the 12-hour clock', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-clock-12]')).toHaveCount(1);

    for (const path of ['/projects', '/blog', '/resume', '/analytics', '/support']) {
      await page.goto(path);
      await expect(page.locator('[data-clock-24]')).toHaveCount(1);
      await expect(page.locator('[data-clock-12]')).toHaveCount(0);
    }
  });
});
