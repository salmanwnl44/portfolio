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
 * count, not a "greater than". The same applies to its `aria-hidden` test:
 * "exactly half" rather than "some", because hiding the whole track would
 * pass a loose check while silencing the skills list.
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
    // Guards a fix that is easy to undo, because the broken version looks
    // right. v1 did:
    //     const clone = track.cloneNode(true);
    //     clone.setAttribute('aria-hidden', 'true');
    //     Array.from(clone.children).forEach(c => track.appendChild(c));
    // The `aria-hidden` lands on `clone`, which is then thrown away -- only
    // its children are moved, and they carried nothing. A screen reader read
    // "Python TypeScript JavaScript ... Python TypeScript JavaScript", with 24
    // children and 0 hidden. The attribute now goes on each moved child.
    //
    // Asserted as "exactly half", not "more than zero": hiding the whole track
    // would also score well on a loose check and would silence the skills
    // list entirely.
    const shape = await page
      .locator('[data-marquee] [data-track]')
      .first()
      .evaluate((node) => {
        const kids = Array.from(node.children);
        return {
          total: kids.length,
          ariaHidden: kids.filter((k) => k.getAttribute('aria-hidden') === 'true').length,
          // Which half is hidden matters: the originals must stay readable.
          firstHalfHidden: kids
            .slice(0, kids.length / 2)
            .some((k) => k.getAttribute('aria-hidden') === 'true'),
          secondHalfAllHidden: kids
            .slice(kids.length / 2)
            .every((k) => k.getAttribute('aria-hidden') === 'true'),
        };
      });

    expect(shape.total, 'the marquee has children at all').toBeGreaterThan(0);
    expect(shape.ariaHidden, 'exactly the clone is hidden, not the whole track').toBe(
      shape.total / 2,
    );
    expect(shape.firstHalfHidden, 'the original items stay announced').toBe(false);
    expect(shape.secondHalfAllHidden, 'every cloned item is hidden').toBe(true);
  });
});

test.describe('avatar flip', () => {
  /**
   * The state classes live on `.avatar-wrap` (`[data-avatar]`), which is what
   * every stylesheet selector keys off. `aria-expanded` lives on the inner
   * flip control (`[data-avatar-flip]`), which is what carries the button
   * role. The split is the `nested-interactive` fix; a11y.spec.ts guards the
   * semantics, these guard that the behaviour survived it.
   */
  test('clicking the avatar toggles .is-flipped and aria-expanded', async ({ page }) => {
    const wrap = page.locator('[data-avatar]');
    const flip = page.locator('[data-avatar-flip]');
    await expect(wrap).not.toHaveClass(/is-flipped/);
    await expect(flip).toHaveAttribute('aria-expanded', 'false');

    // Click the front face, not the wrap's centre: the QR toggle button sits
    // in the bottom-right corner and the handler ignores clicks inside it.
    await page.locator('.avatar-front').click();
    await expect(wrap).toHaveClass(/is-flipped/);
    await expect(flip).toHaveAttribute('aria-expanded', 'true');

    await page.locator('.avatar-back').click();
    await expect(wrap).not.toHaveClass(/is-flipped/);
    await expect(flip).toHaveAttribute('aria-expanded', 'false');
  });

  test('Enter and Space on the flip control flip it', async ({ page }) => {
    const wrap = page.locator('[data-avatar]');
    const flip = page.locator('[data-avatar-flip]');
    await flip.focus();
    await expect(flip).toBeFocused();

    // The keydown handler is delegated on the wrapper, so this also covers
    // the event reaching it from the inner control.
    await page.keyboard.press('Enter');
    await expect(wrap).toHaveClass(/is-flipped/);

    await page.keyboard.press('Space');
    await expect(wrap).not.toHaveClass(/is-flipped/);
  });

  test('Space on the flip control does not scroll the page', async ({ page }) => {
    // `preventDefault()` in the keydown handler is the only thing stopping
    // Space from paging the document while the avatar has focus.
    const wrap = page.locator('[data-avatar]');
    await page.locator('[data-avatar-flip]').focus();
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

  test('activating the avatar while the QR is open closes the QR instead of flipping', async ({
    page,
  }) => {
    /**
     * The precedence branch at the top of `toggleFlip`: while `show-qr` is on,
     * activating the avatar dismisses the QR and returns *without* flipping,
     * so one gesture never does two things.
     *
     * Driven by the keyboard, deliberately. `.qr-face` is `inset: 0` over the
     * whole 128px wrapper with `pointer-events: auto` while it is open, so
     * there is no point on the avatar a pointer can reach it at -- a click
     * anywhere in that box lands on the QR image and is closed by the face's
     * own handler, which the test above already covers. A pointer click here
     * would exercise that handler again and never reach `toggleFlip` at all.
     * Enter goes straight to the keydown listener, which is the branch under
     * test.
     */
    const wrap = page.locator('[data-avatar]');
    const flip = page.locator('[data-avatar-flip]');

    await page.locator('[data-qr-toggle]').click();
    await expect(wrap).toHaveClass(/show-qr/);

    await flip.focus();
    await page.keyboard.press('Enter');
    await expect(wrap).not.toHaveClass(/show-qr/);
    await expect(wrap).not.toHaveClass(/is-flipped/);
    await expect(flip).toHaveAttribute('aria-expanded', 'false');

    // The gesture was consumed by the dismissal, not queued behind it: the
    // next one flips, as it would have with no QR open.
    await page.keyboard.press('Enter');
    await expect(wrap).toHaveClass(/is-flipped/);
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
