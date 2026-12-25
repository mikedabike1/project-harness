import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAdapter } from './adapters/index.js';
import { handleApiRequest } from './api.js';
import { closeAllClaudeSseStreams } from './claude/routes.js';
import { ClaudeSessionManager } from './claude/session-manager.js';
import { DB_PATH, HOST, PORT, PUBLIC_DIR, SOURCE_OF_TRUTH } from './config.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, url) {
  let reqPath = decodeURIComponent(url.pathname);
  if (reqPath === '/') reqPath = '/index.html';

  const resolved = path.normalize(path.join(PUBLIC_DIR, reqPath));
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (!path.extname(reqPath)) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

export function createAppServer({
  source = SOURCE_OF_TRUTH,
  dbPath = DB_PATH,
  adapter: customAdapter = null,
  claude = {},
} = {}) {
  const adapter = customAdapter ?? createAdapter({ source, dbPath });
  const claudeManager =
    claude === false
      ? null
      : new ClaudeSessionManager({
          db: adapter.db ?? null,
          ...claude,
        });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (url.pathname.startsWith('/api/')) {
      await handleApiRequest(req, res, url, adapter, claudeManager);
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url);
      return;
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
  });

  server.on('close', () => {
    closeAllClaudeSseStreams();
    claudeManager?.shutdown();
    void adapter.close();
  });

  return { server, adapter, db: adapter.db ?? null, claudeManager };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const { server, adapter } = createAppServer({ source: SOURCE_OF_TRUTH, dbPath: DB_PATH });
  server.listen(PORT, HOST, () => {
    const meta = adapter.getMetadata();
    console.log(`Project Harness listening on http://${HOST}:${PORT}`);
    console.log(`Source of truth: ${meta.label} (${meta.type})`);
    if (meta.database) console.log(`SQLite database: ${meta.database}`);
    if (meta.baseUrl) console.log(`Remote endpoint: ${meta.baseUrl}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
