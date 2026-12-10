import { test, expect, isLocal } from '../fixtures';
import { solidPng } from '../png';

/**
 * Image box geometry. Two distinct things can go wrong with an `<img>`, and
 * this file guards one of each. Both were defects when these tests were
 * written; both were fixed upstream while this branch was in flight, and each
 * fix is a single CSS declaration that is easy to lose again. So every test
 * here is now a regression guard, with the measured cost of losing the
 * declaration recorded beside it -- which is the point of having measured it.
 *
 *   A. the element *has* `width`/`height` content attributes. Those map to
 *      presentational hints for the CSS `width` and `height` properties. An
 *      author rule of `width: 100%` overrides the width hint but leaves the
 *      height hint standing, so the box becomes (container width x attribute
 *      height) and the picture is stretched. This is `.figure img`, now held
 *      correct by `height: auto`.
 *
 *   B. the element has *no* `width`/`height` attributes, so nothing in the
 *      markup reserves its box and the page reflows when the bytes land. This
 *      is `.banner img`, now held correct by `aspect-ratio: 2 / 1`.
 *
 * Full before/after numbers in docs/testing.md.
 */

const EPSILON = 0.01; // 1% of the aspect ratio

test.describe('figure images keep their aspect ratio', () => {
  /**
   * `/blog-ipc-closure-bug` carries `yavin-welcome.jpg`, served through
   * `Figure.astro` and `astro:assets` and declared `width="800" height="411"`.
   *
   * What this guards, measured on the tree before `.figure img { height: auto }`
   * landed:
   *   1280px viewport -> rendered 664x411 instead of 664x341: +20.5% too tall
   *     390px viewport -> rendered 350x411: +128.5%, taller than it is wide
   * `getComputedStyle` showed `width: 664px; height: 411px` -- the width
   * following the container per `width: 100%`, the height straight from the
   * content attribute, and the UA's `aspect-ratio` hint powerless because both
   * axes were already definite.
   *
   * Every figure declared 800 wide was stretched ~20.5%, since the factor is
   * (declared width / rendered width); the one declared 1154x834 was +73.8%.
   * The attributes themselves are correct and must stay -- they are what
   * reserves the box before the image decodes -- so `height: auto` is the only
   * fix, and these tests exist because removing it would silently restretch
   * every figure in every post.
   */
  const POST = '/blog-ipc-closure-bug';

  for (const viewport of [
    { width: 1280, height: 900, label: 'desktop 1280', wasRendered: '664x411, +20.5% taller' },
    { width: 390, height: 844, label: 'mobile 390', wasRendered: '350x411, +128.5% taller' },
  ]) {
    test(`${viewport.label}: rendered ratio matches the intrinsic ratio`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(POST);

      const img = page.locator('.figure img').first();
      await expect(img).toHaveCount(1);
      // `loading="lazy"`, so it has to be scrolled to before it decodes.
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() => img.evaluate((n) => (n as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);

      const m = await img.evaluate((node) => {
        const el = node as HTMLImageElement;
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          natural: `${el.naturalWidth}x${el.naturalHeight}`,
          rendered: `${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`,
          computed: `width: ${cs.width}; height: ${cs.height}; aspect-ratio: ${cs.aspectRatio}`,
          attributes: `${el.getAttribute('width')}x${el.getAttribute('height')}`,
          intrinsicRatio: el.naturalHeight / el.naturalWidth,
          renderedRatio: rect.height / rect.width,
        };
      });

      // Attached so the report carries the real numbers, not just a verdict.
      test.info().annotations.push({ type: 'measurement', description: JSON.stringify(m) });

      expect(
        Math.abs(m.renderedRatio - m.intrinsicRatio),
        `rendered ${m.rendered} (ratio ${m.renderedRatio.toFixed(4)}) vs intrinsic ` +
          `${m.natural} (ratio ${m.intrinsicRatio.toFixed(4)}); computed ${m.computed}. ` +
          `Before \`height: auto\` this rendered ${viewport.wasRendered}.`,
      ).toBeLessThan(EPSILON);
    });
  }

  test('the height attribute is still emitted, and no longer pins the box', async ({ page }) => {
    // Both halves of the mechanism, because the fix had to keep one and break
    // the other. The `width`/`height` attributes must stay -- they are what
    // reserves the box before the image decodes, and dropping them would trade
    // stretching for layout shift. What must *not* hold any more is the
    // computed height equalling the attribute: that is the presentational hint
    // winning, which was the defect.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(POST);

    const img = page.locator('.figure img').first();
    await expect(img).toHaveAttribute('width', /^\d+$/);
    await expect(img).toHaveAttribute('height', /^\d+$/);
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((n) => (n as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    const m = await img.evaluate((node) => {
      const el = node as HTMLImageElement;
      const cs = getComputedStyle(el);
      // `.closest('figure')`, not `parentElement`: `Figure.astro` wraps the
      // `<img>` in a `<picture style="display: contents">`, which has no box
      // of its own, so the containing block is the `<figure>`.
      const container = el.closest('figure')!;
      return {
        attrHeight: Number(el.getAttribute('height')),
        computedHeight: parseFloat(cs.height),
        computedWidth: parseFloat(cs.width),
        containerWidth: container.getBoundingClientRect().width,
        cssHeight: cs.height,
      };
    });

    expect(m.computedWidth, 'width still follows the container, per `width: 100%`').toBeCloseTo(
      m.containerWidth,
      0,
    );
    // The attribute says 411 for an image that is really 341 tall at this
    // width. If the height hint were winning again, these would be equal.
    expect(
      Math.abs(m.computedHeight - m.attrHeight),
      `computed height ${m.cssHeight} must not be pinned to the height attribute ` +
        `(${m.attrHeight}px); if it is, \`height: auto\` has been lost from \`.figure img\``,
    ).toBeGreaterThan(1);
  });

  test('census: every figure on the site keeps its ratio', async ({ page }) => {
    // The scale of what is being guarded, rather than one example. Before the
    // fix this printed +20.5% to +20.8% for everything declared 800 wide and
    // +73.8% for the 1154x834 screenshot. It now prints ~0.0% throughout, and
    // asserts it.
    const posts = [
      '/blog-introducing-yavin',
      '/blog-yavin-stack',
      '/blog-ipc-closure-bug',
      '/blog-multi-provider-mcp',
      '/blog-sandboxing-test-runs',
    ];
    const report: { post: string; stretchedBy: string; offBy: number }[] = [];

    await page.setViewportSize({ width: 1280, height: 900 });
    for (const path of posts) {
      await page.goto(path);
      const imgs = page.locator('.figure img');
      const count = await imgs.count();
      for (let i = 0; i < count; i++) await imgs.nth(i).scrollIntoViewIfNeeded();
      if (count) {
        await expect
          .poll(() =>
            imgs.evaluateAll((nodes) =>
              nodes.every((n) => (n as HTMLImageElement).naturalWidth > 0),
            ),
          )
          .toBe(true);
      }
      report.push(
        ...(await imgs.evaluateAll(
          (nodes, p) =>
            nodes.map((node) => {
              const el = node as HTMLImageElement;
              const rect = el.getBoundingClientRect();
              const intrinsic = el.naturalHeight / el.naturalWidth;
              const rendered = rect.height / rect.width;
              return {
                post: p,
                src: el.getAttribute('src'),
                intrinsic: `${el.naturalWidth}x${el.naturalHeight}`,
                rendered: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
                stretchedBy: `${(((rendered - intrinsic) / intrinsic) * 100).toFixed(1)}%`,
                offBy: Math.abs(rendered - intrinsic),
              };
            }),
          path,
        )),
      );
    }

    test.info().annotations.push({ type: 'figure-census', description: JSON.stringify(report) });
    // eslint-disable-next-line no-console
    console.log('FIGURE CENSUS ' + JSON.stringify(report));

    expect(report.length, 'the census must not silently find nothing').toBeGreaterThan(5);
    expect(
      report.filter((r) => r.offBy >= EPSILON).map((r) => `${r.post} ${r.stretchedBy}`),
      'every figure must render at its intrinsic ratio',
    ).toEqual([]);
  });
});

test.describe('repo banner images reserve their box', () => {
  /**
   * The 11 GitHub repo-preview images (7 on `/projects`, 4 on `/`) have
   * `loading="lazy"` and no `width`/`height` attributes, so nothing in the
   * markup reserves their space. `.banner img { aspect-ratio: 2 / 1 }` in
   * global.css does it instead, which is correct for GitHub's 1280x640 OG
   * cards: at `.banner`'s 300px that computes to exactly the 150px the loaded
   * image settles at.
   *
   * These tests are a regression guard on that one CSS line, and they are
   * worth the ~15s because the line is easy to lose and the cost of losing it
   * is measured, not theoretical. Against the same tree with the declaration
   * removed:
   *
   *   placeholder box   300x24 (the `alt` text's line box), jumping to 300x150
   *                     when the image lands -- an unreserved 126px
   *   CLS, image arriving while the banner is on screen
   *                     390px  -> 0.1792, reproduced 7/7 runs
   *                     1280px -> 0.0000, reproduced 7/7 runs
   *   CLS, organic (load, scroll, read)
   *                     0.0000 on fourteen idle runs, then 0.0032, 0.0518,
   *                     0.0996 and 0.1564 under parallel load
   *
   * With the declaration in place all four of those numbers are 0.
   *
   * The 390/1280 split is the layout, not luck: at 390px `.banner { width:
   * 100% }` stacks the image above the card's text, so growth pushes
   * everything below it down; at 1280px the banner is a 300px column beside
   * text already taller than 150px, so growth is absorbed inside the card.
   * That is why the guard has to run at a mobile width -- a desktop-only
   * measurement would have reported no problem either way.
   */
  const OG_PNG = solidPng(1280, 640);

  /** Serve a deterministic 1280x640 stand-in for GitHub's OG endpoint. */
  async function serveBanners(
    page: import('@playwright/test').Page,
    delayMs = 0,
  ): Promise<void> {
    await page.unroute('**/*');
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (url.startsWith('https://opengraph.githubassets.com/')) {
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        return route.fulfill({ status: 200, contentType: 'image/png', body: OG_PNG });
      }
      if (isLocal(url)) return route.continue();
      return route.abort();
    });
  }

  test('the box is reserved in CSS, since the markup does not reserve it', async ({ page }) => {
    // Deterministic: it reads attributes and computed style, not timing.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/projects');

    const boxes = await page.locator('.banner img').evaluateAll((nodes) =>
      nodes.map((n) => ({
        hasAttrs: n.hasAttribute('width') || n.hasAttribute('height'),
        aspectRatio: getComputedStyle(n).aspectRatio,
        placeholder: `${Math.round(n.getBoundingClientRect().width)}x${Math.round(
          n.getBoundingClientRect().height,
        )}`,
      })),
    );

    expect(boxes.length, 'there are banner images to measure').toBeGreaterThanOrEqual(7);
    test.info().annotations.push({ type: 'banner-boxes', description: JSON.stringify(boxes) });

    for (const box of boxes) {
      // Still no attributes -- the images are third-party URLs whose size the
      // build cannot know, which is exactly why the CSS has to do it.
      expect(box.hasAttrs, 'no width/height attributes on .banner img').toBe(false);
      expect(box.aspectRatio, 'the 2:1 ratio is declared in CSS').toBe('2 / 1');
      expect(box.placeholder, 'the box is 300x150 before the image arrives').toBe('300x150');
    }
  });

  test('the box does not move when the image arrives', async ({ page }) => {
    // Two separate loads rather than a race: first with the request aborted
    // (the suite's default network policy), then with the stand-in served. If
    // the reservation is right, the box is identical in both.
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.goto('/projects');
    const placeholder = await page
      .locator('.banner img')
      .first()
      .evaluate((n) => {
        const r = n.getBoundingClientRect();
        return { width: r.width, height: r.height };
      });

    await serveBanners(page);
    await page.goto('/projects');
    const loaded = page.locator('.banner img').first();
    await expect.poll(() => loaded.evaluate((n) => (n as HTMLImageElement).complete)).toBe(true);
    const after = await loaded.evaluate((n) => {
      const r = n.getBoundingClientRect();
      return { width: r.width, height: r.height };
    });

    test.info().annotations.push({
      type: 'banner-box',
      description: JSON.stringify({ placeholder, after }),
    });

    expect(after.height / after.width, 'the loaded box is 2:1').toBeCloseTo(0.5, 2);
    expect(
      Math.abs(after.height - placeholder.height),
      'the reserved box already matches the loaded box',
    ).toBeLessThan(1);
  });

  const OBSERVE_CLS = (): void => {
    const w = window as unknown as { __cls: number; __shifts: number[] };
    w.__cls = 0;
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (shift.hadRecentInput) continue;
        w.__cls += shift.value;
        w.__shifts.push(Number(shift.value.toFixed(4)));
      }
    }).observe({ type: 'layout-shift', buffered: true });
  };

  async function readCls(
    page: import('@playwright/test').Page,
  ): Promise<{ cls: number; shifts: number[] }> {
    return page.evaluate(() => {
      const w = window as unknown as { __cls: number; __shifts: number[] };
      return { cls: Number(w.__cls.toFixed(4)), shifts: w.__shifts };
    });
  }

  for (const width of [390, 1280]) {
    test(`no layout shift at ${width}px when a banner loads while it is on screen`, async ({
      page,
    }) => {
      // The deterministic case, and the one the reservation exists for: the
      // response is delayed past the point where the reader has already
      // scrolled the banner into view, so an unreserved box would necessarily
      // shift content the viewport can see. Without `aspect-ratio` this
      // measured 0.1792 at 390px, 7/7 runs.
      await serveBanners(page, 2_500);
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript(OBSERVE_CLS);
      await page.goto('/projects');

      // Put the first banner near the top of the viewport, so everything
      // below it is on screen when the image lands.
      const banner = page.locator('.banner img').first();
      await banner.evaluate((n) =>
        n.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior }),
      );

      await expect
        .poll(() => banner.evaluate((n) => (n as HTMLImageElement).complete), { timeout: 15_000 })
        .toBe(true);

      const result = await readCls(page);
      test.info().annotations.push({
        type: 'cls-deterministic',
        description: JSON.stringify(result),
      });
      // eslint-disable-next-line no-console
      console.log(`CLS (banner on screen) /projects @${width}px ` + JSON.stringify(result));

      expect(result.cls, `shifts: ${JSON.stringify(result.shifts)}`).toBeLessThan(0.1);
    });
  }

  test('measurement: organic CLS while scrolling /projects', async ({ page }) => {
    // Logged, not gated. The organic number is load-timing dependent -- on the
    // tree before the `aspect-ratio` fix it ranged 0.0000 to 0.1564 without
    // any code changing -- so a threshold on it would be a coin toss. The
    // deterministic tests above are the gate; this exists so the number is on
    // the record of every run.
    await serveBanners(page, 120);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(OBSERVE_CLS);
    await page.goto('/projects');

    const pageHeight = await page.evaluate(() => document.body.scrollHeight);
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      await page.evaluate((y) => window.scrollTo(0, y), (pageHeight / steps) * i);
      await page.waitForTimeout(200);
    }
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            Array.from(document.querySelectorAll('.banner img')).every(
              (n) => (n as HTMLImageElement).complete,
            ),
          ),
        { timeout: 15_000 },
      )
      .toBe(true);

    const result = await readCls(page);
    test.info().annotations.push({ type: 'cls-organic', description: JSON.stringify(result) });
    // eslint-disable-next-line no-console
    console.log('CLS (organic) /projects @390px ' + JSON.stringify(result));

    expect(result.cls, 'CLS is a finite, non-negative number').toBeGreaterThanOrEqual(0);
  });
});
