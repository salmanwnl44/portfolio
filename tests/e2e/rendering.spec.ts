import { test, expect, isLocal } from '../fixtures';
import { solidPng } from '../png';

/**
 * Image box geometry: aspect-ratio distortion and layout shift.
 *
 * `src/styles/global.css` contains no `height: auto` and no `aspect-ratio`
 * anywhere, which lets two distinct things go wrong with an `<img>`:
 *
 *   A. the element has `width`/`height` content attributes. Those map to
 *      presentational hints for the CSS `width` and `height` properties. An
 *      author rule of `width: 100%` overrides the width hint but leaves the
 *      height hint standing, so the box becomes (container width x attribute
 *      height) and the picture is stretched. This is `.figure img`, and it is
 *      real: measured below.
 *
 *   B. the element has no `width`/`height` attributes at all, so nothing
 *      reserves its box before the bytes arrive. This is `.banner img`. Also
 *      real -- but it does *not* produce measurable CLS, for the reason
 *      recorded in that describe block. Both results are in docs/testing.md.
 *
 * Nothing is fixed here: src/styles/** is outside this change's ownership.
 */

const EPSILON = 0.01; // 1% of the aspect ratio

test.describe('figure images keep their aspect ratio', () => {
  /**
   * `/blog-ipc-closure-bug` carries `assets/blog/yavin-welcome.jpg`, intrinsic
   * 800x411 (ratio 0.5138), declared `width="800" height="411"`.
   *
   * Measured on Chromium:
   *   1280px viewport -> rendered 664.0 x 411.0, ratio 0.6190 (+20.5%)
   *     390px viewport -> rendered 350.0 x 411.0, ratio 1.1743 (+128.5%)
   * `getComputedStyle` reports `width: 664px; height: 411px` -- the width
   * follows the container per `width: 100%`, the height is the content
   * attribute. `aspect-ratio` computes to `auto 800 / 411`, which has no
   * effect because both axes are already definite.
   *
   * The fix is `height: auto` on `.figure img`, in the stylesheet.
   */
  const POST = '/blog-ipc-closure-bug';

  for (const viewport of [
    { width: 1280, height: 900, label: 'desktop 1280', measured: '664x411, +20.5% taller' },
    { width: 390, height: 844, label: 'mobile 390', measured: '350x411, +128.5% taller' },
  ]) {
    test(`${viewport.label}: rendered ratio matches the intrinsic ratio`, async ({ page }) => {
      // KNOWN BROKEN (${viewport.measured}). `test.fail()` records the defect
      // without a red run, and turns red the moment `.figure img` gains
      // `height: auto`.
      test.fail();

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
          `${m.natural} (ratio ${m.intrinsicRatio.toFixed(4)}); computed ${m.computed}`,
      ).toBeLessThan(EPSILON);
    });
  }

  test('diagnosis: the height presentational hint is what pins the box', async ({ page }) => {
    // This one passes. It is the diagnosis rather than the complaint: the
    // computed height equals the `height` *attribute* in CSS pixels while the
    // computed width follows the container. That mechanism is why `height:
    // auto` is the fix, and why nothing about the image files is at fault.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(POST);

    const img = page.locator('.figure img').first();
    await img.scrollIntoViewIfNeeded();

    const m = await img.evaluate((node) => {
      const el = node as HTMLImageElement;
      const cs = getComputedStyle(el);
      return {
        attrHeight: Number(el.getAttribute('height')),
        computedHeight: parseFloat(cs.height),
        computedWidth: parseFloat(cs.width),
        parentWidth: el.parentElement!.getBoundingClientRect().width,
      };
    });

    expect(m.computedHeight, 'height is pinned to the content attribute').toBeCloseTo(
      m.attrHeight,
      0,
    );
    expect(m.computedWidth, 'width follows the container, per `width: 100%`').toBeCloseTo(
      m.parentWidth,
      0,
    );
  });

  test('census: how many figures are affected, and by how much', async ({ page }) => {
    // The scale of the defect on record, rather than inferred from one
    // example. Asserts only that the census is non-empty; the numbers are the
    // output.
    const posts = [
      '/blog-introducing-yavin',
      '/blog-yavin-stack',
      '/blog-ipc-closure-bug',
      '/blog-multi-provider-mcp',
      '/blog-sandboxing-test-runs',
    ];
    const report: unknown[] = [];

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
        ...(await imgs.evaluateAll((nodes, p) =>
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
            };
          }),
        path)),
      );
    }

    test.info().annotations.push({ type: 'figure-census', description: JSON.stringify(report) });
    // eslint-disable-next-line no-console
    console.log('FIGURE CENSUS ' + JSON.stringify(report));
    expect(report.length, 'there are figure images to measure').toBeGreaterThan(0);
  });
});

