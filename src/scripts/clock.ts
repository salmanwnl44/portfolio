/**
 * Live IST clock and copyright year.
 *
 * Present on every page: the footer carries `[data-clock-24]` and
 * `[data-year]`; the home hero adds `[data-clock-12]`.
 *
 * Changed from v1: the node lists are re-queried on each page load (a view
 * transition replaces the footer), and the interval is created once and
 * reused, where v1's router would have stacked a new one per navigation.
 */
import { pad, onPageLoad } from './shared';

interface IstParts {
  h: number;
  m: number;
  s: number;
  y: number;
}

function istParts(): IstParts {
  // Asia/Kolkata is UTC+5:30, no DST.
  const now = new Date();
  const ist = new Date(now.getTime() + (now.getTimezoneOffset() + 330) * 60000);
  return { h: ist.getHours(), m: ist.getMinutes(), s: ist.getSeconds(), y: ist.getFullYear() };
}

let timer: number | undefined;

function init(): void {
  const clock12 = document.querySelectorAll<HTMLElement>('[data-clock-12]');
  const clock24 = document.querySelectorAll<HTMLElement>('[data-clock-24]');
  const yearEl = document.querySelectorAll<HTMLElement>('[data-year]');

  function tick(): void {
    const t = istParts();
    const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
    const suffix = t.h < 12 ? 'AM' : 'PM';
    const twelve = pad(h12) + ':' + pad(t.m) + ':' + pad(t.s) + ' ' + suffix;
    const twenty = pad(t.h) + ':' + pad(t.m) + ':' + pad(t.s) + ' IST';

    clock12.forEach((el) => { el.textContent = twelve; });
    clock24.forEach((el) => { el.textContent = twenty; });
    yearEl.forEach((el) => { el.textContent = String(t.y); });
  }

  if (!clock12.length && !clock24.length && !yearEl.length) return;

  tick();
  window.clearInterval(timer);
  timer = window.setInterval(tick, 1000);
}

onPageLoad(init);
