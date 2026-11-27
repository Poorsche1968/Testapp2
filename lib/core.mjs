import { Pool } from 'pg';
import {
  randomBytes,
  randomUUID,
  createHash,
  scrypt as rawScrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import { readdir, readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { sample } from '../public/sample.js';

export const uuid = randomUUID;
export const hash = (x) => createHash('sha256').update(x).digest('hex');
export const config = process.env;
export const mode = config.APP_MODE || 'production';
export const base = new URL(config.BASE_URL || 'http://localhost:8080');
const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
if (
  !['production', 'local-test'].includes(mode) ||
  base.pathname !== '/' ||
  base.search ||
  base.hash ||
  base.username ||
  base.password ||
  (mode === 'production' && base.protocol !== 'https:') ||
  (mode === 'local-test' && (!loopback || base.protocol !== 'http:')) ||
  !config.DATABASE_URL ||
  !config.UPLOAD_DIR
)
  throw new Error('APP_MODE, BASE_URL, DATABASE_URL und UPLOAD_DIR prüfen.');
export const localTest = mode === 'local-test';
export const demoEnabled = localTest && config.ENABLE_DEMO === 'true';
export const storage = resolve(config.UPLOAD_DIR);
const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: 12,
  idleTimeoutMillis: 15000,
  connectionTimeoutMillis: 10000,
});
pool.on('error', (err) =>
  console.error('PostgreSQL-Verbindung unterbrochen:', err.code),
);
export const db = { query: (...args) => pool.query(...args) };
export const rows = async (c, sql, ...args) => (await c.query(sql, args)).rows;
export const one = async (c, sql, ...args) => (await rows(c, sql, ...args))[0];
export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
export class ClientError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (message, status = 400) => {
  throw new ClientError(status, message);
};
export const ensure = (condition, message, status) => {
  if (!condition) fail(message, status);
  return condition;
};
export function string(v, label, max = 120, min = 1) {
  ensure(
    typeof v === 'string' && v.trim().length >= min && v.trim().length <= max,
    label + ' prüfen.',
  );
  return v.trim();
}
export function numeric(v, label, max = 9999999) {
  ensure(
    Number.isInteger(v) && v >= 0 && v <= max,
    label + ' als ganze Zahl eingeben.',
  );
  return v;
}
export function ident(v) {
  ensure(
    typeof v === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
    'Ungültige Kennung.',
  );
  return v.toLowerCase();
}
export function timestamp(v) {
  ensure(
    typeof v === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v) &&
      Number.isFinite(Date.parse(v)),
    'Zeitpunkt prüfen.',
  );
  return new Date(v);
}
const scrypt = promisify(rawScrypt);
const derive = (pass, salt) =>
  scrypt(pass, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
export async function passwordHash(pass) {
  ensure(
    typeof pass === 'string' && pass.length >= 12 && pass.length <= 128,
    'Das Passwort braucht 12 bis 128 Zeichen.',
  );
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(pass, salt)).toString('hex');
}
export async function passwordMatches(pass, saved) {
  const [salt, key] = (saved || '0'.repeat(32) + ':' + '0'.repeat(128)).split(
    ':',
  );
  return (
    timingSafeEqual(await derive(pass, salt), Buffer.from(key, 'hex')) &&
    !!saved
  );
}
export const sessionToken = () => randomBytes(32).toString('base64url');
export const uploadURL = (id) => id && '/api/file/' + id;
export const sampleId = (n) =>
  '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
export const testPassword = 'Werkraum-Lokal-2026!';
export const standard = ['Außen', 'Laderaum', 'Materialschubladen'];

