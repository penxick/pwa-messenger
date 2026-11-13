import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';

// Reuse the existing tests against an already-built dist, including real lazy chunks.
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: 'http://127.0.0.1:5180' },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 5180 --strictPort',
    url: 'http://127.0.0.1:5180', reuseExistingServer: false,
  },
});
