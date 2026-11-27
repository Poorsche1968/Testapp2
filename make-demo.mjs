import {
  mkdirSync,
  readFileSync as read,
  writeFileSync as write,
} from 'node:fs';
import { createHash } from 'node:crypto';

const dir = new URL('./public/', import.meta.url);
const pages = process.argv[2] === '--pages';
const output = new URL(pages ? './docs/' : '../', import.meta.url);
const filename = pages ? 'index.html' : 'Werkraum-Demo.html';
if (pages) mkdirSync(output, { recursive: true });
const asset = (name) => new URL(name, dir);
const str = (name) => read(asset(name), 'utf8');
const png = (name) =>
  'data:image/png;base64,' + read(asset(name)).toString('base64');

const seed = str('sample.js')
  .replace(/^import[\s\S]*?;\r?\n/gm, '')
  .replaceAll('export ', '');
let codes = str('demo-qr.js').replace('export const codes', 'const demoQr');
if (pages) {
  const hostedCodes = {};
  if (process.argv[3]) {
    const base = new URL(process.argv[3]);
    if (
      base.protocol !== 'https:' ||
      base.search ||
      base.hash ||
      !base.pathname.endsWith('/')
    )
      throw Error(
        'Bitte die vollständige HTTPS-Adresse der Pages-Website mit abschließendem Schrägstrich angeben.',
      );
    const { default: qr } = await import('qrcode');
    const { sample } = await import('./public/sample.js');
    for (const vehicle of sample.vehicles) {
      const link = new URL(base);
      link.searchParams.set('v', vehicle.qr);
      hostedCodes[vehicle.id] = await qr.toDataURL(link.href, {
        width: 320,
        margin: 2,
      });
    }
  }
  codes = 'const demoQr = ' + JSON.stringify(hostedCodes) + ';';
}
const look = str('appearance.js').replaceAll('export ', '');
const clock = str('clock.js').replaceAll('export ', '');
const week = str('week.js')
  .replace(/^import[\s\S]*?;\r?\n/gm, '')
  .replaceAll('export ', '');
const app = str('app.js')
  .replace(/^import[\s\S]*?;\r?\n/gm, '')
  .replace(
    /config\s*=\s*await api\(['"]config['"]\)/,
    'config = {standalone:true,demo:true,hosted:' + pages + '}',
  );
const script = [codes, seed, look, clock, week, app]
  .join('\n')
  .replaceAll('/example.png', png('example.png'));
const html = str('index.html')
  .replace(/<link rel="manifest"[^>]*>/, '')
  .replace(
    '<link rel="stylesheet" href="./style.css">',
    '<style>' + str('style.css') + '</style>',
  )
  .replaceAll('./icon-192.png', png('icon-192.png'))
  .replace(
    '<script type="module" src="./app.js"></script>',
    '<script type="module">' + script + '</script>',
  );
write(new URL(filename, output), html);
if (pages) write(new URL('.nojekyll', output), '');

const version = createHash('sha256').update(html).digest('hex').slice(0, 12);
const demoUrl = './' + filename + '?v=' + version;
write(
  new URL('Handy-Vorschau.html', output),
  `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Werkraum · Handy-Vorschau</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#e8edf8;color:#172138;font:16px system-ui,sans-serif;display:grid;min-height:100dvh;place-items:center;padding:20px}
main{display:grid;justify-items:center;gap:11px;width:min(100%,416px)}
header{width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px}
a{color:#284cd6}
iframe{border:8px solid #171f32;border-radius:28px;background:#f4f6fa;width:100%;height:min(790px,calc(100dvh - 63px));box-shadow:0 20px 55px #16213c34}
@media(max-width:520px){body{padding:0}main{width:100%;height:100dvh}header{display:none}iframe{height:100dvh;border:0;border-radius:0}}
</style>
</head>
<body><main>
<header><strong>Werkraum · Handy-Vorschau</strong><a href="${demoUrl}">Demo im ganzen Fenster</a></header>
<iframe title="Bedienbare mobile Teamansicht" src="${demoUrl}&amp;role=employee"></iframe>
</main></body>
</html>
`,
);