export async function writeMaterial(c, id, items) {
  await c.query('DELETE FROM material_plan WHERE vehicle=$1', [id]);
  for (const [index, m] of items.entries()) {
    await c.query(
      'INSERT INTO material_plan(vehicle,name,unit,target,order_index,suggested_target) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, m.name, m.unit, m.target, index, m.suggestedTarget ?? null],
    );
    if (m.qty !== null || m.state)
      await c.query('INSERT INTO material_actual VALUES ($1,$2,$3,$4)', [
        id,
        m.name,
        m.qty,
        m.state || '',
      ]);
  }
}
export async function getMaterial(c, id) {
  return rows(
    c,
    'SELECT p.name,p.unit,p.target,p.suggested_target AS "suggestedTarget",a.qty,coalesce(a.state,\'\') AS state FROM material_plan p LEFT JOIN material_actual a USING(vehicle,name) WHERE vehicle=$1 ORDER BY order_index',
    id,
  );
}
async function seed(c) {
  const [a, e, other, v1, v2, j, u, d, t] = [
    1, 2, 3, 30, 70, 14, 90, 91, 92,
  ].map(sampleId);
  for (const [id, email, name, role] of [
    [a, 'admin@example.test', 'Mara Becker', 'admin'],
    [e, 'team@example.test', 'Lena Hoffmann', 'employee'],
    [other, 'test2@example.test', 'Jan Weber', 'employee'],
  ]) {
    await c.query(
      'INSERT INTO accounts(id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5)',
      [id, email, name, role, await passwordHash(testPassword)],
    );
  }
  for (const [i, id] of [v1, v2].entries()) {
    const s = sample.vehicles[i];
    await c.query('INSERT INTO vehicles VALUES($1,$2,$3,$4,$5,$6,$7)', [
      id,
      s.name,
      s.plate,
      s.model,
      sampleId(i + 100),
      s.requirements,
      s.last,
    ]);
    await writeMaterial(c, id, s.material);
  }
  const job = sample.jobs[0];
  await c.query('INSERT INTO jobs VALUES($1,$2,$3)', [j, job.number, job.name]);
  const t0 = sample.trips[0];
  await c.query(
    'INSERT INTO uses(id,vehicle,driver,start_at,end_at,start_km,end_km,material_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      u,
      v1,
      other,
      t0.start,
      sample.vehicles[0].returned,
      48145,
      48210,
      JSON.stringify(sample.vehicles[0].material),
    ],
  );
  await c.query('INSERT INTO trips VALUES($1,$2,$3,$4,$5)', [
    t,
    u,
    j,
    t0.start,
    t0.end,
  ]);
  await c.query(
    'INSERT INTO damages(id,vehicle,reporter,place,description,created) VALUES($1,$2,$3,$4,$5,$6)',
    [
      d,
      v1,
      other,
      sample.damages[0].place,
      sample.damages[0].description,
      sample.damages[0].created,
    ],
  );
  const image = await readFile(
    new URL('../public/example.png', import.meta.url),
  );
  const { writeFile } = await import('node:fs/promises');
  for (const [n, relation] of [
    [200, 'return'],
    [201, 'damage'],
  ]) {
    const id = sampleId(n);
    await writeFile(resolve(storage, id), image, { mode: 0o600 });
    await c.query(
      'INSERT INTO uploads(id,owner,key,digest,type,kind) VALUES($1,$2,$3,$4,$5,$6)',
      [id, other, sampleId(n + 10), hash(image), 'image/png', 'photo'],
    );
    if (relation === 'return')
      await c.query("INSERT INTO use_photos VALUES($1,'Außen','return',$2)", [
        u,
        id,
      ]);
    else await c.query('INSERT INTO damage_photos VALUES($1,$2)', [d, id]);
  }
}
export async function initialize() {
  await mkdir(storage, { recursive: true, mode: 0o700 });
  const folder = new URL('../migrations/', import.meta.url);
  await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(260148)');
    await c.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (file text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    for (const name of (await readdir(folder))
      .filter((x) => /^\d+_.*\.sql$/.test(x))
      .sort()) {
      if (await one(c, 'SELECT 1 FROM schema_migrations WHERE file=$1', name))
        continue;
      await c.query(await readFile(new URL(name, folder), 'utf8'));
      await c.query('INSERT INTO schema_migrations(file) VALUES($1)', [name]);
    }
    const existing = await one(c, 'SELECT mode FROM installations');
    if (existing) {
      if (existing.mode !== mode)
        throw new Error('Test- und Firmendatenbanken müssen getrennt sein.');
      return;
    }
    await c.query('INSERT INTO installations(mode) VALUES($1)', [mode]);
    if (localTest) {
      await seed(c);
      return;
    }
    const email = validateEmail(config.BOOTSTRAP_ADMIN_EMAIL);
    if (
      email.endsWith('.test') ||
      config.BOOTSTRAP_ADMIN_PASSWORD === testPassword ||
      config.BOOTSTRAP_ADMIN_PASSWORD?.startsWith('REPLACE_')
    )
      throw new Error('Bitte echte Bootstrap-Konfiguration einsetzen.');
    await c.query(
      "INSERT INTO accounts(id,email,name,role,password_hash) VALUES($1,$2,$3,'admin',$4)",
      [
        uuid(),
        email,
        string(config.BOOTSTRAP_ADMIN_NAME, 'Administratorname'),
        await passwordHash(config.BOOTSTRAP_ADMIN_PASSWORD),
      ],
    );
  });
}
export function validateEmail(v) {
  const email = string(v, 'E-Mail', 240).toLowerCase();
  ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'E-Mail-Adresse prüfen.');
  return email;
}
