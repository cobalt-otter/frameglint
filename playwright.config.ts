import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: 90000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4389/frameglint/',
    viewport: { width: 1360, height: 850 },
    browserName: 'chromium',
    acceptDownloads: true,
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4389 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4389/frameglint/',
    reuseExistingServer: false,
  },
})
