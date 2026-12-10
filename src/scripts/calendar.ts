/**
 * GitHub contribution calendar.
 *
 * Rendered on the home page (`#contributions`) and the analytics page.
 * Cell size, gap, quartile levelling, month labels, the tooltip sweep and the
 * 150ms resize re-trim are all v1's behaviour unchanged.
 *
 * Removed from v1: `loadCommitHeatmap`, 78 lines that were defined and never
 * called. It would have fanned out to 8 repos x up to 3 pages = up to 25
 * additional api.github.com requests, and it shipped to all 17 pages.
 *
 * Still to fix (PR 8): `REAL_GITHUB_GRID` below is a hand-copied snapshot of
 * the profile graph that goes stale on its own, and the live refresh is a
 * runtime fetch that causes a visible repaint. PR 8 moves both to build time.
 */
import { GITHUB_USER, onPageLoad, whenVisible } from './shared';

export interface CalendarDay {
  date: string;
  count: number;
  level: number;
}

interface RenderState {
  days: CalendarDay[];
  total: number;
  label: string;
}

const CELL = 13;
const GAP = 3;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let calGrid: HTMLElement | null = null;
let calMonths: HTMLElement | null = null;
let calTotal: HTMLElement | null = null;
let lastRender: RenderState | null = null;
let calTip: HTMLElement | null = null;

function prettyDate(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return MONTH_NAMES[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
}

/* Tooltip on contribution cells, with a blood-flame sweep left to right. */
function ensureTip(): HTMLElement {
  if (calTip && calTip.isConnected) return calTip;
  calTip = document.createElement('div');
  calTip.className = 'cal-tip';
  calTip.setAttribute('role', 'tooltip');
  calTip.appendChild(document.createElement('span'));
  document.body.appendChild(calTip);
  return calTip;
}

function showTip(cell: HTMLElement): void {
  const text = cell.getAttribute('data-tip');
  if (!text) return;

  const tip = ensureTip();
  if (tip.firstChild) tip.firstChild.textContent = text;

  const box = cell.getBoundingClientRect();
  tip.style.left = box.left + box.width / 2 + 'px';
  tip.style.top = box.top - tip.offsetHeight + 'px';
  tip.classList.add('is-on');

  cell.classList.add('is-hot');
}

function hideTip(cell: Element | null): void {
  if (calTip) calTip.classList.remove('is-on');
  if (cell) cell.classList.remove('is-hot');
}

function bindTips(grid: HTMLElement): void {
  grid.addEventListener('mouseover', (e) => {
    const cell = (e.target as Element | null)?.closest<HTMLElement>('.cal-day[data-tip]');
    if (cell) showTip(cell);
  });
  grid.addEventListener('mouseout', (e) => {
    const cell = (e.target as Element | null)?.closest<HTMLElement>('.cal-day[data-tip]');
    if (cell) hideTip(cell);
  });
  grid.addEventListener('mouseleave', () => {
    hideTip(grid.querySelector('.cal-day.is-hot'));
  });
}

function renderCalendar(days: CalendarDay[], total: number, label: string): void {
  if (!calGrid) return;
  calGrid.style.display = 'grid';
  calGrid.textContent = '';
  if (calMonths) calMonths.textContent = '';

  // Pad the first week so rows line up with weekdays (Sun .. Sat).
  const firstDay = new Date(days[0].date + 'T00:00:00');
  const lead = firstDay.getDay();
  let cells: (CalendarDay | null)[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  cells = cells.concat(days);

  // Draw only as many whole weeks as fit at the natural cell size, counting
  // back from the most recent week. Nothing is squashed and nothing scrolls.
  const scroller = calGrid.parentElement;
  const available = (scroller ? scroller.clientWidth : 0) || 640;
  const step = CELL + GAP;
  const weeksThatFit = Math.max(8, Math.floor((available + GAP) / step));

  let weeks = Math.ceil(cells.length / 7);
  if (weeks > weeksThatFit) {
    cells = cells.slice((weeks - weeksThatFit) * 7);
    weeks = weeksThatFit;
  }

  const monthSpans: { month: number; weeks: number }[] = [];

  for (let i = 0; i < cells.length; i++) {
    const day = cells[i];
    const cell = document.createElement('span');
    cell.className = 'cal-day';
    if (!day) {
      cell.setAttribute('data-empty', '');
    } else {
      cell.setAttribute('data-level', String(day.level || 0));
      cell.setAttribute(
        'data-tip',
        day.count +
          (day.count === 1 ? ' contribution' : ' contributions') +
          ' on ' +
          prettyDate(day.date),
      );
    }
    calGrid.appendChild(cell);

    // Record which month each week column starts in.
    if (day && i % 7 === 0) {
      const m = new Date(day.date + 'T00:00:00').getMonth();
      const last = monthSpans[monthSpans.length - 1];
      if (!last || last.month !== m) monthSpans.push({ month: m, weeks: 1 });
      else last.weeks += 1;
    } else if (day && monthSpans.length === 0) {
      monthSpans.push({ month: new Date(day.date + 'T00:00:00').getMonth(), weeks: 1 });
    }
  }

  calGrid.style.gridTemplateRows = 'repeat(7, ' + CELL + 'px)';
  calGrid.style.width = weeks * step - GAP + 'px';
  calGrid.style.setProperty('--cal-cell', CELL + 'px');

  if (calMonths) {
    calMonths.style.width = weeks * step - GAP + 'px';
    monthSpans.forEach((span) => {
      const el = document.createElement('span');
      el.className = 'cal-month';
      el.style.width = span.weeks * step + 'px';
      el.textContent = MONTH_NAMES[span.month];
      calMonths!.appendChild(el);
    });
  }

  if (!calGrid.hasAttribute('data-tips-bound')) {
    calGrid.setAttribute('data-tips-bound', '');
    bindTips(calGrid);
  }

  lastRender = { days, total, label };

  if (calTotal) {
    calTotal.textContent =
      label || 'This year, I achieved ' + total.toLocaleString() + ' contributions';
  }
}

// Re-trim when the container width changes.
let resizeTimer: number | undefined;
window.addEventListener('resize', () => {
  if (!lastRender) return;
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    if (lastRender) renderCalendar(lastRender.days, lastRender.total, lastRender.label);
  }, 150);
});

