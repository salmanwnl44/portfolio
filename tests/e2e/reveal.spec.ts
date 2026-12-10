import { test, expect, waitForBehaviour } from '../fixtures';

/**
 * `src/scripts/reveal.ts`: the scroll-reveal transition.
 *
 * Two states matter and they are opposites, which is the whole point of
 * testing both:
 *   - default: every target gains `.reveal`, and gains `.is-visible` when it
 *     enters the viewport;
 *   - `prefers-reduced-motion: reduce`: the module returns immediately, so no
 *     target ever gains `.reveal` *or* `.is-visible`. A test that only checked
 *     the reduced-motion case for "no animation" would pass against a build
 *     that had dropped the feature entirely.
 */

const TARGET = '.section-title';

test.describe('scroll reveal (motion allowed)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('targets gain .reveal and the above-the-fold ones become visible', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    const targets = page.locator(TARGET);
    const count = await targets.count();
    expect(count).toBeGreaterThan(3);

    // Every target is marked, whether or not it is on screen yet.
    await expect(targets.first()).toHaveClass(/reveal/);
    const marked = await targets.evaluateAll(
      (nodes) => nodes.filter((n) => n.classList.contains('reveal')).length,
    );
    expect(marked, 'every .section-title was marked').toBe(count);

    // The first one is above the fold, so the observer should already have
    // fired for it.
    await expect(targets.first()).toHaveClass(/is-visible/);
  });

  test('a target below the fold only becomes visible after it is scrolled to', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    const targets = page.locator(TARGET);
    const last = targets.last();

    await expect(last).toHaveClass(/reveal/);
    await expect(last).not.toHaveClass(/is-visible/);

    await last.scrollIntoViewIfNeeded();
    await expect(last).toHaveClass(/is-visible/);
  });

  test('the stagger delay cycles 0-240ms in 60ms steps', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    // v1's stagger: `Math.min(i % 5, 4) * 60`. Asserted because a refactor to
    // `i * 60` would give the twentieth element a 1.2s delay and look broken
    // without failing anything else.
    const delays = await page
      .locator('.hero-top, .hero-bio, .hero-cards, .social-row, .section-title, .marquee, .boxed, .project, .card, .page-head')
      .evaluateAll((nodes) =>
        nodes.slice(0, 7).map((n) => (n as HTMLElement).style.transitionDelay),
      );
    expect(delays).toEqual(['0ms', '60ms', '120ms', '180ms', '240ms', '0ms', '60ms']);
  });

  test('reveal runs on the inner pages, not just the home page', async ({ page }) => {
    for (const path of ['/support', '/blog', '/projects', '/analytics', '/resume']) {
      await page.goto(path);
      await waitForBehaviour(page);
      await expect(page.locator('.page-head')).toHaveClass(/reveal/);
      expect(
        await page.locator('.reveal').count(),
        `${path} has revealed elements`,
      ).toBeGreaterThan(0);
    }
  });

  test('FINDING: the 11 blog posts have no reveal targets at all', async ({ page }) => {
    /**
     * Not a bug introduced by the port -- `reveal.ts` uses v1's selector list
     * verbatim -- but worth having on record, because it is surprising and
     * invisible.
     *
     * The target list is `.hero-top, .hero-bio, .hero-cards, .social-row,
     * .section-title, .marquee, .boxed, .project, .card, .page-head`. A blog
     * post's chrome is `.article-head` / `.article-foot` and its body is
     * `.figure`, `.alert`, `.code`, `.list`, `.pillar`, `.quote-card` -- not
     * one of which is in the list. Measured: 0 elements on
     * `/blog-yavin-stack` gain `.reveal`, against 3 on `/blog`.
     *
     * So the scroll-reveal animation simply does not happen on any of the 11
     * posts. Adding `.article-head` to the list would be a one-line change in
     * src/scripts/reveal.ts, which is outside this change's ownership.
     */
    await page.goto('/blog-yavin-stack');
    await waitForBehaviour(page);

    // The script ran -- the clock proves it -- and found nothing to mark.
    expect(await page.locator('.reveal').count(), 'reveal targets in a post').toBe(0);
    await expect(page.locator('.article-head')).toHaveCount(1);
    await expect(page.locator('.article-head')).not.toHaveClass(/reveal/);

    // And the content is of course still visible, which is why nobody noticed.
    await expect(page.locator('h1.article-title')).toBeVisible();
  });
});

test.describe('scroll reveal (prefers-reduced-motion: reduce)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the module opts out entirely: nothing is marked or revealed', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    // Not "no animation" -- no class at all. The stylesheet has a
    // reduced-motion block that neutralises `.reveal`, so a half-broken
    // implementation that added `.reveal` but never `.is-visible` would still
    // look fine; this asserts the module's actual early return.
    await expect(page.locator('.reveal')).toHaveCount(0);
    await expect(page.locator('.is-visible')).toHaveCount(0);

    // And the content is still there and readable, which is the thing
    // reduced-motion users actually need.
    await expect(page.locator('h1.hero-name')).toBeVisible();
    await expect(page.locator('.section-title').first()).toBeVisible();
  });

  test('the other behaviours still work under reduced motion', async ({ page }) => {
    // Only reveal is gated. The clock, the sparks and the avatar flip are
    // deliberately not -- v1 left the click effect running under
    // reduced-motion and that was preserved rather than silently changed.
    await page.goto('/');
    await waitForBehaviour(page);

    await page.locator('.avatar-front').click();
    await expect(page.locator('[data-avatar]')).toHaveClass(/is-flipped/);

    await page.mouse.click(600, 420);
    await expect(page.locator('canvas.blood-sparks-canvas')).toHaveCount(1);
  });

  test('scrolling under reduced motion still never adds .is-visible', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await page.locator('footer.footer').scrollIntoViewIfNeeded();
    await expect(page.locator('.is-visible')).toHaveCount(0);
  });
});
