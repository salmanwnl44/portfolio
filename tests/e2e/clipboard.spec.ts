import { test, expect, waitForBehaviour } from '../fixtures';

/**
 * `src/scripts/clipboard.ts`: the `[data-copy]` button, the toast, and the
 * mailto links that copy the address as well as following the link.
 *
 * `navigator.clipboard.writeText` rejects with a NotAllowedError without a
 * permission grant, even on localhost, and the handler's failure branch is
 * silent apart from the missing toast -- so without the
 * `clipboard-read`/`clipboard-write` grant in playwright.config.ts these tests
 * would fail for the wrong reason. The grant is Chromium-only, which is one
 * reason the suite runs a single project.
 */

const EMAIL = 'salmanwnl4@gmail.com';

async function readClipboard(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText());
}

test.describe('copy button', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
  });

  test('writes the address to the clipboard and shows the toast', async ({ page }) => {
    const button = page.locator('[data-copy]');
    await expect(button).toHaveCount(1);
    await expect(button).toHaveAttribute('data-copy', EMAIL);

    await button.click();

    expect(await readClipboard(page)).toBe(EMAIL);

    const toast = page.locator('.toast-msg');
    await expect(toast).toHaveClass(/is-visible/);
    await expect(toast.locator('.toast-text')).toHaveText('Email copied');
  });

  test('marks itself copied for 1.4s, then clears', async ({ page }) => {
    // This button has no `[data-copy-label]` child, so the handler takes the
    // `is-copied` class branch rather than the label-swap branch.
    const button = page.locator('[data-copy]');
    await button.click();
    await expect(button).toHaveClass(/is-copied/);
    await expect(button).not.toHaveClass(/is-copied/, { timeout: 4_000 });
  });

  test('the toast dismisses itself after 3s', async ({ page }) => {
    await page.locator('[data-copy]').click();
    const toast = page.locator('.toast-msg');
    await expect(toast).toHaveClass(/is-visible/);
    await expect(toast).not.toHaveClass(/is-visible/, { timeout: 6_000 });
  });

  test('clicking twice reuses the single toast element', async ({ page }) => {
    // `showToast` reuses `.toast-msg` if it is already in the DOM. A second
    // element would stack visually and leak one node per click.
    const button = page.locator('[data-copy]');
    await button.click();
    await expect(page.locator('.toast-msg')).toHaveCount(1);
    await button.click();
    await expect(page.locator('.toast-msg')).toHaveCount(1);
  });
});

test.describe('mailto links', () => {
  /**
   * The handler ends with `window.location.href = 'mailto:...'`, which is the
   * flakiness risk in this file: an external-protocol assignment cannot be
   * intercepted by `page.route`, and if it ever *did* unload the document the
   * toast assertion would race a dying frame.
   *
   * Two things make it safe rather than lucky. The toast and the clipboard
   * write both happen on the same task as the click, before the assignment, so
   * they are already committed by the time the browser considers the protocol
   * handoff. And "did the document survive" is checked with a `window`
   * sentinel set before the click rather than with a `framenavigated`
   * listener: measured over five consecutive runs, Chromium neither navigates
   * nor unloads (there is no registered `mailto:` handler), but
   * `framenavigated` can still deliver a late event from the *preceding*
   * `page.goto`, which made the first version of this test flaky for a reason
   * that had nothing to do with the site. A surviving sentinel plus an
   * unchanged `page.url()` is the property that actually matters.
   */

  test('copy-then-navigate: the toast appears and the address is copied', async ({ page }) => {
    await page.goto('/support');
    await waitForBehaviour(page);

    const mailto = page.locator('a[href^="mailto:"]').first();
    await expect(mailto).toHaveAttribute('data-mailto-inited', 'true');
    const href = await mailto.getAttribute('href');
    const address = href!.replace(/^mailto:/i, '');

    // A sentinel on `window`: it only survives if the document was never torn
    // down by the `window.location.href = 'mailto:...'` assignment.
    const urlBefore = page.url();
    await page.evaluate(() => {
      (window as unknown as { __alive: boolean }).__alive = true;
    });

    await mailto.click();

    const toast = page.locator('.toast-msg');
    await expect(toast).toHaveClass(/is-visible/);
    await expect(toast.locator('.toast-text')).toHaveText('Email copied');
    expect(await readClipboard(page)).toBe(address);

    expect(
      await page.evaluate(() => (window as unknown as { __alive?: boolean }).__alive === true),
      'the document survived the mailto: handoff',
    ).toBe(true);
    expect(page.url(), 'a mailto: href must not change the document URL').toBe(urlBefore);
  });

  test('every mailto link on the site is wired up once', async ({ page }) => {
    for (const path of ['/', '/resume', '/support']) {
      await page.goto(path);
      await waitForBehaviour(page);
      const links = page.locator('a[href^="mailto:"]');
      const count = await links.count();
      expect(count, `${path} has at least one mailto link`).toBeGreaterThan(0);
      // The dataset guard is what stops a second `astro:page-load` binding a
      // second listener and firing two toasts per click.
      for (let i = 0; i < count; i++) {
        await expect(links.nth(i)).toHaveAttribute('data-mailto-inited', 'true');
      }
    }
  });

  test('a mailto click fires exactly one toast, not one per bound listener', async ({ page }) => {
    await page.goto('/support');
    await waitForBehaviour(page);

    // Count how many times the class is re-added by watching the timer: a
    // doubly-bound listener calls showToast twice, which is invisible by class
    // alone. Counting `writeText` calls is the observable proxy.
    await page.evaluate(() => {
      const w = window as unknown as { __writes: number };
      w.__writes = 0;
      const original = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = (text: string) => {
        w.__writes += 1;
        return original(text);
      };
    });

    await page.locator('a[href^="mailto:"]').first().click();
    await expect(page.locator('.toast-msg')).toHaveClass(/is-visible/);
    expect(await page.evaluate(() => (window as unknown as { __writes: number }).__writes)).toBe(1);
  });
});
