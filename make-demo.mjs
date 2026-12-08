import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync as read,
  writeFileSync as write,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = new URL('./public/', import.meta.url);
const pages = process.argv[2] === '--pages';
const sourceRoot=fileURLToPath(new URL('../',import.meta.url));
const outputPath=process.env.WERKRAUM_OUTPUT_DIR?resolve(process.env.WERKRAUM_OUTPUT_DIR):
  fileURLToPath(new URL(pages?'./docs/':'../',import.meta.url));
const output=pathToFileURL(outputPath+sep);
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
const materialStatus = str('material-status.js').replaceAll('export ', '');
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
const desktop = str('desktop.js').replaceAll('export ', '');
const wizard = str('wizard.js').replaceAll('export ', '');
const fleetHistory = str('fleet-history.js').replaceAll('export ', '');
const workReport = str('work-report.js').replace(/^import[\s\S]*?;\r?\n/gm, '').replaceAll('export ', '');
const workPdf = str('work-pdf.js').replaceAll('export ', '');
const workArea = str('work-area.js').replace(/^import[\s\S]*?;\r?\n/gm, '').replaceAll('export ', '');
const script = [codes, seed, look, materialStatus, clock, week, desktop, wizard, fleetHistory, workReport, workPdf, workArea, app]
  .join('\n')
  .replaceAll('/example.png', png('example.png'))
  .replaceAll('./icon-192.png', png('icon-192.png'));
const html = str('index.html')
  .replace(/<link rel="manifest"[^>]*>/, '')
  .replace(
    '<link rel="stylesheet" href="./style.css">',
    '<style>' + str('style.css') + '</style>',
  )
  .replaceAll('./icon-192.png', png('icon-192.png'))
  .replaceAll(
    './icon.svg',
    'data:image/svg+xml;base64,' + read(asset('icon.svg')).toString('base64'),
  )
  .replace(
    '<script type="module" src="./app.js"></script>',
    '<script>' + read(new URL('./node_modules/pdfkit/js/pdfkit.standalone.js', import.meta.url), 'utf8') + '</script>' +
      '<script type="module">' + script + '</script>',
  );
write(new URL(filename, output), html);
if (pages) write(new URL('.nojekyll', output), '');
for (const name of [
  'vehicle-example-overview.pdf','vehicle-example-trips.pdf',
  'vehicle-example-maintenance.pdf','vehicle-example-history.pdf',
  'vehicle-example-overview.csv','vehicle-example-trips.csv',
  'vehicle-example-maintenance.csv','vehicle-example-history.csv',
]) {
  const source=asset(name);
  if(existsSync(source))copyFileSync(source,new URL(name,output));
}
for (const kind of ['overview','shortages','movements','inventory','vehicle']) {
  for (const format of ['pdf','csv']) {
    const name=`material-example-${kind}.${format}`,source=asset(name);
    if(existsSync(source))copyFileSync(source,new URL(name,output));
  }
}

const version = createHash('sha256').update(html).digest('hex').slice(0, 12);
const demoUrl = './' + filename + '?v=' + version;
write(
  new URL('Handy-Vorschau.html', output),
  `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Zeiterfassung · Handy-Vorschau</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f5f5f7;color:#1d1d1f;font:16px system-ui,sans-serif;display:grid;min-height:100dvh;place-items:center;padding:20px}
main{display:grid;justify-items:center;gap:11px;width:min(100%,416px)}
header{width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px}
a{color:#005fb8}
iframe{border:8px solid #1d1d1f;border-radius:28px;background:#fff;width:100%;height:min(790px,calc(100dvh - 63px));box-shadow:0 20px 55px #0003}
@media(prefers-color-scheme:dark){body{background:#161618;color:#f5f5f7}a{color:#64b3ff}iframe{background:#242426;border-color:#38383a}}
@media(max-width:520px){body{padding:0}main{width:100%;height:100dvh}header{display:none}iframe{height:100dvh;border:0;border-radius:0}}
</style>
</head>
<body><main>
<header><strong>Zeiterfassung</strong><a href="${demoUrl}">Vorschau im ganzen Fenster</a></header>
<iframe title="Bedienbare mobile Teamansicht" src="${demoUrl}&amp;role=employee"></iframe>
</main></body>
</html>
`,
);
write(
  new URL('Produktvorschau.html', output),
  `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f5f5f7">
<title>Zeiterfassung – Produktvorschau Phase 6</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f5f7;color:#1d1d1f;font:16px/1.5 system-ui,-apple-system,sans-serif}header{padding:52px max(24px,calc((100vw - 1240px)/2)) 28px;background:linear-gradient(135deg,#fff,#eaf2ff)}main{max-width:1240px;margin:auto;padding:24px}h1{font-size:clamp(30px,5vw,54px);line-height:1.05;max-width:850px;margin:12px 0}p{color:#636366;max-width:760px}.eyebrow{font-size:13px;font-weight:700;color:#005fb8;letter-spacing:.08em;text-transform:uppercase}.features{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:24px 0}.card{background:#fff;border:1px solid #e5e5ea;border-radius:18px;padding:18px}.preview{width:100%;height:min(820px,82vh);border:0;border-radius:18px;background:#fff;box-shadow:0 14px 50px #0002}.links{display:flex;gap:16px;flex-wrap:wrap;margin:16px 0 24px}a{color:#005fb8}@media(max-width:700px){header{padding:32px 20px 18px}main{padding:20px 14px}.features{grid-template-columns:1fr}.preview{height:76vh;border-radius:12px}}
</style>
</head>
<body>
<header><span class="eyebrow">Zeiterfassung – Fahrtenbuch · Phase 6</span><h1>Arbeitszeit, Material und Fahrzeuge nachvollziehbar verwalten.</h1><p>Interaktive Produktvorschau mit fiktiven Demo-Daten. Arbeitszeit, Materialstammdaten, Bestände, Entnahmen, Umbuchungen, Fahrzeugnutzung, Schäden und Wartungen bleiben in den bestehenden Abläufen nachvollziehbar.</p></header>
<main><section class="features"><article class="card"><strong>Einfach erfassen</strong><p>Arbeitsaufträge, Tätigkeiten, Bestandsaufnahmen und Fahrzeugübernahmen im vorhandenen Ablauf dokumentieren.</p></article><article class="card"><strong>Material im Blick</strong><p>Kategorien, Soll- und Ist-Bestände, bekannte Fehlmengen, ungeprüfte Positionen und Materialbewegungen unterscheiden.</p></article><article class="card"><strong>Berichte ausgeben</strong><p>Materialbestand, Fehlbestände, Bewegungen, Bestandsaufnahmen und Fahrzeugmaterial als PDF, CSV oder Druckansicht.</p></article></section><div class="links"><a href="${filename}">Demo im ganzen Fenster öffnen</a><a href="Handy-Vorschau.html">Handy-Vorschau öffnen</a></div><iframe class="preview" title="Interaktive Zeiterfassungs-Demo" src="${demoUrl}&amp;role=admin"></iframe></main>
</body>
</html>
`,
);
