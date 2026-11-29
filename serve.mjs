#!/usr/bin/env node
/**
 * 静守 · QuietGuard — zero-dependency offline static server.
 * Serves dist/ over http://127.0.0.1:<port> so that getUserMedia works
 * inside the browser secure-context rules, even without internet access.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(scriptDir, 'dist');
const preferredPort = Number(process.env.PORT) || Number(process.argv[2]) || 4390;
const shouldOpen = !process.argv.includes('--no-open') && process.env.NO_OPEN !== '1';
const MAX_PORT_ATTEMPTS = 12;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('\n[静守] 未找到 dist/index.html。');
  console.error('请先在项目目录运行：npm install && npm run build\n');
  process.exit(1);
}

function resolveFile(requestPath) {
  let pathname;
  try {
    pathname = decodeURIComponent((requestPath || '/').split('?')[0]);
  } catch {
    pathname = '/';
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';

  const relative = pathname.replace(/^\/+/, '');
  const resolved = path.resolve(distDir, relative);
  if (resolved !== distDir && !resolved.startsWith(distDir + path.sep)) {
    return null;
  }

  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return resolved;
  }

  // SPA fallback for extension-less routes.
  if (!path.extname(relative)) {
    return path.join(distDir, 'index.html');
  }
  return null;
}

function openBrowser(url) {
  if (!shouldOpen) return;
  try {
    if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], {
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
      }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
  } catch {
    // Opening a browser is a convenience; the URL is printed below regardless.
  }
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  const filePath = resolveFile(req.url);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 Internal Server Error');
      return;
    }
    const extension = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      // Explicitly allow microphone for this origin in supporting browsers.
      'Permissions-Policy': 'microphone=(self)',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(data);
  });
});

let port = preferredPort;
let attempts = 0;

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE' && attempts < MAX_PORT_ATTEMPTS) {
    attempts += 1;
    port += 1;
    setTimeout(() => server.listen(port, '127.0.0.1'), 50);
    return;
  }
  console.error('[静守] 本地服务启动失败：', error.message);
  process.exit(1);
});

server.on('listening', () => {
  const url = `http://127.0.0.1:${port}/`;
  console.log('');
  console.log('  静守 · QuietGuard 已启动');
  console.log(`  ${url}`);
  console.log('  麦克风可在 localhost 安全上下文中正常使用。');
  console.log('  按 Ctrl+C 结束课堂服务。');
  console.log('');
  openBrowser(url);
});

server.listen(port, '127.0.0.1');

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
