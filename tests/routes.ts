/**
 * The route inventory, in one place.
 *
 * These are the v1 URLs, which the v2 port must preserve exactly: `cleanUrls`
 * on Vercel plus `build.format: 'file'` in Astro means `/projects` is served
 * from `projects.html`. Any change to this list is a change to the site's
 * public URL surface and should be a deliberate, reviewed act.
 *
 * `title` is the full `<title>` the page must render. It is checked because
 * failing to update `document.title` on navigation is exactly the regression
 * v1's hand-rolled router shipped. v2 serves a fresh document per navigation,
 * which makes it true for free -- the assertion stays because it must never
 * regress again, whichever mechanism is in place.
 */

import { posts } from '../src/data/posts';

export interface Route {
  path: string;
  title: string;
  /** Text of the single `<h1>`, where it is stable enough to assert. */
  h1?: string;
}

export const TOP_LEVEL_ROUTES: Route[] = [
  { path: '/', title: 'Salman Ansari', h1: 'Salman Ansari' },
  { path: '/projects', title: 'Projects — Salman Ansari', h1: '/projects' },
  { path: '/blog', title: 'Blog — Salman Ansari', h1: '/blog' },
  { path: '/resume', title: 'Resume — Salman Ansari', h1: '/resume' },
  { path: '/analytics', title: 'Analytics — Salman Ansari', h1: '/analytics' },
  { path: '/support', title: 'Support — Salman Ansari', h1: '/support' },
];

export const POST_SLUGS = [
  'blog-building-it-myself',
  'blog-connduit-engineering-record',
  'blog-connduit-v0-0-1',
  'blog-connduit-v0-1-0',
  'blog-introducing-yavin',
  'blog-ipc-closure-bug',
  'blog-multi-agent-backend',
  'blog-multi-provider-mcp',
  'blog-sandboxing-test-runs',
  'blog-yavin-architect',
  'blog-yavin-stack',
] as const;

/**
 * Post titles come from the manifest rather than being re-typed here. The
 * assertion that matters for a post is "the rendered page is the one the
 * manifest describes, under the URL v1 published" -- re-typing eleven long
 * titles would only test the typing. The slug list above *is* hard-coded, so a
 * post silently vanishing from the manifest still fails.
 */
export const POST_ROUTES: Route[] = POST_SLUGS.map((slug) => {
  const post = posts.find((p) => p.slug === slug);
  if (!post) throw new Error(`src/data/posts.ts is missing the post "${slug}"`);
  return { path: `/${slug}`, title: post.title, h1: post.titleHtml };
});

/** All 17 v1 routes. The 404 is deliberately not in here: it is new in v2. */
export const ALL_ROUTES: Route[] = [...TOP_LEVEL_ROUTES, ...POST_ROUTES];

/**
 * The a11y sample: 6 routes, not 17.
 *
 * One per distinct *template*, which is what a11y defects live in:
 *   /            index.astro      — the only page with the avatar/QR widget,
 *                                   the marquees, the experience accordions
 *                                   and the contribution grid
 *   /projects    projects.astro   — card grid + external link lists
 *   /blog        blog.astro       — the post-card listing
 *   /resume      resume.astro     — the embedded PDF <iframe>
 *   /analytics   analytics.astro  — live-updating stat tiles + language bars
 *   /support     support.astro    — mailto/anchor card grid
 *   /404         404.astro        — new in v2
 * The 11 posts all render through one PostLayout, so one of them
 * (`/blog-yavin-stack`, the longest and the only one with code blocks and
 * tables) stands in for all 11; scanning the other ten would re-scan the same
 * template with different prose for ~10s of extra CI time.
 */
export const A11Y_SAMPLE: string[] = [
  '/',
  '/projects',
  '/blog',
  '/resume',
  '/analytics',
  '/support',
  '/blog-yavin-stack',
  '/404',
];
