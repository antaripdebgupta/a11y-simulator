import { test as base } from '@playwright/test';
import { SERVER_CONFIG } from '../constants';
import { startFixtureServer, type FixtureServer } from '../helpers/server';

export interface ServerWorkerFixtures {
  fixtureServer: FixtureServer;
  altOriginServer: FixtureServer;
}

/**
 * Worker-scoped fixture servers (primary + second-origin) bound to
 * deterministic per-worker ports for parallel safety.
 */
export const serverTest = base.extend<object, ServerWorkerFixtures>({
  fixtureServer: [
    // eslint-disable-next-line no-empty-pattern -- Playwright fixture API requires object destructuring
    async ({}, use, workerInfo) => {
      const port = SERVER_CONFIG.basePort + workerInfo.workerIndex * 2;
      const server = await startFixtureServer(port);
      try {
        await use(server);
      } finally {
        await server.close();
      }
    },
    { scope: 'worker' },
  ],

  altOriginServer: [
    // eslint-disable-next-line no-empty-pattern -- Playwright fixture API requires object destructuring
    async ({}, use, workerInfo) => {
      const port = SERVER_CONFIG.basePort + workerInfo.workerIndex * 2 + 1;
      const server = await startFixtureServer(port, 'localhost');
      try {
        await use(server);
      } finally {
        await server.close();
      }
    },
    { scope: 'worker' },
  ],
});
