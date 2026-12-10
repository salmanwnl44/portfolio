/**
 * Live GitHub stat tiles and language bars (analytics page).
 *
 * v1's rendering and selectors unchanged. The two api.github.com requests are
 * unauthenticated, so they are rate-limited per IP and the tiles visibly
 * repaint when they land; PR 8 moves this to build time and keeps the fetched
 * values as the committed fallback.
 */
import { GITHUB_USER, onPageLoad, whenVisible } from './shared';

interface GitHubUser {
  public_repos: number;
  followers: number;
  created_at?: string;
}

interface GitHubRepo {
  name: string;
  fork: boolean;
  language: string | null;
  stargazers_count?: number;
  pushed_at?: string;
  html_url: string;
}

interface BarRow {
  label: string;
  value: number;
}

function setStat(key: string, value: string | null | undefined): void {
  document.querySelectorAll<HTMLElement>('[data-gh="' + key + '"]').forEach((el) => {
    if (value !== null && value !== undefined) el.textContent = value;
  });
}

function renderBars(rows: BarRow[], mount: HTMLElement | null): void {
  if (!mount) return;
  mount.textContent = '';
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0) || 1;

  rows.forEach((row) => {
    // divs, not spans: block display by default, so the fill can never be
    // collapsed by an inline display rule.
    const wrap = document.createElement('div');
    wrap.className = 'bar-row';

    const name = document.createElement('div');
    name.className = 'bar-name';
    name.textContent = row.label;

    const track = document.createElement('div');
    track.className = 'bar-track';

    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    fill.style.width = Math.max(4, (row.value / max) * 100) + '%';
    fill.style.height = '100%';
    fill.style.background = 'linear-gradient(90deg, var(--cal-2), var(--cal-4))';
    track.appendChild(fill);

    const val = document.createElement('div');
    val.className = 'bar-val';
    val.textContent = String(row.value);

    wrap.appendChild(name);
    wrap.appendChild(track);
    wrap.appendChild(val);
    mount.appendChild(wrap);
  });
}

function loadGitHub(): void {
  if (!document.querySelector('[data-gh]')) return;

  fetch('https://api.github.com/users/' + GITHUB_USER)
    .then((res) => (res.ok ? (res.json() as Promise<GitHubUser>) : null))
    .then((user) => {
      if (!user) return;
      setStat('repos', String(user.public_repos));
      setStat('followers', String(user.followers));
      if (user.created_at) setStat('since', user.created_at.slice(0, 4));
    })
    .catch(() => {});

  fetch('https://api.github.com/users/' + GITHUB_USER + '/repos?per_page=100&sort=pushed')
    .then((res) => (res.ok ? (res.json() as Promise<GitHubRepo[]>) : null))
    .then((repos) => {
      if (!Array.isArray(repos)) return;

      const own = repos.filter((r) => !r.fork);
      const counts: Record<string, number> = {};
      let stars = 0;

      own.forEach((repo) => {
        stars += repo.stargazers_count || 0;
        if (repo.language) counts[repo.language] = (counts[repo.language] || 0) + 1;
      });

      setStat('stars', String(stars));
      setStat('own', String(own.length));

      const sorted = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
      setStat('langs', sorted.slice(0, 3).join(' · '));

      renderBars(
        sorted.slice(0, 6).map((k) => ({ label: k, value: counts[k] })),
        document.querySelector<HTMLElement>('[data-lang-bars]'),
      );

      const recent = own.slice(0, 6).map((r) => ({
        name: r.name,
        pushed: r.pushed_at,
        url: r.html_url,
        lang: r.language,
      }));

      const mount = document.querySelector<HTMLElement>('[data-recent-repos]');
      if (mount && recent.length) {
        mount.textContent = '';
        recent.forEach((r) => {
          const a = document.createElement('a');
          a.className = 'card';
          a.href = r.url;
          a.target = '_blank';
          a.rel = 'noopener';
          a.style.display = 'block';

          const h3 = document.createElement('h3');
          h3.textContent = r.name;
          const p = document.createElement('p');
          p.textContent = (r.lang ? r.lang + ' · ' : '') + 'updated ' + (r.pushed || '').slice(0, 10);

          a.appendChild(h3);
          a.appendChild(p);
          mount.appendChild(a);
        });
      }
    })
    .catch(() => {});
}

onPageLoad(() => {
  const anchor =
    document.querySelector('[data-gh]') ??
    (document.querySelector('[data-lang-bars]') ? document.body : null);
  whenVisible(anchor, loadGitHub);
});
