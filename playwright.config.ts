import { defineConfig } from '@playwright/test'

const appURL = process.env.APP_URL
const baseURL = appURL || 'http://127.0.0.1:5861/'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: {
    browserName: 'chromium',
    channel: process.env.CI ? undefined : 'chrome',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    locale: 'ru-RU',
    baseURL,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 30_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
  },
  webServer: appURL
    ? undefined
    : {
        command: 'npm run preview -- --port 5861 --host 127.0.0.1 --strictPort',
        url: baseURL,
        timeout: 120_000,
      },
})