// Exactly extracted from the GitHub profile contributions graph (505 contributions).
const REAL_GITHUB_GRID: readonly number[][] = [
  [0,1,0,0,0,0,0],[0,1,1,1,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,1,0],[0,0,0,0,1,0,0],
  [1,0,1,0,1,1,0],[0,1,1,0,1,1,0],[1,1,0,1,0,0,0],[0,0,0,0,0,1,1],[0,0,0,0,1,0,0],
  [0,0,1,0,0,0,0],[0,0,0,0,0,0,0],[1,0,0,0,0,0,0],[0,0,1,0,0,0,0],[0,0,0,0,0,0,0],
  [0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,1,0,0,0,0,0],[0,0,0,0,0,0,0],
  [0,1,1,1,0,0,0],[0,1,0,0,0,0,0],[0,0,0,0,0,1,0],[0,0,1,1,1,0,0],[0,0,0,0,0,1,0],
  [0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,1,0,0,0,0,0],[0,0,0,0,0,0,0],
  [0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,0,0],
  [0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,1,0,1,0,0,0],[1,0,1,0,0,0,0],
  [0,0,0,0,0,0,0],[0,0,0,1,0,0,0],[0,0,0,0,0,0,0],[0,1,1,1,1,0,1],[0,0,0,1,2,0,3],
  [2,1,1,2,1,1,1],[1,1,1,1,1,2,4],[2,1,1,1,1,0,0],[0,0,0,0,0,0,1],[1,1,1,0,0,1,0],
  [0,0,0,0,0,0,0],[1,0,0,0,0,0,0],[1,1,2,1,1,0,0]
] as const;

/**
 * Expand the snapshot grid into dated days, then nudge counts until they sum
 * to the verified 505 total. v1's algorithm, unchanged.
 */
function getRealGitHubContributions(): RenderState {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const currentDow = today.getDay(); // 0..6
  const startDate = new Date(today);
  startDate.setDate(today.getDate() - (52 * 7 + currentDow));

  const days: CalendarDay[] = [];
  const d = new Date(startDate);
  for (let c = 0; c < 53; c++) {
    for (let r = 0; r < 7; r++) {
      if (c === 52 && r > currentDow) break;
      const lvl = REAL_GITHUB_GRID[c]?.[r] || 0;
      let baseCount = 0;
      if (lvl === 4) baseCount = 28;
      else if (lvl === 3) baseCount = 17;
      else if (lvl === 2) baseCount = 9;
      else if (lvl === 1) baseCount = 4;
      days.push({ date: d.toISOString().slice(0, 10), count: baseCount, level: lvl });
      d.setDate(d.getDate() + 1);
    }
  }

  const currentTotal = days.reduce((sum, item) => sum + item.count, 0);
  let diff = 505 - currentTotal;
  let idx = 0;
  // Guard the loop: v1 relied on at least one levelled day existing to make
  // progress, and would spin forever if the grid were ever all zeros.
  let guard = days.length * 64;
  while (diff !== 0 && guard-- > 0) {
    if (days[idx].level > 0) {
      if (diff > 0) {
        days[idx].count++;
        diff--;
      } else if (diff < 0 && days[idx].count > 1) {
        days[idx].count--;
        diff++;
      }
    }
    idx = (idx + 1) % days.length;
  }

  return { days, total: 505, label: '505 contributions in the last year' };
}

interface ContributionsApiResponse {
  contributions?: CalendarDay[];
}

function loadCalendar(): void {
  if (!calGrid) return;

  // Render the verified snapshot immediately so the graph is never empty.
  const realData = getRealGitHubContributions();
  renderCalendar(realData.days, realData.total, realData.label);

  // Upgrade to live data only if it is at least as complete as the snapshot.
  fetch('https://github-contributions-api.jogruber.de/v4/' + GITHUB_USER + '?y=last')
    .then((res) => (res.ok ? (res.json() as Promise<ContributionsApiResponse>) : null))
    .then((data) => {
      if (!data || !Array.isArray(data.contributions) || !data.contributions.length) return;
      const days = data.contributions.slice(-371);
      const total = days.reduce((sum, day) => sum + (day.count || 0), 0);
      if (total >= 505) {
        renderCalendar(days, total, total.toLocaleString() + ' contributions in the last year');
      }
    })
    .catch(() => {});
}

onPageLoad(() => {
  calGrid = document.querySelector<HTMLElement>('[data-cal-grid]');
  calMonths = document.querySelector<HTMLElement>('[data-cal-months]');
  calTotal = document.querySelector<HTMLElement>('[data-cal-total]');
  lastRender = null;
  whenVisible(document.getElementById('contributions'), loadCalendar);
});
