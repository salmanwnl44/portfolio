import { test, expect } from '../fixtures';
import { ALL_ROUTES } from '../routes';

/**
 * The footer IST clock and the copyright year.
 *
 * `src/scripts/clock.ts` is the one behaviour loaded on all 17 pages, so it is
 * also the proof that `BaseLayout`'s site-wide script bundle reaches every
 * route. The server-rendered placeholder is the literal `--:--:-- IST`, which
 * makes "the script never ran" trivially distinguishable from "the script ran
 * and produced a time".
 *
 * Deliberately *not* asserted: that the rendered time equals the real IST wall
 * clock. The CI runner's timezone is arbitrary, and `istParts()` derives IST
 * from the local offset -- pinning the expected value would mean reimplementing
 * the conversion in the test and asserting it against itself. What is asserted
 * is the shape, that it advances, and (in one test, with the clock frozen at a
 * known instant) the exact conversion.
 */

const HHMMSS_IST = /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d IST$/;
const HHMMSS_12 = /^(0[1-9]|1[0-2]):[0-5]\d:[0-5]\d (AM|PM)$/;

test.describe('footer clock', () => {
  for (const route of ALL_ROUTES) {
    test(`${route.path} replaces the clock placeholder and fills the year`, async ({ page }) => {
      await page.goto(route.path);

      const clock = page.locator('[data-clock-24]');
      await expect(clock).toHaveCount(1);
      // The placeholder must go: this is the "did JS run at all" assertion.
      await expect(clock).not.toHaveText('--:--:-- IST');
      await expect(clock).toHaveText(HHMMSS_IST);

      const year = page.locator('[data-year]');
      await expect(year).toHaveCount(1);
      // Pre-filled at build time *and* refreshed by the script, so a plausible
      // four-digit year is the honest assertion. 2026 is the build year of the
      // tree this suite was written against; the lower bound catches `NaN`,
      // `undefined` and `1970`.
      await expect(year).toHaveText(/^\d{4}$/);
      const value = Number(await year.innerText());
      expect(value).toBeGreaterThanOrEqual(2026);
    });
  }

  test('the clock ticks once a second', async ({ page }) => {
    await page.goto('/');
    const clock = page.locator('[data-clock-24]');
    await expect(clock).toHaveText(HHMMSS_IST);

    const first = await clock.innerText();
    // Two seconds of slack: the interval is 1000ms and a single tick can land
    // either side of a second boundary.
    await expect(clock).not.toHaveText(first, { timeout: 4_000 });
  });

  test('the home page also renders the 12-hour clock', async ({ page }) => {
    await page.goto('/');
    const clock12 = page.locator('[data-clock-12]');
    await expect(clock12).toHaveCount(1);
    await expect(clock12).not.toHaveText('--:--:--');
    await expect(clock12).toHaveText(HHMMSS_12);
  });

  test('IST is UTC+5:30 regardless of the machine timezone', async ({ page }) => {
    // 2026-06-15T09:12:34Z is 14:42:34 IST. `setFixedTime`, not `install`:
    // `install` also freezes the timer queue, which would stop the
    // `setTimeout` fallback inside `onPageLoad` and change what is being
    // tested. `setFixedTime` only pins `Date`.
    await page.clock.setFixedTime(new Date('2026-06-15T09:12:34Z'));
    await page.goto('/');

    await expect(page.locator('[data-clock-24]')).toHaveText('14:42:34 IST');
    await expect(page.locator('[data-clock-12]')).toHaveText('02:42:34 PM');
    await expect(page.locator('[data-year]')).toHaveText('2026');
  });

  test('midnight IST renders as 00:xx 24-hour and 12:xx AM 12-hour', async ({ page }) => {
    // 18:35:05Z == 00:05:05 IST the next day: the `h % 12 === 0 ? 12` branch
    // and the AM/PM boundary, which an off-by-one in `pad`/`%` would break.
    await page.clock.setFixedTime(new Date('2026-06-15T18:35:05Z'));
    await page.goto('/');

    await expect(page.locator('[data-clock-24]')).toHaveText('00:05:05 IST');
    await expect(page.locator('[data-clock-12]')).toHaveText('12:05:05 AM');
  });
});
