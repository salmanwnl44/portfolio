import { test, expect, waitForBehaviour } from '../fixtures';

/**
 * Navigation, and the re-initialisation it forces on every behaviour module.
 *
 * **This is the file the router removal changed.** v1 had a hand-rolled SPA
 * router; the v2 port briefly shipped Astro's `ClientRouter`; the perf change
 * dropped it (16.7 KB on every page) in favour of `prefetch` with
 * `defaultStrategy: 'hover'`. So every navigation is now an ordinary full
 * document load, and the tests here are written against that.
 *
 * Three things are worth guarding:
 *
 * 1. **`document.title` is right on every route after an in-browser
 *    navigation.** This is the v1 regression -- its router swapped content and
 *    left the title alone, so every page after the first reported itself as
 *    "Salman Ansari" to the tab, the history entry and the accessibility tree.
 *    A full page load makes it true for free, which is precisely the argument
 *    for dropping the router; the assertion stays because it is the thing that
 *    must never regress again, whichever mechanism is in place.
 *
 * 2. **Navigation really is a full load.** Asserted rather than assumed: a
 *    `window` sentinel set before the click must *not* survive. If a router is
 *    ever reintroduced, this test says so instead of the rest of the file
 *    quietly changing meaning.
 *
 * 3. **Each load initialises each behaviour exactly once.** The guards in
 *    src/scripts/** are now carrying less weight than they did under the
 *    router, but `onPageLoad`'s `DOMContentLoaded` + `setTimeout(0)` fallback
 *    path is the *only* path that fires now -- `astro:page-load` never does --
 *    so it is load-bearing and worth proving on a real navigation rather than
 *    only on `page.goto`.
 */

const NAV_PATHS: Record<string, string> = {
  Home: '/',
  Projects: '/projects',
  Blog: '/blog',
  Resume: '/resume',
  Analytics: '/analytics',
  Support: '/support',
};

/** Click a nav link the way a reader would, and wait for the new document. */
async function navigate(page: import('@playwright/test').Page, label: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: label })
    .click();
  await page.waitForURL((url) => url.pathname === NAV_PATHS[label]);
  await page.waitForLoadState('load');
}

