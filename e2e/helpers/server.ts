import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { Socket } from 'node:net';
import { FIXTURE_SITE_DIR, SERVER_CONFIG } from '../constants';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export interface FixtureServer {
  readonly port: number;
  readonly origin: string;
  url(relPath: string): string;
  getHits(): string[];
  resetHits(): void;
  getOpenConnectionCount(): number;
  close(): Promise<void>;
}

/**
 * Starts a local HTTP fixture server serving static files from e2e/site/
 * plus /__hits, /__reset, and a configurable slow endpoint (/crawl/slow.html).
 */
export async function startFixtureServer(
  port: number,
  host: string = SERVER_CONFIG.host
): Promise<FixtureServer> {
  const hits: string[] = [];
  const sockets = new Set<Socket>();
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const reqUrl = new URL(req.url ?? '/', `http://${host}:${port}`);
    const pathname = reqUrl.pathname;

    if (pathname === '/__hits') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ hits }));
      return;
    }

    if (pathname === '/__reset') {
      hits.length = 0;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    hits.push(pathname);

    if (pathname === '/crawl/slow.html') {
      const rawDelay = reqUrl.searchParams.get('delay');
      const delayParam = rawDelay !== null && rawDelay !== '' ? Number(rawDelay) : NaN;
      const delayMs =
        Number.isFinite(delayParam) && delayParam >= 0
          ? delayParam
          : SERVER_CONFIG.defaultSlowDelayMs;

      const timer = setTimeout(() => {
        pendingTimers.delete(timer);
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            '<!doctype html><html lang="en"><head><title>Slow Page</title></head><body><main><h1>Slow Page</h1></main></body></html>'
          );
        }
      }, delayMs);
      pendingTimers.add(timer);
      res.on('close', () => {
        clearTimeout(timer);
        pendingTimers.delete(timer);
      });
      return;
    }

    const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(FIXTURE_SITE_DIR, safeRel === '/' ? 'clean.html' : safeRel);

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    if (!filePath.startsWith(FIXTURE_SITE_DIR) || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Not found: ${pathname}`);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    let body = fs.readFileSync(filePath, 'utf8');

    // Allow fixture HTML to reference the paired second-origin host/port via placeholder
    if (ext === '.html' && body.includes('__ALT_ORIGIN__')) {
      const altOrigin = `http://localhost:${port + 1}`;
      body = body.split('__ALT_ORIGIN__').join(altOrigin);
    }

    res.writeHead(200, { 'Content-Type': contentType });
    res.end(body);
  });

  server.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const origin = `http://${host}:${port}`;

  return {
    port,
    origin,
    url(relPath: string): string {
      const normalized = relPath.startsWith('/') ? relPath : `/${relPath}`;
      return `${origin}${normalized}`;
    },
    getHits(): string[] {
      return [...hits];
    },
    resetHits(): void {
      hits.length = 0;
    },
    getOpenConnectionCount(): number {
      return sockets.size;
    },
    async close(): Promise<void> {
      for (const timer of pendingTimers) {
        clearTimeout(timer);
      }
      pendingTimers.clear();
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
