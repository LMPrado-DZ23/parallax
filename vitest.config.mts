import { defineConfig } from 'vitest/config'

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify('test'),
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    maxWorkers: 4,
    // The MCP tests spawn servers and wait on real timers; the default 5 s is
    // too tight when the whole suite runs in parallel.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
})
