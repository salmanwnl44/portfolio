import AxeBuilder from '@axe-core/playwright';
import { test, expect, waitForBehaviour } from '../fixtures';
import { A11Y_SAMPLE } from '../routes';

/**
 * Accessibility.
 *
 * axe-core runs over a sample of 8 routes rather than all 18 -- one per
 * template, plus the new 404 and one of the 11 posts. The justification is in
 * tests/routes.ts next to `A11Y_SAMPLE`: the 11 posts share a single
 * `PostLayout`, so scanning all of them re-scans one template against
 * different prose. The hand-written structural assertions below run across the
 * same sample, and the route sweep in routes.spec.ts already enforces one
 * `<h1>` on all 18.
 *
 * Tags: WCAG 2.0/2.1 A and AA.
 *
 * `prefers-reduced-motion: reduce` for the scans, deliberately: the scroll
 * reveal leaves below-the-fold elements at `opacity: 0`, and axe skips
 * elements it considers invisible, so a motion-enabled scan would quietly not
 * check most of the page. Under reduced motion `reveal.ts` returns early and
 * the whole document is visible to the scanner.
 *
 * The suite separates a *gate* from *recorded debt*. The gate is every WCAG
 * A/AA rule except the one the design system still fails, and it must stay at
 * zero. That one rule gets a `test.fail()` test, which keeps the real node
 * counts in the report, keeps them from being forgotten, and goes red the
 * moment it is fixed. Measured counts are in docs/testing.md.
 *
 * It was three. `link-in-text-block` and `nested-interactive` were fixed and
 * have been folded back into the gate, so the gate now enforces them on every
 * route in the sample rather than counting them. `color-contrast` is the one
 * left, and it is not a mechanical fix: it is a design-token decision about
 * `--text-dim` and `--text-faintest` that changes how the site looks.
 */

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Failing today, each with its own recorded test below. */
const KNOWN_DEBT = ['color-contrast'];

interface Violation {
  id: string;
  impact: string | null | undefined;
  help: string;
  nodes: Array<{ target: unknown; failure: string | undefined }>;
}

function summarise(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): Violation[] {
  return violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => ({ target: n.target, failure: n.failureSummary })),
  }));
}

test.describe('axe-core gate', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const path of A11Y_SAMPLE) {
    test(`${path} has no WCAG A/AA violations outside the recorded debt`, async ({ page }) => {
      await page.goto(path);
      await waitForBehaviour(page);

      const results = await new AxeBuilder({ page })
        .withTags(WCAG_TAGS)
        .disableRules(KNOWN_DEBT)
        .analyze();

      // The full node list in the failure message, not a count: a bare
      // "3 violations" is useless in CI output.
      expect(JSON.stringify(summarise(results.violations), null, 2)).toBe('[]');
    });
  }
});

test.describe('axe-core recorded debt', () => {
  test.use({ reducedMotion: 'reduce' });

  /**
   * Measured node counts across the sample, Chromium, reduced motion:
   *   color-contrast       /  23 | /projects  4 | /blog 44 | /resume  4
   *                        /analytics 12 | /support 4 | /blog-yavin-stack 11
   *                        /404 4
   *
   * The four nodes shared by every inner page, /404 included, are the chrome:
   * `.back-link` at #666666 on #0b0d0e (3.39:1) and the three footer spans at
   * #333333 on #0b0d0e (1.54:1). The 404 page introduces none of its own.
   *
   * Fixed and now gated, kept here because the before-numbers are the reason
   * the fixes matter:
   *   nested-interactive   /  1 node  (.avatar-wrap held role=button around
   *                        the QR <button>)
   *   link-in-text-block   /blog-yavin-stack  6 nodes  (.link at 1.75:1
   *                        against body text, no underline)
   */
  for (const rule of KNOWN_DEBT) {
    test(`${rule}: no violations anywhere in the sample`, async ({ page }) => {
      // KNOWN BROKEN. Goes red when the rule is fixed, which is the signal to
      // delete this test and fold the rule back into the gate above.
      test.fail();

      const census: Record<string, Violation[]> = {};
      let total = 0;

      for (const path of A11Y_SAMPLE) {
        await page.goto(path);
        await waitForBehaviour(page);
        const results = await new AxeBuilder({ page })
          .withTags(WCAG_TAGS)
          .withRules([rule])
          .analyze();
        if (results.violations.length) {
          census[path] = summarise(results.violations);
          total += results.violations.reduce((n, v) => n + v.nodes.length, 0);
        }
      }

      test.info().annotations.push({
        type: `axe-${rule}`,
        description: JSON.stringify(census, null, 2),
      });
      // eslint-disable-next-line no-console
      console.log(
        `AXE DEBT ${rule}: ${total} nodes across ` +
          JSON.stringify(
            Object.fromEntries(
              Object.entries(census).map(([p, vs]) => [
                p,
                vs.reduce((n, v) => n + v.nodes.length, 0),
              ]),
            ),
          ),
      );

      expect(total, `${rule} failing nodes across the sample`).toBe(0);
    });
  }
});

