import { defineConfig } from 'vitest/config';

// Relative base so the build works under any GitHub Pages sub-path (/<repo>/).
export default defineConfig({
  base: './',
  test: { environment: 'node' },
});
