import { test, expect, waitForBehaviour } from '../fixtures';
import { TOP_LEVEL_ROUTES } from '../routes';

/**
 * The 404 page, new in v2.
 *
 * v1 had none, so Vercel served its own unstyled "404: NOT_FOUND" shell with
 * no nav, no footer and no way back into the site. The page is deliberately
 * built from classes that already exist in global.css -- `.page-head`,
 * `.section-title.slug`, `.page-sub`, `.section`, `.social-row`, `.btn` -- so
 * it needs no new CSS and cannot drift from the rest of the site.
 */

test.describe('404', () => {
  test('an unknown path serves the site 404, not a server default', async ({ page }) => {
    const response = await page.goto('/this-route-does-not-exist');
    expect(response?.status()).toBe(404);

    await expect(page).toHaveTitle('404 — Salman Ansari');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('/404');

    // The point of having one at all: site chrome and a way out.
    await expect(page.locator('nav.navbar')).toBeVisible();
    await expect(page.locator('footer.footer')).toBeVisible();
    await expect(page.locator('a.skip-link')).toHaveCount(1);
  });

  test('a nested unknown path also gets the 404, with working recovery links', async ({ page }) => {
    // `/a/b/c` matters because of relative hrefs. The page's own recovery
    // links are written root-absolute (`/projects`) precisely so they resolve
    // the same from any depth; a document-relative `./projects` would resolve
    // to `/a/b/projects` here and the 404 page would be a dead end exactly
    // where it is most needed.
    const response = await page.goto('/a/b/c');
    expect(response?.status()).toBe(404);
    await expect(page).toHaveTitle('404 — Salman Ansari');

    const hrefs = await page
      .locator('.section .btn')
      .evaluateAll((nodes) => nodes.map((n) => new URL((n as HTMLAnchorElement).href).pathname));
    expect(hrefs).toEqual(TOP_LEVEL_ROUTES.map((r) => r.path));
    await expect(page.locator('a.back-link')).toHaveAttribute('href', '/');
  });

  test('the shared nav links still point at the root from a nested unknown path', async ({
    page,
  }) => {
    /**
     * Regression guard. v1's `Nav.astro` wrote document-relative hrefs
     * (`./projects`, `./`). On every real route those resolve correctly,
     * because every route is a flat file at the site root -- which is why the
     * route sweep in routes.spec.ts passed and why this never showed up. But
     * the 404 page is served for *any* unmatched path, nested ones included,
     * and there `./projects` resolves against the directory. Measured on
     * `/a/b/c`, the six links pointed at `/a/b/`, `/a/b/projects`,
     * `/a/b/blog`, `/a/b/resume`, `/a/b/analytics` and `/a/b/support` -- every
     * one of which 404s again, so the nav was a dead end on the single page
     * whose job is to be a way out.
     *
     * The hrefs are root-absolute now. Reverting one to `./` turns this red.
     */
    await page.goto('/a/b/c');

    const navHrefs = await page
      .locator('.nav-link')
      .evaluateAll((nodes) => nodes.map((n) => new URL((n as HTMLAnchorElement).href).pathname));

    expect(navHrefs, 'nav links from a nested 404 resolve against the root').toEqual(
      TOP_LEVEL_ROUTES.map((r) => r.path),
    );

    // And they are not merely well-formed -- they actually serve.
    for (const href of navHrefs) {
      const res = await page.request.get(href);
      expect(res.status(), `${href} from a nested 404`).toBe(200);
    }
  });

  test('it is reachable directly at /404', async ({ page }) => {
    const response = await page.goto('/404');
    expect(response?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveText('/404');
  });

  test('it is marked noindex', async ({ page }) => {
    // The only metadata assertion in this suite. It is here rather than with
    // the SEO work because a 404 that is indexable is a defect in the page
    // itself, and the page is new in this change.
    //
    // `noindex` is asserted as a substring, not as the exact directive string:
    // the page passes `noindex` to <Seo>, and the exact text <Seo> emits is
    // that component's business, not this page's.
    await page.goto('/404');
    const robots = page.locator('meta[name="robots"]');
    await expect(robots).toHaveCount(1);
    await expect(robots).toHaveAttribute('content', /noindex/);
  });

  test('every recovery link points at a real route', async ({ page }) => {
    await page.goto('/404');

    const hrefs = await page
      .locator('.section .btn')
      .evaluateAll((nodes) => nodes.map((n) => new URL((n as HTMLAnchorElement).href).pathname));
    expect(hrefs).toEqual(TOP_LEVEL_ROUTES.map((r) => r.path));

    // Not just well-formed -- actually fetchable. A 404 page whose own links
    // 404 is worse than none.
    for (const href of hrefs) {
      const res = await page.request.get(href);
      expect(res.status(), `${href} linked from /404`).toBe(200);
    }

    await expect(page.locator('a.back-link')).toHaveAttribute('href', '/');
  });

  test('the site-wide behaviours run on it', async ({ page }) => {
    // It uses BaseLayout, so the footer clock and the click sparks must work
    // here too. If they do not, the page is not really part of the site.
    await page.goto('/404');
    await waitForBehaviour(page);
    await page.mouse.click(300, 300);
    await expect(page.locator('canvas.blood-sparks-canvas')).toHaveCount(1);
  });

  test('a recovery link actually gets you off the 404', async ({ page }) => {
    await page.goto('/404');
    await waitForBehaviour(page);

    await page.locator('.section .btn', { hasText: 'Projects' }).click();
    await page.waitForURL('**/projects');
    await expect(page).toHaveTitle('Projects — Salman Ansari');
    await expect(page.locator('h1')).toHaveText('/projects');
  });

  test('it reuses existing styles rather than shipping its own', async ({ page }) => {
    await page.goto('/404');
    // No page-scoped <style> block and no extra stylesheet beyond the one the
    // rest of the site loads.
    expect(await page.locator('style:not([data-vite-dev-id])').count()).toBe(0);
    const sheets = await page
      .locator('link[rel="stylesheet"]')
      .evaluateAll((nodes) => nodes.map((n) => (n as HTMLLinkElement).href));
    const onHome = await (async () => {
      await page.goto('/');
      return page
        .locator('link[rel="stylesheet"]')
        .evaluateAll((nodes) => nodes.map((n) => (n as HTMLLinkElement).href));
    })();
    expect(sheets).toEqual(onHome);
  });
});
