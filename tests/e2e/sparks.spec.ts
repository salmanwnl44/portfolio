import { test, expect, waitForBehaviour } from '../fixtures';

/**
 * `src/scripts/sparks.ts`: the click particle burst. Site-wide in v1, so
 * site-wide here.
 *
 * The particle physics are not asserted -- a canvas of red streaks has no
 * stable observable surface and pixel-comparing it would be a flake machine.
 * What is asserted is the contract the rest of the page depends on: one canvas
 * element, appended to `<body>`, created lazily on the first primary
 * pointer-down, never duplicated, and sized to the viewport x DPR.
 */

const CANVAS = 'canvas.blood-sparks-canvas';

test.describe('click sparks', () => {
  test('a primary pointer-down appends the canvas to the body', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    // Lazy: nothing is in the DOM until the first click.
    await expect(page.locator(CANVAS)).toHaveCount(0);

    await page.mouse.click(400, 300);

    const canvas = page.locator(CANVAS);
    await expect(canvas).toHaveCount(1);
    expect(
      await canvas.evaluate((node) => node.parentElement?.tagName),
      'the canvas is a direct child of <body>',
    ).toBe('BODY');
  });

  test('repeated clicks reuse the one canvas', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);

    for (const [x, y] of [
      [120, 140],
      [300, 220],
      [500, 400],
    ]) {
      await page.mouse.click(x, y);
    }
    await expect(page.locator(CANVAS)).toHaveCount(1);
  });

  test('the canvas backing store matches viewport x devicePixelRatio', async ({ page }) => {
    // The v1 bug this guards: `ctx.scale(dpr, dpr)` multiplies the existing
    // transform, so after N resizes the burst was drawn at dpr^N and drifted
    // away from the cursor. `setTransform` replaces it. The observable proof
    // is that after two resizes the transform is still exactly [dpr, dpr].
    await page.goto('/');
    await waitForBehaviour(page);
    await page.mouse.click(200, 200);
    await expect(page.locator(CANVAS)).toHaveCount(1);

    await page.setViewportSize({ width: 900, height: 700 });
    await page.setViewportSize({ width: 1100, height: 800 });

    const state = await page.locator(CANVAS).evaluate((node) => {
      const el = node as HTMLCanvasElement;
      const ctx = el.getContext('2d')!;
      const m = ctx.getTransform();
      return {
        width: el.width,
        height: el.height,
        dpr: window.devicePixelRatio || 1,
        inner: { w: window.innerWidth, h: window.innerHeight },
        scaleX: m.a,
        scaleY: m.d,
      };
    });

    expect(state.width).toBe(Math.round(state.inner.w * state.dpr));
    expect(state.height).toBe(Math.round(state.inner.h * state.dpr));
    expect(state.scaleX, 'transform did not compound across resizes').toBeCloseTo(state.dpr, 5);
    expect(state.scaleY, 'transform did not compound across resizes').toBeCloseTo(state.dpr, 5);
  });

  test('a secondary (right) pointer-down creates nothing', async ({ page }) => {
    await page.goto('/');
    await waitForBehaviour(page);
    await page.mouse.move(400, 300);
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'right' });
    await expect(page.locator(CANVAS)).toHaveCount(0);
  });

  test('sparks work on an inner page and a blog post too', async ({ page }) => {
    for (const path of ['/support', '/blog-yavin-stack']) {
      await page.goto(path);
      await waitForBehaviour(page);
      await expect(page.locator(CANVAS)).toHaveCount(0);
      await page.mouse.click(350, 250);
      await expect(page.locator(CANVAS)).toHaveCount(1);
    }
  });
});
