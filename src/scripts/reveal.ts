/**
 * Scroll-reveal for section blocks.
 *
 * v1's stagger (60ms per element, capped at 5 steps) and observer options are
 * unchanged. The selector list is v1's plus `.article-head`: v1's list named
 * nothing a blog post contains, so the animation never once ran on any of the
 * 11 posts -- see docs/testing.md, finding 2. Skipped entirely under
 * `prefers-reduced-motion`, as in v1 -- note that elements then never gain
 * `is-visible`, which the stylesheet accounts for.
 */
import { onPageLoad, prefersReducedMotion } from './shared';

const TARGETS =
  '.hero-top, .hero-bio, .hero-cards, .social-row, .section-title, .marquee, .boxed, .project, .card, .page-head, .article-head';

onPageLoad(() => {
  if (prefersReducedMotion() || !('IntersectionObserver' in window)) return;

  const targets = document.querySelectorAll<HTMLElement>(TARGETS);

  targets.forEach((el, i) => {
    if (el.classList.contains('reveal')) return;
    el.classList.add('reveal');
    el.style.transitionDelay = Math.min(i % 5, 4) * 60 + 'ms';
  });

  const revealObs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        revealObs.unobserve(entry.target);
      });
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.05 },
  );

  targets.forEach((el) => { revealObs.observe(el); });
});