test.describe('navigation', () => {
  test('clicking through the nav gives each page its own title and content', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await expect(page).toHaveTitle('Salman Ansari');

    await navigate(page, 'Projects');
    await expect(page).toHaveTitle('Projects — Salman Ansari');
    await expect(page.locator('h1')).toHaveText('/projects');

    await navigate(page, 'Blog');
    await expect(page).toHaveTitle('Blog — Salman Ansari');
    await expect(page.locator('h1')).toHaveText('/blog');

    await navigate(page, 'Support');
    await expect(page).toHaveTitle('Support — Salman Ansari');

    await navigate(page, 'Home');
    await expect(page).toHaveTitle('Salman Ansari');
    await expect(page.locator('h1')).toHaveText('Salman Ansari');
  });

  test('navigating into a blog post gives the post its own title', async ({ page }) => {
    await page.goto('/blog');
    await waitForBehaviour(page);

    await page.locator('a.post-card[href$="blog-yavin-stack"]').click();
    await page.waitForURL('**/blog-yavin-stack');

    await expect(page).toHaveTitle(
      'The stack behind Yavin: intelligence as infrastructure — Salman Ansari',
    );
    await expect(page.locator('h1.article-title')).toHaveText(
      'The stack behind Yavin: intelligence as infrastructure',
    );
  });

  test('a navigation is a full document load, not a client-side swap', async ({ page }) => {
    // The router was deliberately removed. If one comes back, this is the
    // test that notices -- and the double-initialisation risks it brings with
    // it become live again.
    await page.goto('/');
    await page.evaluate(() => {
      (window as unknown as { __sameDocument: boolean }).__sameDocument = true;
    });

    await navigate(page, 'Projects');

    expect(
      await page.evaluate(
        () => (window as unknown as { __sameDocument?: boolean }).__sameDocument === true,
      ),
      'the document was replaced, i.e. no client-side router is in play',
    ).toBe(false);
  });

  test('the active nav item follows the navigation', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.nav-link.is-active')).toHaveText('Home');

    await navigate(page, 'Resume');
    const active = page.locator('.nav-link.is-active');
    await expect(active).toHaveCount(1);
    await expect(active).toHaveText('Resume');
  });

  test('going back restores the previous title and content', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await navigate(page, 'Analytics');
    await expect(page).toHaveTitle('Analytics — Salman Ansari');

    await page.goBack();
    await expect(page).toHaveTitle('Salman Ansari');
    await expect(page.locator('h1')).toHaveText('Salman Ansari');
    // And the behaviours come back with it -- a back navigation can be served
    // from the back/forward cache, where `DOMContentLoaded` does not fire
    // again.
    await waitForBehaviour(page);
  });

  test('hovering a nav link prefetches the next document', async ({ page }) => {
    // `prefetch: { prefetchAll: true, defaultStrategy: 'hover' }` is what
    // replaced the router, so this is the mechanism the whole navigation story
    // now rests on. Asserted by both of its observable effects: the
    // `<link rel="prefetch">` Astro injects, and the request actually leaving
    // the browser.
    const prefetched: string[] = [];
    page.on('request', (req) => {
      if (req.resourceType() === 'other' || req.resourceType() === 'document') {
        prefetched.push(new URL(req.url()).pathname);
      }
    });

    await page.goto('/');
    await waitForBehaviour(page);
    const before = await page.locator('h1').innerText();

    await expect(page.locator('link[rel="prefetch"][href*="projects"]')).toHaveCount(0);

    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'Projects' })
      .hover();

    await expect(page.locator('link[rel="prefetch"][href*="projects"]')).toHaveCount(1);
    await expect
      .poll(() => prefetched.filter((p) => p.includes('projects')).length)
      .toBeGreaterThan(0);

    // And it is a prefetch, not a navigation: same URL, same content.
    expect(new URL(page.url()).pathname, 'hovering must not navigate').toBe('/');
    await expect(page.locator('h1')).toHaveText(before);
  });

  test('prefetching does not run the prefetched page\'s scripts', async ({ page }) => {
    // A prefetch that executed the next page's modules would double every
    // behaviour on the current page. Observable proxy: the marquee on the home
    // page is untouched by hovering links, and no second footer appears.
    await page.goto('/');
    await waitForBehaviour(page);
    const before = await page
      .locator('[data-marquee] [data-track]')
      .evaluateAll((nodes) => nodes.map((n) => n.children.length));

    const nav = page.getByRole('navigation', { name: 'Primary' });
    for (const label of ['Projects', 'Blog', 'Resume', 'Support']) {
      await nav.getByRole('link', { name: label }).hover();
    }

    expect(
      await page.locator('[data-marquee] [data-track]').evaluateAll((nodes) =>
        nodes.map((n) => n.children.length),
      ),
    ).toEqual(before);
    await expect(page.locator('footer.footer')).toHaveCount(1);
    await expect(page.locator('main')).toHaveCount(1);
  });
});

