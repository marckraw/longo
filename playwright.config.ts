import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // One app at a time: each test starts its own copy with its own data folder.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: 'test-results',
});
