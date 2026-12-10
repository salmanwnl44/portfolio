import { test as base, expect, type Page } from '@playwright/test';

/**
 * Shared fixtures.
 *
 * `page` is extended so that every test:
 *   1. blocks third-party network, and
 *   2. fails if the page throws an uncaught exception.
 *
 * (1) is not cosmetic. Several things reach the network at runtime: the
 * contribution calendar hits github-contributions-api.jogruber.de, the stat
 * tiles hit api.github.com (rate-limited to 60 requests/hour per IP, and
 * shared CI runners burn through that), and images come from
 * cdn.simpleicons.org, api.qrserver.com and opengraph.githubassets.com.
 * Leaving those live would make this suite fail for reasons that have nothing
 * to do with the site. Every one of the fetches is written with a
 * `.catch(() => {})`, so blocking exercises the failure path rather than
 * skipping it. A test that wants a real response calls `page.unroute('**\/*')`
 * and installs its own policy -- rendering.spec.ts does exactly that.
 *
 * (2) turns the route sweep into a cheap smoke test for the behaviour modules:
 * a TypeError in an init function shows up as a failing route rather than as
 * silence.
 */

const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];

export function isLocal(url: string): boolean {
  try {
    return LOCAL_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

export const test = base.extend<{ noPageErrors: void }>({
  page: async ({ page }, use) => {
    await page.route('**/*', (route) => {
      if (isLocal(route.request().url())) return route.continue();
      return route.abort();
    });
    await use(page);
  },

  // `auto` so every test in the suite gets it without opting in: no test can
  // forget to check, and a TypeError in an init function can never pass as
  // silence.
  noPageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(`${err.name}: ${err.message}`));
      await use();
      expect(errors, 'uncaught exceptions on the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Wait for the behaviour modules to have run.
 *
 * Everything in src/scripts/* is registered through `onPageLoad`. With no
 * view-transitions router in the page, `astro:page-load` never fires and the
 * `DOMContentLoaded` -> `setTimeout(0)` fallback is the only path -- so the
 * inits land a macrotask *after* `load`, which is what `page.goto` resolves
 * on. The footer clock is on every page and is the cheapest observable proof
 * that the fallback has run, so it is the gate.
 */
export async function waitForBehaviour(page: Page): Promise<void> {
  await expect(page.locator('[data-clock-24]')).not.toHaveText('--:--:-- IST');
}
