import { fileURLToPath } from 'node:url';

import { configDefaults } from 'vitest/config';
import { defineConfig } from 'vite-plus/test/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src/client', import.meta.url)) } },
  test: {
    setupFiles: ['test/setup/animation-cancellation.ts'],
    pool: 'threads',
    maxWorkers: 2,
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx', 'src/recorder/**/*.test.ts'],
    // why: `--changed` (pull request runs) follows the module graph, so a file a test only reads from disk or spawns would
    // select no test; changing one of these files reruns the whole suite instead.
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      'bin/**',
      'docs/formats/**',
      'examples/auth-signed-header/**',
      'examples/config/**',
      'examples/malleable/**',
      'index.html',
      'public/assets/brand/**',
      'sample/**',
      'src/capture/injected-recorder.ts',
    ],
    coverage: { reporter: ['text', 'json-summary'] },
  },
});
