import { defineConfig, webkit } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 2,
  use: { baseURL: 'http://127.0.0.1:4173', viewport: { width: 1024, height: 768 }, hasTouch: true },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: { executablePath: process.env.CHROMIUM_PATH },
      },
    },
    {
      name: 'webkit',
      use: { browserName: 'webkit', launchOptions: { executablePath: webkit.executablePath() } },
    },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/',
  },
})
