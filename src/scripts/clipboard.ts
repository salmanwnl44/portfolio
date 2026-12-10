/**
 * Copy-to-clipboard buttons, the toast, and mailto link handling.
 *
 * Needed on the home, resume and support pages (v1 loaded it everywhere).
 * Behaviour is v1's, including the toast text, the 3s dismiss, the 2s label
 * restore and the 1.4s `is-copied` class.
 */
import { onPageLoad } from './shared';

interface ToastElement extends HTMLElement {
  _timer?: number;
}

function showToast(text: string): void {
  let toast = document.querySelector<ToastElement>('.toast-msg');
  if (!toast) {
    toast = document.createElement('div') as ToastElement;
    toast.className = 'toast-msg';
    toast.innerHTML = '<span class="toast-dot"></span><span class="toast-text"></span>';
    document.body.appendChild(toast);
  }
  const textEl = toast.querySelector<HTMLElement>('.toast-text');
  if (textEl) textEl.textContent = text;
  toast.classList.add('is-visible');
  window.clearTimeout(toast._timer);
  toast._timer = window.setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 3000);
}

function initCopyButtons(): void {
  document.querySelectorAll<HTMLElement>('[data-copy]').forEach((btn) => {
    if (btn.dataset.copyInited) return;
    btn.dataset.copyInited = 'true';

    const label = btn.querySelector<HTMLElement>('[data-copy-label]');
    const original = label ? label.textContent : '';

    btn.addEventListener('click', () => {
      const value = btn.getAttribute('data-copy') ?? '';

      const done = (ok: boolean): void => {
        if (label) {
          label.textContent = ok ? 'copied to clipboard' : value;
          window.setTimeout(() => { label.textContent = original; }, 2000);
        } else {
          btn.classList.add('is-copied');
          window.setTimeout(() => { btn.classList.remove('is-copied'); }, 1400);
        }
        if (ok) showToast('Email copied');
      };

      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(value).then(() => done(true), () => done(false));
      } else {
        done(false);
      }
    });
  });
}

/** v1 copies the address to the clipboard as well as following the link,
 *  because a missing mail client otherwise leaves the user with nothing. */
function initMailtoLinks(): void {
  document.querySelectorAll<HTMLAnchorElement>('a[href^="mailto:"]').forEach((mailLink) => {
    if (mailLink.dataset.mailtoInited) return;
    mailLink.dataset.mailtoInited = 'true';

    mailLink.addEventListener('click', () => {
      const href = mailLink.getAttribute('href') ?? '';
      const email = href.replace(/^mailto:/i, '');
      if (navigator.clipboard?.writeText && email) {
        navigator.clipboard
          .writeText(email)
          .then(() => { showToast('Email copied'); })
          .catch(() => {});
      } else {
        showToast('Email copied');
      }
      window.location.href = href;
    });
  });
}

onPageLoad(() => {
  initCopyButtons();
  initMailtoLinks();
});
