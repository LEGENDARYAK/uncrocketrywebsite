import http from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeBase } from '../src/components/helpers.mjs';
import { PROJECT_ROOT } from './validation.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4',
};

/** Serve only files inside the generated directory; never fall back to an SPA. */
export async function startServer({ directory = path.join(PROJECT_ROOT, 'dist'), basePath = process.env.BASE_PATH || '', host = process.env.HOST || '0.0.0.0', port = Number(process.env.PORT || 4173), quiet = false } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be an integer from 0 to 65535.');
  const root = await realpath(directory);
  const base = normalizeBase(basePath);
  const server = http.createServer(async (request, response) => {
    const headOnly = request.method === 'HEAD';
    function text(status, message, extraHeaders = {}) {
      response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(message), 'X-Content-Type-Options': 'nosniff', ...extraHeaders });
      response.end(headOnly ? undefined : message);
    }
    if (!['GET', 'HEAD'].includes(request.method)) { text(405, 'Method not allowed.', { Allow: 'GET, HEAD' }); return; }
    let requestUrl;
    let pathname;
    try {
      requestUrl = new URL(request.url, 'http://localhost');
      pathname = decodeURIComponent(requestUrl.pathname);
    } catch { text(400, 'Invalid URL.'); return; }
    if (pathname.includes('\0') || pathname.includes('\\')) { text(400, 'Invalid path.'); return; }
    if (base && pathname === base) {
      response.writeHead(301, { Location: `${base}/${requestUrl.search}` }); response.end(); return;
    }
    const inBase = !base || pathname.startsWith(`${base}/`);
    let candidate = inBase ? path.resolve(root, `.${pathname.slice(base.length)}`) : null;
    let statusCode = 200;
    const insideRoot = value => value === root || value.startsWith(`${root}${path.sep}`);
    try {
      if (!candidate || !insideRoot(candidate)) throw Object.assign(new Error('Not found'), { code: 'ENOENT' });
      let info = await stat(candidate);
      if (info.isDirectory()) {
        if (!pathname.endsWith('/')) {
          response.writeHead(301, { Location: `${requestUrl.pathname}/${requestUrl.search}` }); response.end(); return;
        }
        candidate = path.join(candidate, 'index.html');
        info = await stat(candidate);
      }
      if (!info.isFile() || !insideRoot(await realpath(candidate))) throw Object.assign(new Error('Not found'), { code: 'ENOENT' });
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) { text(500, 'Unable to serve this file.'); return; }
      candidate = path.join(root, '404.html');
      statusCode = 404;
    }
    try {
      const info = await stat(candidate);
      response.writeHead(statusCode, {
        'Content-Type': TYPES[path.extname(candidate).toLowerCase()] || 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (headOnly) { response.end(); return; }
      const stream = createReadStream(candidate);
      stream.on('error', () => response.destroy());
      stream.pipe(response);
    } catch { text(404, 'Page not found.'); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  if (!quiet) {
    const displayHost = ['0.0.0.0', '::'].includes(host) ? 'localhost' : host;
    console.log(`Rocketry at UNC: http://${displayHost}:${server.address().port}${base}/`);
  }
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { await startServer(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