test.describe('structural accessibility', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const path of A11Y_SAMPLE) {
    test(`${path} headings, images, buttons and landmarks`, async ({ page }) => {
      await page.goto(path);
      await waitForBehaviour(page);

      // One h1.
      await expect(page.locator('h1')).toHaveCount(1);

      // No skipped heading levels. A jump from h1 to h3 is invisible on screen
      // and makes the document unnavigable by heading.
      const levels = await page
        .locator('h1, h2, h3, h4, h5, h6')
        .evaluateAll((nodes) => nodes.map((n) => Number(n.tagName[1])));
      expect(levels[0], 'the first heading is the h1').toBe(1);
      for (let i = 1; i < levels.length; i++) {
        expect(
          levels[i] - levels[i - 1],
          `heading ${i} (h${levels[i]}) follows h${levels[i - 1]} without skipping a level`,
        ).toBeLessThanOrEqual(1);
      }

      // Every image has an alt attribute. `alt=""` is correct for the
      // decorative skill icons, so presence is the assertion, not emptiness.
      const imgsWithoutAlt = await page
        .locator('img:not([alt])')
        .evaluateAll((nodes) => nodes.map((n) => (n as HTMLImageElement).getAttribute('src')));
      expect(imgsWithoutAlt, 'images without an alt attribute').toEqual([]);

      // Every button has an accessible name.
      const namelessButtons = await page
        .locator('button, [role="button"]')
        .evaluateAll((nodes) =>
          nodes
            .filter((n) => {
              const label = n.getAttribute('aria-label')?.trim();
              const text = (n.textContent ?? '').trim();
              const labelledBy = n.getAttribute('aria-labelledby')?.trim();
              const title = n.getAttribute('title')?.trim();
              return !label && !text && !labelledBy && !title;
            })
            .map((n) => n.outerHTML.slice(0, 120)),
        );
      expect(namelessButtons, 'buttons with no accessible name').toEqual([]);

      // Every link has discernible text.
      const namelessLinks = await page.locator('a[href]').evaluateAll((nodes) =>
        nodes
          .filter((n) => {
            const text = (n.textContent ?? '').trim();
            const label = n.getAttribute('aria-label')?.trim();
            const imgAlt = n.querySelector('img')?.getAttribute('alt')?.trim();
            return !text && !label && !imgAlt;
          })
          .map((n) => (n as HTMLAnchorElement).href),
      );
      expect(namelessLinks, 'links with no discernible text').toEqual([]);

      // Landmarks, by role rather than by tag: a blog post has a second
      // `<footer class="article-foot">` inside its `<article>`, which is valid
      // and is *not* a `contentinfo` landmark because it is scoped to
      // sectioning content. Counting `<footer>` tags would flag it wrongly.
      await expect(page.getByRole('navigation')).toHaveCount(1);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expect(page.locator('footer.footer')).toHaveCount(1);

      // The skip link is the first tab stop and points at the main landmark.
      const skip = page.locator('a.skip-link');
      await expect(skip).toHaveAttribute('href', '#main');
      await page.keyboard.press('Tab');
      await expect(skip).toBeFocused();
    });
  }

  test('the avatar widget is operable and labelled', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    // The role sits on the inner flip control, not on `.avatar-wrap`, so that
    // the `button` role has no focusable descendant -- the QR <button> is its
    // sibling. That is the `nested-interactive` fix, and this is the guard on
    // it: the role must be here and must *not* be back on the wrapper.
    const wrap = page.locator('[data-avatar]');
    const flip = page.locator('[data-avatar-flip]');

    await expect(flip).toHaveCount(1);
    await expect(wrap).not.toHaveAttribute('role', 'button');
    await expect(flip).toHaveAttribute('role', 'button');
    await expect(flip).toHaveAttribute('tabindex', '0');
    await expect(flip).toHaveAttribute('aria-label', /.+/);

    // Nothing focusable inside the thing carrying the button role.
    expect(
      await flip.locator('a[href], button, input, select, textarea, [tabindex]').count(),
      'focusable descendants of the role=button element',
    ).toBe(0);

    await flip.focus();
    await page.keyboard.press('Enter');
    await expect(flip).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Enter');
    await expect(flip).toHaveAttribute('aria-expanded', 'false');
  });

  test('the QR toggle is keyboard-operable and relabels itself', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    const toggle = page.locator('[data-qr-toggle]');
    await toggle.focus();
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-avatar]')).toHaveClass(/show-qr/);
    await expect(toggle).toHaveAttribute('aria-label', 'Hide QR code');
  });

  test('the experience accordions expose their state to assistive technology', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    const toggles = page.locator('[data-exp-toggle]');
    const count = await toggles.count();
    for (let i = 0; i < count; i++) {
      await expect(toggles.nth(i)).toHaveAttribute('aria-expanded', /^(true|false)$/);
    }
  });

  test('the embedded resume PDF has an accessible name', async ({ page }) => {
    // The resume embeds its PDF in an `<object class="pdf-frame">`, not an
    // `<iframe>`. An unnamed embed is announced as "embedded object" and is the
    // one a11y defect a PDF embed reliably introduces.
    await page.goto('/resume');

    const embeds = page.locator('object, iframe, embed');
    const count = await embeds.count();
    expect(count, 'the resume embeds the PDF').toBeGreaterThan(0);

    const unnamed = await embeds.evaluateAll((nodes) =>
      nodes
        .filter(
          (n) => !n.getAttribute('aria-label')?.trim() && !n.getAttribute('title')?.trim(),
        )
        .map((n) => n.outerHTML.slice(0, 120)),
    );
    expect(unnamed, 'embeds with no accessible name').toEqual([]);
  });

  test('the whole home page is reachable by keyboard without a trap', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    // Walk forward through every focusable element and confirm focus always
    // moves to a *different element*. A focus trap -- a custom widget that
    // swallows Tab -- shows up as the same node focused twice in a row.
    //
    // Element identity, not a CSS-selector string: the hero's social row is
    // eight icon-only `<a class="btn icon-btn">` siblings with no text
    // content, so any descriptive identifier is identical for adjacent
    // elements and a naive comparison reports a trap that is not there.
    await page.evaluate(() => {
      (window as unknown as { __last: Element | null }).__last = null;
    });

    let steps = 0;
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      const state = await page.evaluate(() => {
        const w = window as unknown as { __last: Element | null };
        const el = document.activeElement;
        const left = !el || el === document.body;
        const stuck = !left && el === w.__last;
        w.__last = left ? null : el;
        return {
          left,
          stuck,
          where: el ? `${el.tagName}.${el.className}` : 'BODY',
        };
      });
      if (state.left) break; // focus left the document
      expect(state.stuck, `focus did not move past ${state.where} at step ${i}`).toBe(false);
      steps += 1;
    }

    expect(steps, 'a meaningful number of focusable elements were reached').toBeGreaterThan(10);
  });
});
