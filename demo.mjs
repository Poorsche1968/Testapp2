import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('./public/', import.meta.url));
const mime = {
  '.js': 'text/javascript',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv; charset=utf-8',
};
const port = Number(process.env.DEMO_PORT || 4173);
http
  .createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/_preview/produkt') {
      const preview = new URL('../Produktvorschau.html', import.meta.url);
      if (existsSync(preview)) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return createReadStream(preview).pipe(res);
      }
    }
    if (pathname === '/api/config') {
      res.setHeader('Content-Type', 'application/json');
      return res.end('{"demo":true,"standalone":true}');
    }
    const path = resolve(
      root,
      '.' + (pathname === '/' ? '/index.html' : pathname),
    );
    if (
      !path.startsWith(resolve(root) + sep) ||
      !existsSync(path) ||
      !statSync(path).isFile()
    ) {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader(
      'Content-Type',
      mime[extname(path)] || 'application/octet-stream',
    );
    createReadStream(path).pipe(res);
  })
  .listen(port, '127.0.0.1', () =>
    console.log('Zeiterfassung Demo: http://localhost:' + port),
  );
