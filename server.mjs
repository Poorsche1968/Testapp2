import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, writeFile, rename, unlink, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import QR from 'qrcode';
import sharp from 'sharp';
import {
  ClientError,
  config,
  base,
  db,
  one,
  tx,
  uuid,
  ident,
  hash,
  ensure,
  fail,
  initialize,
  localTest,
  demoEnabled,
  passwordMatches,
  sessionToken,
  storage,
  uploadURL,
} from './lib/core.mjs';
import { state, readableFile } from './lib/read.mjs';
import { mutate } from './lib/actions.mjs';
import { reconcileDuePause, sweepDuePauses } from './lib/work-pause.mjs';
import { readWorkWeek } from './lib/work-week.mjs';
import { readWorkAdmin, readWorkOrders, readWorkReport } from './lib/work-management.mjs';
import { workActivityCSV, workCSV, workTimeCSV } from './public/work-report.js';
import { buildWorkPdf } from './lib/work-pdf.mjs';
import { readVehicleDetail, fleetReport } from './lib/fleet.mjs';
import { fleetCSV, fleetPrintHTML, buildFleetPdf } from './lib/fleet-output.mjs';
import { readMaterialReport, materialCSV, materialPrintHTML, buildMaterialPdf } from './lib/material-reports.mjs';

const publicDir = new URL('./public/', import.meta.url),
  staticFiles = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/style.css', ['style.css', 'text/css']],
    ['/app.js', ['app.js', 'text/javascript']],
    ['/appearance.js', ['appearance.js', 'text/javascript']],
    ['/desktop.js', ['desktop.js', 'text/javascript']],
    ['/wizard.js', ['wizard.js', 'text/javascript']],
    ['/clock.js', ['clock.js', 'text/javascript']],
    ['/week.js', ['week.js', 'text/javascript']],
    ['/work-report.js', ['work-report.js', 'text/javascript']],
    ['/work-pdf.js', ['work-pdf.js', 'text/javascript']],
    ['/work-area.js', ['work-area.js', 'text/javascript']],
    ['/sample.js', ['sample.js', 'text/javascript']],
    ['/demo-qr.js', ['demo-qr.js', 'text/javascript']],
    ['/example.png', ['example.png', 'image/png']],
    ['/vehicle-example-overview.pdf',['vehicle-example-overview.pdf','application/pdf']],
    ['/vehicle-example-trips.pdf',['vehicle-example-trips.pdf','application/pdf']],
    ['/vehicle-example-maintenance.pdf',['vehicle-example-maintenance.pdf','application/pdf']],
    ['/vehicle-example-history.pdf',['vehicle-example-history.pdf','application/pdf']],
    ['/vehicle-example-overview.csv',['vehicle-example-overview.csv','text/csv; charset=utf-8']],
    ['/vehicle-example-trips.csv',['vehicle-example-trips.csv','text/csv; charset=utf-8']],
    ['/vehicle-example-maintenance.csv',['vehicle-example-maintenance.csv','text/csv; charset=utf-8']],
    ['/vehicle-example-history.csv',['vehicle-example-history.csv','text/csv; charset=utf-8']],
    ['/material-example-overview.pdf',['material-example-overview.pdf','application/pdf']],
    ['/material-example-shortages.pdf',['material-example-shortages.pdf','application/pdf']],
    ['/material-example-movements.pdf',['material-example-movements.pdf','application/pdf']],
    ['/material-example-inventory.pdf',['material-example-inventory.pdf','application/pdf']],
    ['/material-example-vehicle.pdf',['material-example-vehicle.pdf','application/pdf']],
    ['/material-example-overview.csv',['material-example-overview.csv','text/csv; charset=utf-8']],
    ['/material-example-shortages.csv',['material-example-shortages.csv','text/csv; charset=utf-8']],
    ['/material-example-movements.csv',['material-example-movements.csv','text/csv; charset=utf-8']],
    ['/material-example-inventory.csv',['material-example-inventory.csv','text/csv; charset=utf-8']],
    ['/material-example-vehicle.csv',['material-example-vehicle.csv','text/csv; charset=utf-8']],
    ['/icon-192.png', ['icon-192.png', 'image/png']],
    ['/icon.svg', ['icon.svg', 'image/svg+xml']],
    ['/icon-512.png', ['icon-512.png', 'image/png']],
    [
      '/manifest.webmanifest',
      ['manifest.webmanifest', 'application/manifest+json'],
    ],
    ['/sw.js', ['sw.js', 'text/javascript']],
  ]);
