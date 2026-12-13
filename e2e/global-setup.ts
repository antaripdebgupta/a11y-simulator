import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DIST_CHROME_DIR, E2E_TMP_DIR, EXTENSION_PATHS, REPO_ROOT } from './constants';

/**
 * Playwright global setup: builds dist-chrome once per test run (unless
 * E2E_SKIP_BUILD=1) and verifies every expected extension artifact exists.
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_SKIP_BUILD !== '1') {
    execSync('npm run build:chrome', {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
  }

  for (const [label, relPath] of Object.entries(EXTENSION_PATHS)) {
    const abs = path.join(DIST_CHROME_DIR, relPath);
    if (!fs.existsSync(abs)) {
      throw new Error(
        `[e2e globalSetup] Missing built extension artifact (${label}): ${abs}. Run "npm run build:chrome".`
      );
    }
  }

  fs.mkdirSync(E2E_TMP_DIR, { recursive: true });
}
