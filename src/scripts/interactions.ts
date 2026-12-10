/**
 * Home-page interactions: marquee duplication, avatar flip, QR toggle and the
 * experience expand/collapse.
 *
 * All v1 logic, unchanged in behaviour. The `dataset` guards are v1's and are
 * load-bearing here: a view transition can re-run `init` over DOM that
 * survived the swap, and without them the marquee would clone its track twice
 * and listeners would stack.
 */
import { onPageLoad } from './shared';

function initMarquee(): void {
  document.querySelectorAll<HTMLElement>('[data-marquee] [data-track]').forEach((track) => {
    if (track.dataset.cloned) return;
    track.dataset.cloned = 'true';
    const clone = track.cloneNode(true) as HTMLElement;
    // The duplicate exists only so the marquee can scroll seamlessly; it says
    // nothing new. v1 set aria-hidden on `clone`, but only the clone's
    // *children* are moved into the track and the clone itself is discarded,
    // so the attribute went with it and a screen reader read the skills twice.
    // The children are non-focusable spans, so hiding them individually is
    // safe -- aria-hidden on a focusable element would be its own violation.
    Array.from(clone.children).forEach((child) => {
      child.setAttribute('aria-hidden', 'true');
      track.appendChild(child);
    });
  });
}

function initAvatarFlip(): void {
  document.querySelectorAll<HTMLElement>('[data-avatar]').forEach((wrap) => {
    if (wrap.dataset.flipInited) return;
    wrap.dataset.flipInited = 'true';

    // The state classes stay on the wrapper, which every stylesheet selector
    // keys off, but `role="button"` and so `aria-expanded` now live on the
    // inner flip control -- see Hero.astro and docs/testing.md, finding 6.
    // Falling back to the wrapper keeps this working on any markup that still
    // carries the role on `[data-avatar]` itself.
    const control = wrap.querySelector<HTMLElement>('[data-avatar-flip]') ?? wrap;

    const toggleFlip = (): void => {
      if (wrap.classList.contains('show-qr')) {
        wrap.classList.remove('show-qr');
        return;
      }
      const flipped = wrap.classList.toggle('is-flipped');
      control.setAttribute('aria-expanded', flipped ? 'true' : 'false');
    };

    wrap.addEventListener('click', (e) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-qr-toggle]') || target?.closest('.qr-face')) return;
      toggleFlip();
    });

    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        if ((e.target as Element | null)?.closest('[data-qr-toggle]')) return;
        e.preventDefault();
        toggleFlip();
      }
    });
  });
}

function initQrToggle(): void {
  document.querySelectorAll<HTMLElement>('[data-qr-toggle]').forEach((btn) => {
    if (btn.dataset.qrInited) return;
    btn.dataset.qrInited = 'true';
    const wrap = btn.closest<HTMLElement>('[data-avatar]');
    if (!wrap) return;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const shown = wrap.classList.toggle('show-qr');
      btn.setAttribute('aria-label', shown ? 'Hide QR code' : 'Show QR code');
    });
  });

  document.querySelectorAll<HTMLElement>('.qr-face').forEach((face) => {
    if (face.dataset.closeInited) return;
    face.dataset.closeInited = 'true';
    face.addEventListener('click', (e) => {
      e.stopPropagation();
      face.closest<HTMLElement>('[data-avatar]')?.classList.remove('show-qr');
    });
  });
}

function initExperienceToggle(): void {
  document.querySelectorAll<HTMLElement>('[data-exp-toggle]').forEach((btn) => {
    if (btn.dataset.expInited) return;
    btn.dataset.expInited = 'true';
    const item = btn.closest<HTMLElement>('[data-exp]');
    if (!item) return;
    btn.addEventListener('click', () => {
      const open = item.getAttribute('data-open') === 'true';
      item.setAttribute('data-open', open ? 'false' : 'true');
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
  });
}

onPageLoad(() => {
  initMarquee();
  initAvatarFlip();
  initQrToggle();
  initExperienceToggle();
});
