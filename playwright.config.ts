import { defineConfig } from '@playwright/test';

// Browser evaluation always gets a dedicated, strict port. It never reuses a
// possibly stale interactive Vite server on 8080.
const port = 8081;
process.env.DEAD_END_EVAL_RUN_ID ??= new Date().toISOString().replace(/[:.]/g, '-');

export default defineConfig({
    testDir: './tests/e2e',
    testMatch: '*.spec.ts',
    workers: 1,
    fullyParallel: false,
    retries: 0,
    timeout: 90_000,
    globalTimeout: process.env.DEAD_END_EVAL_LIVE === '1'
        ? Number(process.env.DEAD_END_EVAL_MAX_DURATION_MS) : 0,
    expect: { timeout: 8_000 },
    reporter: [['list']],
    outputDir: '.dev-output/playwright-artifacts',
    globalTeardown: './tests/e2e/reportTeardown.ts',
    use: {
        baseURL: `http://127.0.0.1:${port}`,
        browserName: 'chromium',
        channel: 'chrome',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    webServer: {
        command: `npm run dev-nolog -- --port ${port} --strictPort`,
        url: `http://127.0.0.1:${port}/?aiNpcPreview=1`,
        reuseExistingServer: false,
        timeout: 30_000,
    },
});