const jsQR = await readFile(
  new URL('./node_modules/jsqr/dist/jsQR.js', import.meta.url),
  'utf8',
);
const vendor =
  'const module={exports:{}};const exports=module.exports;\n' +
  jsQR +
  '\nexport default module.exports;';
const json = (res, value, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
};
const cookieName = 'werkraum_sid';
const flags =
  '; Path=/; HttpOnly; SameSite=Lax' + (localTest ? '' : '; Secure');
const token = (req) =>
  (req.headers.cookie || '').match(
    /(?:^|;\s*)werkraum_sid=([\w-]{43})(?:;|$)/,
  )?.[1];
async function user(req) {
  const t = token(req);
  if (!t) return null;
  return one(
    db,
    'SELECT a.id,a.name,a.role,a.vehicle_access,a.appearance FROM accounts a JOIN sessions s ON a.id=s.account WHERE s.token=$1 AND s.expires>now() AND NOT a.disabled',
    hash(t),
  );
}
async function body(req, limit) {
  ensure(
    (req.headers['content-type'] || '').split(';')[0] === 'application/json',
    'JSON-Anfrage erwartet.',
    415,
  );
  ensure(
    !req.headers['content-length'] ||
      Number(req.headers['content-length']) <= limit,
    'Die Anfrage ist zu groß.',
    413,
  );
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) {
      req.resume();
      fail('Die Anfrage ist zu groß.', 413);
    }
    chunks.push(chunk);
  }
  let out;
  try {
    out = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    fail('Ungültige Anfrage.');
  }
  ensure(
    out && typeof out === 'object' && !Array.isArray(out),
    'Ungültige Anfrage.',
  );
  return out;
}
const attempts = new Map(),
  interval = 10 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of attempts)
    if (record.end < now) attempts.delete(key);
  db.query('DELETE FROM sessions WHERE expires<=now()').catch(() => {});
}, interval).unref();
function throttle(key, max) {
  const now = Date.now();
  let record = attempts.get(key);
  if (!record || record.end < now) {
    ensure(attempts.size < 10000, 'Bitte versuche es später erneut.', 429);
    record = { end: now + interval, count: 0 };
    attempts.set(key, record);
  }
  ensure(
    ++record.count <= max,
    'Zu viele Anmeldeversuche. Bitte warte einige Minuten.',
    429,
  );
}
let checking = 0;
async function login(req, res, p) {
  const email =
    typeof p.email === 'string'
      ? p.email.trim().toLowerCase().slice(0, 240)
      : '';
  const pass =
    typeof p.password === 'string' && p.password.length <= 128
      ? p.password
      : '';
  throttle('ip:' + req.socket.remoteAddress, 600);
  throttle('account:' + email, 15);
  ensure(
    checking < 8,
    'Der Server prüft gerade weitere Anmeldungen. Bitte erneut versuchen.',
    429,
  );
  checking++;
  let account;
  try {
    account = await one(
      db,
      'SELECT id,password_hash,disabled FROM accounts WHERE lower(email)=$1',
      email,
    );
    ensure(
      (await passwordMatches(pass, account?.password_hash)) &&
        !account.disabled,
      'E-Mail oder Passwort stimmt nicht.',
      401,
    );
  } finally {
    checking--;
  }
  attempts.delete('account:' + email);
  const t = sessionToken(),
    old = token(req);
  await tx(async (c) => {
    const current = await one(
      c,
      'SELECT password_hash,disabled FROM accounts WHERE id=$1 FOR UPDATE',
      account.id,
    );
    ensure(
      current &&
        !current.disabled &&
        current.password_hash === account.password_hash,
      'E-Mail oder Passwort stimmt nicht.',
      401,
    );
    if (old) await c.query('DELETE FROM sessions WHERE token=$1', [hash(old)]);
    await c.query(
      "INSERT INTO sessions VALUES($1,$2,now()+interval '12 hours')",
      [hash(t), account.id],
    );
  });
  res.setHeader('Set-Cookie', cookieName + '=' + t + flags + '; Max-Age=43200');
  return json(res, { signedIn: true });
}
const formats = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
let processing = 0;
async function upload(u, p) {
  const key = ident(p.key),
    kind = p.kind;
  ensure(['photo','logo','vehicle_image','vehicle_document','material_image'].includes(kind) &&
    (kind==='photo'||u.role==='admin'), 'Upload nicht erlaubt.',403);
  ensure(typeof p.data === 'string', 'Bilddatei auswählen.');
  const parsed=/^data:(application\/pdf|image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(p.data);
  ensure(parsed,kind==='vehicle_document'?'Bitte eine PDF-, JPEG- oder PNG-Datei wählen.':'Bitte eine PNG-, JPEG- oder WebP-Datei wählen.');
  const content = Buffer.from(parsed[2], 'base64');
  ensure(content.length <= 8 * 1024 * 1024, 'Höchstens 8 MB je Datei.', 413);
  const allowedMime=kind==='vehicle_document'?['application/pdf','image/png','image/jpeg']:
    ['vehicle_image','material_image'].includes(kind)?['image/png','image/jpeg','image/webp']:
    kind==='logo'?['image/png']:['image/png','image/jpeg','image/webp'];
  ensure(allowedMime.includes(parsed[1]),'Dateityp für diesen Upload nicht erlaubt.');
  const fingerprint = hash(content),
    previous = await one(
      db,
      'SELECT id,digest,kind FROM uploads WHERE owner=$1 AND key=$2',
      u.id,
      key,
    );
  if (previous) {
    ensure(
      previous.digest === fingerprint && previous.kind === kind,
      'Der Upload-Schlüssel gehört zu einer anderen Datei.',
      409,
    );
    return { url: uploadURL(previous.id) };
  }
  ensure(
    processing < 4,
    'Der Server verarbeitet gerade weitere Bilder. Bitte dieses Bild erneut hochladen.',
    429,
  );
  processing++;
  try {
    if(parsed[1]==='application/pdf'){
      ensure(content.subarray(0,5).toString('ascii')==='%PDF-'&&content.lastIndexOf(Buffer.from('%%EOF'))>=0,
        'Die PDF-Datei ist beschädigt oder hat eine ungültige Dateisignatur.');
    }else{
      const img=sharp(content,{failOn:'error',limitInputPixels:25000000}),meta=await img.metadata();
      ensure(formats[meta.format]===parsed[1]&&(!meta.pages||meta.pages===1),'Dateityp oder Bildformat prüfen.');
      if(kind==='logo'){
        ensure(meta.format==='png'&&meta.hasAlpha,'Das Firmenlogo muss eine transparente PNG-Datei enthalten.');
        ensure(!(await img.stats()).isOpaque,'Das Firmenlogo muss transparente Bildbereiche enthalten.');
      }else await img.stats();
    }
  }catch(e){if(e instanceof ClientError)throw e;fail('Die Datei ist beschädigt oder das Bild überschreitet 25 Megapixel.');}
  finally{processing--;}
  const id = uuid(),
    temp = resolve(storage, id + '.tmp'),
    dest = resolve(storage, id);
  let installed = false;
  try {
    return await tx(async (c) => {
      const added = await c.query(
        'INSERT INTO uploads(id,owner,key,digest,type,kind) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(owner,key) DO NOTHING',
        [id, u.id, key, fingerprint, parsed[1], kind],
      );
      if (!added.rowCount) {
        const old = await one(
          c,
          'SELECT id,digest,kind FROM uploads WHERE owner=$1 AND key=$2',
          u.id,
          key,
        );
        ensure(
          old.digest === fingerprint && old.kind === kind,
          'Der Upload-Schlüssel gehört zu einer anderen Datei.',
          409,
        );
        return { url: uploadURL(old.id) };
      }
      await writeFile(temp, content, { flag: 'wx', mode: 0o600, flush: true });
      await rename(temp, dest);
      installed = true;
      return { url: uploadURL(id) };
    });
  } catch (e) {
    await unlink(temp).catch(() => {});
    // Once renamed, keep the object if the commit acknowledgment was lost.
    if (installed) {
      const committed = await one(
        db,
        'SELECT 1 FROM uploads WHERE id=$1',
        id,
      ).catch(() => null);
      if (committed) return { url: uploadURL(id) };
    }
    throw e;
  }
}
function headers(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(), geolocation=()',
  );
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; form-action 'self'; object-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'",
  );
  if (!localTest)
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}
async function route(req, res) {
  headers(res);
  const url = new URL(req.url, base);
  const path = url.pathname;
  const get = ['GET', 'HEAD'].includes(req.method);
  if (get && !path.startsWith('/api/')) {
    if (path === '/vendor/jsqr.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      return res.end(req.method === 'HEAD' ? undefined : vendor);
    }
    if ((path === '/example.png' || path === '/demo-qr.js') && !demoEnabled)
      fail('Nicht gefunden.', 404);
    const f = staticFiles.get(path);
    if (!f) fail('Nicht gefunden.', 404);
    const asset = await readFile(new URL(f[0], publicDir));
    res.writeHead(200, { 'Content-Type': f[1] });
    return res.end(req.method === 'HEAD' ? undefined : asset);
  }

  if (req.method === 'POST') {
    const origin = req.headers.origin;
    const localAlias =
      localTest && origin === base.origin.replace('localhost', '127.0.0.1');
    ensure(
      origin === base.origin || localAlias,
      'Anfrage stammt von einer anderen Website.',
      403,
    );
  } else if (!get) fail('Methode nicht verfügbar.', 405);
  if (get && path === '/api/config')
    return json(res, { demo: demoEnabled, base: base.origin });
  if (get && path === '/api/health') {
    await db.query('SELECT 1');
    return json(res, { ready: true });
  }
  if (!get && path === '/api/login')
    return login(req, res, await body(req, 8192));
  if (!get && path === '/api/logout') {
    const t = token(req);
    if (t) await db.query('DELETE FROM sessions WHERE token=$1', [hash(t)]);
    res.setHeader('Set-Cookie', cookieName + '=' + flags + '; Max-Age=0');
    return json(res, { signedOut: true });
  }
  const account = await user(req);
  if (get && path === '/api/state') {
    if (account) await reconcileDuePause(account.id);
    return json(res, await state(account));
  }
  ensure(account, 'Bitte erneut anmelden.', 401);
  if(get&&path.startsWith('/api/fleet/vehicle/'))
    return json(res,await readVehicleDetail(account,path.slice('/api/fleet/vehicle/'.length),{
      from:url.searchParams.get('from'),to:url.searchParams.get('to')}));
  if(get&&path==='/api/fleet/report'){
    const report=await fleetReport(account,{kind:url.searchParams.get('kind')||'overview',vehicle:url.searchParams.get('vehicle'),from:url.searchParams.get('from'),to:url.searchParams.get('to')});
    const format=url.searchParams.get('format')||'json';
    if(format==='csv'){
      const csv=fleetCSV(report);res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="Fahrzeugbericht_${report.kind}.csv"`});return res.end(req.method==='HEAD'?undefined:csv);
    }
    if(format==='pdf'){
      const logo=report.logo?await readFile(resolve(storage,report.logo)).catch(()=>null):null;
      const pdf=await buildFleetPdf(report,logo);res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="Fahrzeugbericht_${report.kind}.pdf"`,'Content-Length':pdf.length});return res.end(req.method==='HEAD'?undefined:pdf);
    }
    if(format==='print'){
      const html=fleetPrintHTML(report);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Disposition':'inline; filename="Fahrzeugbericht_Druckansicht.html"'});return res.end(req.method==='HEAD'?undefined:html);
    }
    ensure(format==='json','Berichtsformat prüfen.');return json(res,report);
  }
  if(get&&path==='/api/materials/report'){
    const report=await readMaterialReport(account,{kind:url.searchParams.get('kind')||'overview',vehicle:url.searchParams.get('vehicle'),from:url.searchParams.get('from'),to:url.searchParams.get('to')});
    const format=url.searchParams.get('format')||'json';
    if(format==='csv'){
      const csv=materialCSV(report);res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${report.title.replaceAll(' ','_')}.csv"`,'Cache-Control':'no-store'});return res.end(req.method==='HEAD'?undefined:csv);
    }
    if(format==='pdf'){
      const logo=report.logo?await readFile(resolve(storage,report.logo)).catch(()=>null):null;
      const pdf=await buildMaterialPdf(report,logo);res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${report.title.replaceAll(' ','_')}.pdf"`,'Content-Length':pdf.length,'Cache-Control':'no-store'});return res.end(req.method==='HEAD'?undefined:pdf);
    }
    if(format==='print'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(req.method==='HEAD'?undefined:materialPrintHTML(report));
    }
    ensure(format==='json','Berichtsformat nicht unterstützt.');
    res.setHeader('Cache-Control','no-store');return json(res,report);
  }
  if (get && path === '/api/work/admin') return json(res, await readWorkAdmin(account));
  if (get && path === '/api/work/orders') return json(res, await readWorkOrders(account));
  if (get && ['/api/work/report', '/api/work/export.csv'].includes(path)) {
    await reconcileDuePause(account.id);
    const params = url.searchParams;
    const result = await readWorkReport(account, params.get('from'), params.get('to'),
      params.get('accounts'), params.get('team') === '1');
    if (path === '/api/work/report') return json(res, result);
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="arbeitszeiten.csv"',
    });
    return res.end(req.method === 'HEAD' ? undefined : workTimeCSV(result));
  }
  if (get && ['/api/work/time.csv','/api/work/activities.csv','/api/work/report.pdf'].includes(path)) {
    await reconcileDuePause(account.id);
    const params=url.searchParams,result=await readWorkReport(account,params.get('from'),params.get('to'),params.get('accounts'),params.get('team')==='1');
    if(path==='/api/work/report.pdf'){
      const kind=params.get('kind')||'combined';
      ensure(['time','activity','combined'].includes(kind),'PDF-Berichtstyp prüfen.');
      const brand=await one(db,'SELECT logo,organization_name FROM appearance');
      result.companyName=brand?.organization_name||'';
      let logo=null;
      if(brand?.logo)logo=await readFile(resolve(storage,brand.logo)).catch(()=>null);
      const pdf=await buildWorkPdf(result,kind,logo);
      const who=result.people.length===1?result.people[0].id.slice(0,8):'Team';
      const month=result.from.slice(0,7);
      res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${kind==='time'?'Arbeitszeitnachweis':kind==='activity'?'Taetigkeitsnachweis':'Arbeitszeit-und-Taetigkeitsnachweis'}_${who}_${month}.pdf"`,'Content-Length':pdf.length});
      return res.end(req.method==='HEAD'?undefined:pdf);
    }
    const activities=path==='/api/work/activities.csv';
    const data=activities?workActivityCSV(result):workTimeCSV(result);
    const who=result.people.length===1?result.people[0].id.slice(0,8):'Team';
    const filename=(activities?'Taetigkeitsnachweis_':'Arbeitszeitnachweis_')+who+'_'+result.from.slice(0,7)+'.csv';
    res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${filename}"`});
    return res.end(req.method==='HEAD'?undefined:data);
  }
  if (get && path === '/api/work/week') {
    await reconcileDuePause(account.id);
    return json(
      res,
      await readWorkWeek(account.id, url.searchParams.get('day')),
    );
  }
  if (get && path.startsWith('/api/file/')) {
    const file = await readableFile(account, path.slice(10)),
      disk = resolve(storage, file.id),
      info = await stat(disk).catch(() => null);
    ensure(info?.isFile(), 'Bilddatei fehlt.', 404);
    res.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': info.size,
      'Content-Disposition': file.kind==='vehicle_document'?'attachment':'inline',
    });
    if (req.method === 'HEAD') return res.end();
    const stream = createReadStream(disk);
    stream.on('error', () => res.destroy());
    return stream.pipe(res);
  }
  if (get && path.startsWith('/api/qr/')) {
    ensure(account.role === 'admin', 'QR-Druck ist dem Büro vorbehalten.', 403);
    const car = await one(
      db,
      'SELECT qr FROM vehicles WHERE id=$1',
      ident(path.slice(8)),
    );
    ensure(car, 'Fahrzeug nicht gefunden.', 404);
    const png = await QR.toBuffer(base.origin + '/?v=' + car.qr, {
      width: 440,
      errorCorrectionLevel: 'M',
    });
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(req.method === 'HEAD' ? undefined : png);
  }
  if (!get && path === '/api/upload')
    return json(res, await upload(account, await body(req, 12 * 1024 * 1024)));
  if (!get && path.startsWith('/api/action/')) {
    const action = path.slice(12);
    if (action === 'setPassword') throttle('password-change:' + account.id, 15);
    return json(
      res,
      await mutate(account, action, await body(req, 256 * 1024)),
    );
  }
  fail('Nicht gefunden.', 404);
}
await initialize();
let sweeping = false;
async function tickPauses() {
  if (sweeping) return;
  sweeping = true;
  try {
    await sweepDuePauses();
  } catch (error) {
    console.error(
      'Automatische Pausen konnten nicht verarbeitet werden:',
      error.code || error.name,
    );
  } finally {
    sweeping = false;
  }
}
await tickPauses();
setInterval(tickPauses, 10000).unref();
const server = http.createServer((req, res) =>
  route(req, res).catch((e) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (e instanceof ClientError)
      return json(res, { error: e.message }, e.status);
    if (e.code === '23505')
      return json(
        res,
        {
          error:
            'Der Eintrag existiert bereits oder der Bus wurde inzwischen übernommen.',
        },
        409,
      );
    if (e.code === '40P01' || e.code === '40001')
      return json(
        res,
        {
          error: 'Ein anderer Vorgang lief gleichzeitig. Bitte erneut senden.',
        },
        409,
      );
    console.error('Serverfehler', e.code || e.name);
    json(
      res,
      {
        error:
          'Speichern oder Abrufen fehlgeschlagen. Deine Eingaben bleiben erhalten. Bitte erneut versuchen.',
      },
      503,
    );
  }),
);
server.requestTimeout = 60000;
server.listen(
  Number(config.INTERNAL_PORT || 8080),
  config.APP_BIND || '0.0.0.0',
  () => console.log('Zeiterfassung bereit: ' + base.origin),
);
