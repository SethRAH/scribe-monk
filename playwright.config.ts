import { defineConfig, devices } from '@playwright/test';

// Browser smoke tests against the production build, served by `vite preview`
// under the same base path as GitHub Pages.
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/scribe-monk/`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/scribe-monk/`,
    reuseExistingServer: !process.env.CI,
    env: { BASE_PATH: '/scribe-monk/' },
  },
});
