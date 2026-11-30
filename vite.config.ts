import { defineConfig } from 'vitest/config';
import { execSync } from 'node:child_process';

// Commit the build came from, shown in the page so a stale cached copy on the
// iPad (GitHub Pages caches index.html ~10 min; home-screen apps longer) is visible.
function buildId(): string {
  try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'dev'; }
}

// Relative base so the build works under any GitHub Pages sub-path (/<repo>/).
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(buildId()) },
  test: { environment: 'node' },
});
