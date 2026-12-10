import { test, expect, waitForBehaviour } from '../fixtures';

/**
 * Astro's `ClientRouter` (view transitions) and the re-initialisation it
 * forces on every behaviour module.
 *
 * Two distinct regressions are guarded here.
 *
 * 1. `document.title` must change on a client-side navigation. v1's
 *    hand-rolled router swapped the body and left the title alone, so every
 *    page after the first reported itself as "Salman Ansari" to the browser
 *    tab, to the history entry and to anything reading the accessibility tree.
 *    This is the single most valuable assertion in the file.
 *
 * 2. Navigating away and back must not double-initialise. Every module hangs
 *    its init off `astro:page-load`, which fires again after each swap, and
 *    the only thing standing between that and duplicated state is a set of
 *    `dataset` flags. The observable symptoms would be a thrice-long marquee,
 *    two toasts per click, and `setInterval` stacking on the clock.
 */

const NAV_PATHS: Record<string, string> = {
  Home: '/',
  Projects: '/projects',
  Blog: '/blog',
  Resume: '/resume',
  Analytics: '/analytics',
  Support: '/support',
};

/** A client-side navigation, asserted to be client-side rather than assumed. */
async function navigate(page: import('@playwright/test').Page, label: string): Promise<void> {
  const marker = await page.evaluate(() => {
    const w = window as unknown as { __nav?: number };
    w.__nav = (w.__nav ?? 0) + 1;
    return w.__nav;
  });

  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: label }).click();
  // `waitForURL`, not `waitForLoadState('load')`: a view transition reuses the
  // document, so the load state is already settled and waiting on it returns
  // immediately -- which raced every URL assertion in the first version of
  // this file.
  await page.waitForURL((url) => url.pathname === NAV_PATHS[label]);

  // If the window counter survived, the document was never torn down, i.e.
  // the router handled it rather than the browser doing a full page load.
  const after = await page.evaluate(() => (window as unknown as { __nav?: number }).__nav);
  expect(after, `navigation to ${label} was client-side, not a full reload`).toBe(marker);
}

test.describe('view-transition navigation', () => {
  test('clicking a nav link swaps the content and updates document.title', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await expect(page).toHaveTitle('Salman Ansari');

    await navigate(page, 'Projects');
    expect(new URL(page.url()).pathname).toBe('/projects');
    await expect(page).toHaveTitle('Projects — Salman Ansari');
    await expect(page.locator('h1')).toHaveText('/projects');

    await navigate(page, 'Blog');
    expect(new URL(page.url()).pathname).toBe('/blog');
    await expect(page).toHaveTitle('Blog — Salman Ansari');
    await expect(page.locator('h1')).toHaveText('/blog');

    await navigate(page, 'Support');
    await expect(page).toHaveTitle('Support — Salman Ansari');

    await navigate(page, 'Home');
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page).toHaveTitle('Salman Ansari');
  });

  test('a client-side navigation into a blog post updates the title', async ({ page }) => {
    await page.goto('/blog');
    await waitForBehaviour(page);

    await page.locator('a.post-card[href$="blog-yavin-stack"]').click();
    // `waitForURL`, not `waitForLoadState('load')`: a view transition never
    // fires a fresh `load`, so the load state is already settled and the URL
    // check would race the swap.
    await page.waitForURL('**/blog-yavin-stack');
    await expect(page).toHaveTitle(
      'The stack behind Yavin: intelligence as infrastructure — Salman Ansari',
    );
  });

  test('the active nav item follows the navigation', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await expect(page.locator('.nav-link.is-active')).toHaveText('Home');

    await navigate(page, 'Resume');
    const active = page.locator('.nav-link.is-active');
    await expect(active).toHaveCount(1);
    await expect(active).toHaveText('Resume');
  });

  test('going back restores the previous title', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await navigate(page, 'Analytics');
    await expect(page).toHaveTitle('Analytics — Salman Ansari');

    await page.goBack();
    await expect(page).toHaveTitle('Salman Ansari');
    await expect(page.locator('h1')).toHaveText('Salman Ansari');
  });
});

test.describe('re-initialisation after a view transition', () => {
  test('the marquee is still cloned exactly once after navigating away and back', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    const shape = async (): Promise<number[]> =>
      page
        .locator('[data-marquee] [data-track]')
        .evaluateAll((nodes) => nodes.map((n) => n.children.length));

    const first = await shape();
    expect(first).toHaveLength(2);

    await navigate(page, 'Projects');
    await navigate(page, 'Home');
    await waitForBehaviour(page);

    // Exactly equal, not "at least": a second clone would make these 1.5x.
    expect(await shape(), 'child counts unchanged after away-and-back').toEqual(first);

    // And again, because a leak often needs two round trips to show.
    await navigate(page, 'Blog');
    await navigate(page, 'Home');
    await waitForBehaviour(page);
    expect(await shape(), 'child counts unchanged after two round trips').toEqual(first);
  });

  test('the avatar flip fires once per click after navigating away and back', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await navigate(page, 'Support');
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

  test('the copy button fires one clipboard write per click after a round trip', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await navigate(page, 'Resume');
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

  test('the clock keeps exactly one interval across navigations', async ({ page }) => {
    // Count live 1-second intervals by wrapping the timer API before any
    // module runs. `clock.ts` does `clearInterval(timer); timer =
    // setInterval(tick, 1000)` on each init, so the live count must stay at 1
    // however many times it re-runs. v1's router stacked one per navigation,
    // which is the regression this guards.
    //
    // Filtered to a 1000ms period so an interval created by the router, or by
    // anything else on the page, cannot move the number.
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

    const baseline = await live();
    expect(baseline, 'one 1s interval after the first load').toBe(1);

    for (const label of ['Projects', 'Home', 'Blog', 'Home']) {
      await navigate(page, label);
    }
    await waitForBehaviour(page);

    expect(await live(), 'still one 1s interval after four navigations').toBe(1);
  });

  test('the footer clock is live again after a navigation, not frozen', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await navigate(page, 'Analytics');

    // The footer is replaced by the swap, so the node the interval captured is
    // gone; the clock only keeps running because `init` re-queries on
    // `astro:page-load`.
    const clock = page.locator('[data-clock-24]');
    await expect(clock).not.toHaveText('--:--:-- IST');
    const first = await clock.innerText();
    await expect(clock).not.toHaveText(first, { timeout: 4_000 });
  });

  test('reveal does not re-mark already-revealed elements after a round trip', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await navigate(page, 'Support');
    await navigate(page, 'Home');
    await waitForBehaviour(page);

    // `reveal.ts` skips any element that already has `.reveal`, and resets the
    // stagger from zero on a fresh DOM. A stale delay or a doubled class list
    // would show here.
    const classes = await page
      .locator('.section-title')
      .first()
      .evaluate((n) => Array.from(n.classList));
    expect(classes.filter((c) => c === 'reveal')).toHaveLength(1);
  });
});
