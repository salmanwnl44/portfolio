import { test, expect, waitForBehaviour } from '../fixtures';

/**
 * The home-page widgets from `src/scripts/interactions.ts`: the skills
 * marquee, the avatar flip, the QR overlay and the experience accordions.
 *
 * Every init in that module is guarded by a `dataset` flag. Those guards
 * mattered most under the view-transitions router, which could re-run an init
 * over DOM that survived the swap; the router is gone, but `onPageLoad` still
 * registers two paths (an `astro:page-load` listener that never fires, and a
 * `DOMContentLoaded` fallback that does) so a double run is still the thing
 * they prevent. The marquee is where a failed guard is *visible* -- the track
 * would be duplicated twice and the strip would stutter -- so it gets an exact
 * count, not a "greater than".
 */

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await waitForBehaviour(page);
});

test.describe('skills marquee', () => {
  test('each track is cloned exactly once', async ({ page }) => {
    const tracks = page.locator('[data-marquee] [data-track]');
    await expect(tracks).toHaveCount(2); // one forward, one reversed

    // The number of children the server rendered is recoverable from the
    // clone: `initMarquee` appends a copy of every child, so a correctly
    // initialised track has an even child count and the second half is an
    // exact repeat of the first. Two clones would give 3x, which fails both.
    const shape = await tracks.evaluateAll((nodes) =>
      nodes.map((node) => {
        const kids = Array.from(node.children).map((c) => c.textContent?.trim() ?? '');
        const half = kids.length / 2;
        return {
          total: kids.length,
          even: kids.length % 2 === 0,
          firstHalfRepeats:
            Number.isInteger(half) &&
            kids.slice(0, half).join('|') === kids.slice(half).join('|'),
          cloned: (node as HTMLElement).dataset.cloned,
        };
      }),
    );

    for (const track of shape) {
      expect(track.cloned, 'data-cloned marks the track as initialised').toBe('true');
      expect(track.even, 'child count is 2x the original, i.e. cloned once').toBe(true);
      expect(track.firstHalfRepeats, 'second half is an exact repeat of the first').toBe(true);
      expect(track.total).toBeGreaterThan(0);
    }
  });

  test('the duplicated marquee items are hidden from assistive technology', async ({ page }) => {
    // KNOWN BROKEN -- marked `test.fail()` so the suite records the defect
    // without going red, and goes red the moment it is fixed.
    //
    // `initMarquee` does:
    //     const clone = track.cloneNode(true);
    //     clone.setAttribute('aria-hidden', 'true');
    //     Array.from(clone.children).forEach(c => track.appendChild(c));
    //
    // The `aria-hidden` lands on `clone`, which is then thrown away -- only its
    // children are moved, and they carry no `aria-hidden`. So a screen reader
    // reads "Python TypeScript JavaScript ... Python TypeScript JavaScript".
    // This is v1's bug, faithfully ported; it is reported, not fixed here,
    // because src/scripts/** is outside this change's ownership.
    test.fail();

    const shape = await page
      .locator('[data-marquee] [data-track]')
      .first()
      .evaluate((node) => {
        const kids = Array.from(node.children);
        return {
          total: kids.length,
          ariaHidden: kids.filter((k) => k.getAttribute('aria-hidden') === 'true').length,
        };
      });

    // Half the children are the clone and should be announced to nobody.
    expect(shape.ariaHidden).toBe(shape.total / 2);
  });
});

test.describe('avatar flip', () => {
  test('clicking the avatar toggles .is-flipped and aria-expanded', async ({ page }) => {
    const wrap = page.locator('[data-avatar]');
    await expect(wrap).not.toHaveClass(/is-flipped/);

    // Click the front face, not the wrap's centre: the QR toggle button sits
    // in the bottom-right corner and the handler ignores clicks inside it.
    await page.locator('.avatar-front').click();
    await expect(wrap).toHaveClass(/is-flipped/);
    await expect(wrap).toHaveAttribute('aria-expanded', 'true');

    await page.locator('.avatar-back').click();
    await expect(wrap).not.toHaveClass(/is-flipped/);
    await expect(wrap).toHaveAttribute('aria-expanded', 'false');
  });

  test('Enter and Space on the wrap flip it', async ({ page }) => {
    const wrap = page.locator('[data-avatar]');
    await wrap.focus();
    await expect(wrap).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(wrap).toHaveClass(/is-flipped/);

    await page.keyboard.press('Space');
    await expect(wrap).not.toHaveClass(/is-flipped/);
  });

  test('Space on the wrap does not scroll the page', async ({ page }) => {
    // `preventDefault()` in the keydown handler is the only thing stopping
    // Space from paging the document while the avatar has focus.
    const wrap = page.locator('[data-avatar]');
    await wrap.focus();
    const before = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('Space');
    await expect(wrap).toHaveClass(/is-flipped/);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});

test.describe('QR overlay', () => {
  test('the toggle opens it, updates its label, and the face closes it', async ({ page }) => {
    const wrap = page.locator('[data-avatar]');
    const toggle = page.locator('[data-qr-toggle]');

    await expect(wrap).not.toHaveClass(/show-qr/);
    await expect(toggle).toHaveAttribute('aria-label', 'Show QR code');

    await toggle.click();
    await expect(wrap).toHaveClass(/show-qr/);
    await expect(toggle).toHaveAttribute('aria-label', 'Hide QR code');
    // The toggle stops propagation, so opening the QR must not also flip.
    await expect(wrap).not.toHaveClass(/is-flipped/);

    await page.locator('.qr-face').click();
    await expect(wrap).not.toHaveClass(/show-qr/);
    await expect(wrap).not.toHaveClass(/is-flipped/);
  });

  test('clicking the avatar while the QR is open closes the QR instead of flipping', async ({
    page,
  }) => {
    const wrap = page.locator('[data-avatar]');
    await page.locator('[data-qr-toggle]').click();
    await expect(wrap).toHaveClass(/show-qr/);

    await page.locator('.avatar-front').click();
    await expect(wrap).not.toHaveClass(/show-qr/);
    await expect(wrap).not.toHaveClass(/is-flipped/);
  });
});

test.describe('experience accordions', () => {
  test('each toggle flips data-open on its own item and aria-expanded on itself', async ({
    page,
  }) => {
    const toggles = page.locator('[data-exp-toggle]');
    const count = await toggles.count();
    expect(count).toBeGreaterThanOrEqual(3); // 1 experience + 2 open-source

    for (let i = 0; i < count; i++) {
      const toggle = toggles.nth(i);
      const item = page.locator('[data-exp]').nth(i);

      const wasOpen = (await item.getAttribute('data-open')) === 'true';
      // The server-rendered aria-expanded must agree with data-open before
      // anyone clicks anything.
      await expect(toggle).toHaveAttribute('aria-expanded', String(wasOpen));

      await toggle.click();
      await expect(item).toHaveAttribute('data-open', String(!wasOpen));
      await expect(toggle).toHaveAttribute('aria-expanded', String(!wasOpen));

      await toggle.click();
      await expect(item).toHaveAttribute('data-open', String(wasOpen));
      await expect(toggle).toHaveAttribute('aria-expanded', String(wasOpen));
    }
  });

  test('toggling one item leaves the others alone', async ({ page }) => {
    const items = page.locator('[data-exp]');
    const before = await items.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('data-open')),
    );

    await page.locator('[data-exp-toggle]').nth(1).click();

    const after = await items.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('data-open')),
    );
    expect(after.length).toBe(before.length);
    after.forEach((value, i) => {
      if (i === 1) return;
      expect(value, `item ${i} was not touched`).toBe(before[i]);
    });
  });
});
