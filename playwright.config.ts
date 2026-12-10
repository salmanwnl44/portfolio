import { defineConfig, devices } from '@playwright/test';

/**
 * The suite runs against the *built* output served by `astro preview`, never
 * `astro dev`.
 *
 * `output: 'static'` + `build.format: 'file'` + `trailingSlash: 'never'` means
 * every route is a flat `.html` file and the real production URLs
 * (`/projects`, not `/projects.html`) only exist because Vercel's `cleanUrls`
 * rewrites them. `astro dev` resolves routes from the filesystem router and so
 * answers URL shapes the built site does not have; preview serves `dist/`.
 *
 * Measured: Astro's preview server already resolves extensionless requests to
 * the matching `.html` file, so `/projects`, `/projects.html` and `/` all
 * return 200 and no `.html` suffix is needed anywhere in the tests. See
 * docs/testing.md.
 */

const PORT = Number(process.env.PREVIEW_PORT ?? 4321);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  // Behaviour here is timer- and observer-driven, not fast-path; a generous
  // per-test budget costs nothing when tests pass.
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  // Artefacts live under tests/ rather than at the repo root: the root
  // .gitignore belongs to the toolchain change that created it, and keeping
  // everything this suite generates inside its own directory means one
  // tests/.gitignore covers it.
  outputDir: './tests/.playwright/results',
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: './tests/.playwright/report' }],
    ...(process.env.CI ? [['github'] as const] : []),
  ],

  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    // The clipboard behaviours (`[data-copy]`, `mailto:` links) call
    // `navigator.clipboard.writeText`, which rejects without a grant even on
    // localhost. Chromium-only permission names, hence the single project.
    permissions: ['clipboard-read', 'clipboard-write'],
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: {
    // Build every run: a stale `dist/` is the one failure mode that would make
    // this suite lie about the current tree.
    // `--host 127.0.0.1` is load-bearing on Windows: `astro preview` otherwise
    // binds to `localhost`, which resolves to `::1` first, and the readiness
    // probe against 127.0.0.1 then times out against a server that is up.
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ASTRO_TELEMETRY_DISABLED: '1' },
  },
});