test.describe('repo banner images reserve their box', () => {
  /**
   * `.banner img` on `/projects` (7 of them) and `/` (4) has `loading="lazy"`,
   * no `width`/`height` and no `aspect-ratio`, with `.banner { width: 300px }`
   * and `.banner img { width: 100% }`.
   *
   * The missing reservation is real and is asserted deterministically below:
   * the placeholder box is 300x24 (the `alt` text's line box) and grows to
   * 300x150 when the image lands -- an unreserved 126px jump.
   *
   * Whether that jump *scores* as cumulative layout shift is load-timing
   * dependent, which is why the gate here is not a CLS threshold. Measured on
   * this branch with a deterministic 1280x640 stand-in served from memory, at
   * 0ms/120ms/400ms simulated latency and 1280px/390px viewports: 0.0000 on
   * 14 idle runs, then 0.0032 and 0.1564 once the suite was running in
   * parallel and the machine was loaded. Chromium's lazy-load lookahead
   * usually fetches these images while they are still below the fold, so the
   * growth lands off-screen and scores nothing -- but not reliably.
   *
   * `aspect-ratio: 2 / 1` is the right fix: GitHub's OG cards are 1280x640,
   * and `width: 100%` + `aspect-ratio: 2/1` at 300px wide computes to exactly
   * the 150px the loaded image settles at, so it reserves the correct box and
   * changes nothing once loaded.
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

  test('nothing reserves the banner box: no attributes, no aspect-ratio', async ({ page }) => {
    // The defect itself, stated as the two facts that cause it. Deterministic:
    // it reads attributes and computed style, not timing.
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
      expect(box.hasAttrs, 'no width/height attributes on .banner img').toBe(false);
      expect(box.aspectRatio, 'no aspect-ratio reserved in CSS').toBe('auto');
    }
  });

  test('measurement: the box grows by ~126px when the image arrives', async ({ page }) => {
    // Deterministic because the two states are two separate loads, not a race:
    // first with the request aborted (the suite's default policy), then with
    // the stand-in served.
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.goto('/projects');
    const placeholder = await page
      .locator('.banner img')
      .first()
      .evaluate((n) => n.getBoundingClientRect().height);

    await serveBanners(page);
    await page.goto('/projects');
    const loaded = page.locator('.banner img').first();
    await expect.poll(() => loaded.evaluate((n) => (n as HTMLImageElement).complete)).toBe(true);
    const after = await loaded.evaluate((n) => ({
      width: n.getBoundingClientRect().width,
      height: n.getBoundingClientRect().height,
    }));

    test.info().annotations.push({
      type: 'banner-growth',
      description: JSON.stringify({ placeholderHeight: placeholder, ...after }),
    });

    // 1280x640 at 300px wide settles at 150px tall; the alt-text placeholder
    // is ~24px, so the unreserved jump is ~126px.
    expect(after.height / after.width, 'the loaded box is 2:1').toBeCloseTo(0.5, 2);
    expect(after.height - placeholder, 'the box is not reserved, so it grows').toBeGreaterThan(100);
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

  /**
   * Measuring CLS "organically" -- load the page, scroll through it, read the
   * number -- gives a value that depends entirely on when the bytes arrive
   * relative to the scroll position. Measured across runs on this branch:
   * 0.0000 (fourteen idle runs), then 0.0032, 0.0518, 0.0996 and 0.1564 once
   * the suite was running in parallel. Chromium's lazy-load lookahead usually
   * fetches these images while they are still below the fold, so the growth
   * lands off-screen and scores nothing -- but not reliably. A gate on a
   * number like that is a coin toss, not a test.
   *
   * These two tests pin the case that *is* reproducible, and which is the
   * actual user-visible failure: the response is delayed past the point where
   * the reader has already scrolled the banner into view, so the growth
   * necessarily shifts content the viewport can see. Measured four times each:
   *
   *   390px  -> CLS 0.1792 every time  (above the 0.1 "good" threshold)
   *   1280px -> CLS 0.0000 every time
   *
   * The split is the layout. At 390px `.banner { width: 100% }` stacks the
   * image above the card's text, so growing it pushes everything below down.
   * At 1280px the banner is a 300px column beside text that is already taller
   * than 150px, so the growth is absorbed inside the card and moves nothing.
   */
  for (const { width, shifts } of [
    { width: 390, shifts: true },
    { width: 1280, shifts: false },
  ]) {
    test(`layout shift at ${width}px when a banner loads while it is on screen`, async ({
      page,
    }) => {
      // At 390px this is a KNOWN BROKEN case and goes green the moment
      // `.banner img` reserves its box. At 1280px it is a passing regression
      // guard: the number is already zero and must stay there.
      if (shifts) test.fail();

      // Long enough that the scroll below always lands first.
      await serveBanners(page, 2_500);
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript(OBSERVE_CLS);
      await page.goto('/projects');

      // Put the first banner near the top of the viewport, so everything
      // below it is on screen when it grows.
      const banner = page.locator('.banner img').first();
      await banner.evaluate((n) =>
        n.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior }),
      );

      await expect
        .poll(() => banner.evaluate((n) => (n as HTMLImageElement).complete), { timeout: 15_000 })
        .toBe(true);

      const result = await readCls(page);
      test.info().annotations.push({ type: 'cls-deterministic', description: JSON.stringify(result) });
      // eslint-disable-next-line no-console
      console.log(`CLS (banner on screen) /projects @${width}px ` + JSON.stringify(result));

      expect(
        result.cls,
        `shifts: ${JSON.stringify(result.shifts)} -- the banner grew while on screen`,
      ).toBeLessThan(0.1);
    });
  }

  test('measurement: organic CLS while scrolling /projects', async ({ page }) => {
    // Logged, not gated. See the test above for why there is no threshold
    // here: the organic number is load-timing dependent and ranges from
    // 0.0000 to 0.1564 on an unchanged tree.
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
