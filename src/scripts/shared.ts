/**
 * Helpers shared by the behaviour modules.
 *
 * v1 ran every behaviour from one 35 KB `main.js` loaded on all 17 pages,
 * re-running them through a hand-rolled SPA router. These modules keep v1's
 * logic but are imported only by the pages that need them, and re-initialise
 * on Astro's view-transition lifecycle instead.
 */

export const GITHUB_USER = 'salmanwnl44';

/** Checked at init time rather than module-evaluation time, so a change to the
 *  OS setting is picked up on the next navigation. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function pad(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

/** v1's lazy network trigger, unchanged: fire `fn` once the element is within
 *  250px of the viewport, or immediately if IntersectionObserver is missing. */
export function whenVisible(el: Element | null, fn: () => void): void {
  if (!el) return;
  if (!('IntersectionObserver' in window)) {
    fn();
    return;
  }
  const obs = new IntersectionObserver(
    (entries) => {
      if (!entries[0].isIntersecting) return;
      obs.disconnect();
      fn();
    },
    { rootMargin: '250px' },
  );
  obs.observe(el);
}

/**
 * Run `init` for the current page, now and after every view transition.
 *
 * `astro:page-load` fires on the initial load as well as after each
 * client-side navigation, so one listener covers both. The `DOMContentLoaded`
 * fallback only matters if the router is ever removed from BaseLayout.
 *
 * Every `init` must be idempotent: v1 guarded with `dataset` flags
 * (`data-flip-inited` and friends) and that is preserved, because a
 * transition can re-run an init over DOM that survived the swap.
 */
export function onPageLoad(init: () => void): void {
  let done = false;
  const run = (): void => {
    done = true;
    init();
  };

  document.addEventListener('astro:page-load', run);

  // Fallback for a page rendered without the view-transitions router: if
  // `astro:page-load` has not fired by the time the DOM is ready, run once.
  // Deferred by a macrotask so the router's own initial dispatch wins when it
  // is present, rather than both firing.
  const fallback = (): void => {
    if (!done) run();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(fallback, 0));
  } else {
    setTimeout(fallback, 0);
  }
}
