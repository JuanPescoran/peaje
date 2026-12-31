import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  reporter: 'list',
  use: { ...devices['Desktop Chrome'] },
  projects: [
    { name: 'celular', use: { viewport: { width: 360, height: 740 } } },
    { name: 'computadora', use: { viewport: { width: 1280, height: 800 } } },
  ],
});