test.describe('behaviour initialises exactly once per load', () => {
  /**
   * With no router, `onPageLoad`'s `astro:page-load` listener never fires and
   * the `DOMContentLoaded` -> `setTimeout(0)` fallback is the only path. These
   * tests run the behaviours through a *real* navigation (a link click, so a
   * fresh document the way a reader gets one) rather than only through
   * `page.goto`, and check for the symptoms of a double init.
   */

  test('the marquee is cloned exactly once, on a fresh load and after a round trip', async ({
    page,
  }) => {
    const shape = async (): Promise<number[]> =>
      page
        .locator('[data-marquee] [data-track]')
        .evaluateAll((nodes) => nodes.map((n) => n.children.length));

    await page.goto('/');
    await waitForBehaviour(page);
    const first = await shape();
    expect(first).toHaveLength(2);
    expect(first.every((n) => n > 0 && n % 2 === 0), 'cloned once: even child counts').toBe(true);

    await navigate(page, 'Projects');
    await navigate(page, 'Home');
    await waitForBehaviour(page);
    // Exactly equal, not "at least": a second clone would make these 1.5x.
    expect(await shape(), 'child counts unchanged after away-and-back').toEqual(first);

    await navigate(page, 'Blog');
    await navigate(page, 'Home');
    await waitForBehaviour(page);
    expect(await shape(), 'child counts unchanged after two round trips').toEqual(first);
  });

  test('the avatar flip fires once per click after a real navigation', async ({ page }) => {
    await page.goto('/support');
    await waitForBehaviour(page);
    await navigate(page, 'Home');
    await waitForBehaviour(page);

    const wrap = page.locator('[data-avatar]');
    // Two stacked listeners would toggle the class twice per click and leave
    // it exactly as it was -- which is the symptom, and why one click is a
    // sufficient test.
    await page.locator('.avatar-front').click();
    await expect(wrap).toHaveClass(/is-flipped/);
    await page.locator('.avatar-back').click();
    await expect(wrap).not.toHaveClass(/is-flipped/);
  });

  test('the copy button fires one clipboard write per click after a real navigation', async ({
    page,
  }) => {
    await page.goto('/resume');
    await waitForBehaviour(page);
    await navigate(page, 'Home');
    await waitForBehaviour(page);

    await page.evaluate(() => {
      const w = window as unknown as { __writes: number };
      w.__writes = 0;
      const original = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = (text: string) => {
        w.__writes += 1;
        return original(text);
      };
    });

    await page.locator('[data-copy]').click();
    await expect(page.locator('.toast-msg')).toHaveClass(/is-visible/);
    expect(
      await page.evaluate(() => (window as unknown as { __writes: number }).__writes),
      'one clipboard write, i.e. one bound listener',
    ).toBe(1);
  });

  test('exactly one 1-second clock interval is live, and it stays one', async ({ page }) => {
    // `clock.ts` does `clearInterval(timer); timer = setInterval(tick, 1000)`
    // on each init. Under the old router this test guarded against stacking
    // one per navigation; with no router it guards the `onPageLoad` fallback
    // against firing twice on a single load, which would be invisible
    // otherwise.
    //
    // Filtered to a 1000ms period so an interval created by anything else on
    // the page cannot move the number.
    await page.addInitScript(() => {
      const w = window as unknown as { __intervals: Set<number> };
      w.__intervals = new Set<number>();
      const setI = window.setInterval.bind(window);
      const clearI = window.clearInterval.bind(window);
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...rest: unknown[]) => {
        const id = setI(handler, timeout, ...rest) as unknown as number;
        if (timeout === 1000) w.__intervals.add(id);
        return id;
      }) as typeof window.setInterval;
      window.clearInterval = ((id?: number) => {
        if (id !== undefined) w.__intervals.delete(id);
        return clearI(id);
      }) as typeof window.clearInterval;
    });

    await page.goto('/');
    await waitForBehaviour(page);

    const live = async (): Promise<number> =>
      page.evaluate(() => (window as unknown as { __intervals: Set<number> }).__intervals.size);

    expect(await live(), 'one 1s interval after the first load').toBe(1);

    for (const label of ['Projects', 'Home', 'Blog', 'Home']) {
      await navigate(page, label);
      await waitForBehaviour(page);
      expect(await live(), `still one 1s interval after navigating to ${label}`).toBe(1);
    }
  });

  test('the footer clock is live again after a navigation, not frozen', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await navigate(page, 'Analytics');

    const clock = page.locator('[data-clock-24]');
    await expect(clock).not.toHaveText('--:--:-- IST');
    const first = await clock.innerText();
    await expect(clock).not.toHaveText(first, { timeout: 4_000 });
  });

  test('reveal marks each element exactly once', async ({ page }) => {
    await page.goto('/support');
    await waitForBehaviour(page);
    await navigate(page, 'Home');
    await waitForBehaviour(page);

    const classes = await page
      .locator('.section-title')
      .first()
      .evaluate((n) => Array.from(n.classList));
    expect(classes.filter((c) => c === 'reveal')).toHaveLength(1);
  });
});
