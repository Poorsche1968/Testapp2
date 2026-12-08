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
  await c.query(`INSERT INTO material_categories(name) VALUES('Sonstiges')
    ON CONFLICT (lower(btrim(name))) DO NOTHING`);
  for (const [index, m] of items.entries()) {
    await c.query(`INSERT INTO material_catalog(name,unit,category_id)
      SELECT $1,$2,id FROM material_categories WHERE lower(btrim(name))='sonstiges'
      ON CONFLICT (lower(name)) DO NOTHING`, [m.name, m.unit]);
    const catalog = await one(
      c,
      'SELECT id FROM material_catalog WHERE lower(name)=lower($1)',
      m.name,
    );
    await c.query(
      'INSERT INTO material_plan(vehicle,name,unit,target,order_index,suggested_target,catalog_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [id, m.name, m.unit, m.target, index, m.suggestedTarget ?? null, catalog.id],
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
  const result = await rows(
    c,
    'SELECT p.name,p.unit,p.target,p.suggested_target AS "suggestedTarget",p.catalog_id AS "materialId",mc.category,mc.category_id AS "categoryId",mc.precision,mc.archived,mc.active,mc.article_number AS "articleNumber",mc.description,mc.image_upload AS "imageUpload",a.qty,coalesce(a.state,\'\') AS state FROM material_plan p JOIN material_catalog mc ON mc.id=p.catalog_id LEFT JOIN material_actual a ON a.vehicle=p.vehicle AND a.name=p.name WHERE p.vehicle=$1 ORDER BY p.order_index',
    id,
  );
  return result.map((m) => ({
    ...m,
    target: m.target == null ? null : Number(m.target),
    suggestedTarget: m.suggestedTarget == null ? null : Number(m.suggestedTarget),
    qty: m.qty == null ? null : Number(m.qty),
    imageUrl: m.imageUpload ? uploadURL(m.imageUpload) : null,
  }));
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
  for (const category of sample.materialCategories || [])
    await c.query(
      'INSERT INTO material_categories(name,sort_order) VALUES($1,$2) ON CONFLICT (lower(btrim(name))) DO NOTHING',
      [category.name, category.sortOrder || 0],
    );
  for (const material of sample.materialCatalog || []) {
    const category = await one(
      c,
      'SELECT id FROM material_categories WHERE lower(btrim(name))=lower(btrim($1))',
      material.category || 'Sonstiges',
    );
    await c.query(
      `INSERT INTO material_catalog(name,category,unit,precision,archived,created_by,updated_by,category_id,article_number,description,active)
       VALUES($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10) ON CONFLICT (lower(name)) DO NOTHING`,
      [material.name, material.category || 'Sonstiges', material.unit || 'Stk.',
        material.precision ?? 0, material.archived === true, a, category.id,
        material.articleNumber || null, material.description || '', material.active !== false],
    );
  }
  for (const [i, id] of [v1, v2].entries()) {
    const s = sample.vehicles[i];
    await c.query(`INSERT INTO vehicles(id,name,plate,model,qr,requirements,baseline,manufacturer,internal_number,fuel_type,vehicle_type,admin_state)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [
      id,
      s.name,
      s.plate,
      s.model,
      sampleId(i + 100),
      s.requirements,
      s.last,
      s.manufacturer||'',
      s.internalNumber||null,
      s.fuelType||'',
      s.vehicleType||'',
      s.adminState||'ready',
    ]);
    await writeMaterial(c, id, s.material);
  }
  for(const [i,m] of (sample.maintenance||[]).entries()){
    const vehicle=m.vehicle==='03'?v1:v2;
    await c.query(`INSERT INTO vehicle_maintenance(id,vehicle,category,description,due_date,due_km,status,created_by,updated_by)
      VALUES($1,$2,$3,$4,$5,$6,'planned',$7,$7)`,[sampleId(420+i),vehicle,m.category,m.description,m.dueDate||null,m.dueKm||null,a]);
  }
  const job = sample.jobs[0];
  await c.query('INSERT INTO jobs(id,number,name) VALUES($1,$2,$3)', [j, job.number, job.name]);
  await seedWorkManagement(c,a,e,j);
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
  for(const [i,doc] of (sample.vehicleDocuments||[]).entries()){
    const id=sampleId(230+i),content=image,vehicle=doc.vehicle==='03'?v1:v2;
    await writeFile(resolve(storage,id),content,{mode:0o600});
    await c.query('INSERT INTO uploads(id,owner,key,digest,type,kind) VALUES($1,$2,$3,$4,$5,$6)',
      [id,other,sampleId(240+i),hash(content),'image/png','vehicle_document']);
    await c.query(`INSERT INTO vehicle_documents(id,vehicle,upload,document_name,category,valid_through,employee_visible,uploaded_by,uploaded_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[sampleId(250+i),vehicle,id,doc.name,doc.category,doc.validThrough||null,doc.employeeVisible===true,other,doc.uploadedAt||new Date().toISOString()]);
  }
  for(const [i,event] of (sample.inventoryEvents||[]).entries()){
    const vehicle=event.vehicle==='03'?v1:v2,account=event.actor==='Mara Becker'?a:event.actor==='Lena Hoffmann'?e:other;
    await c.query('INSERT INTO vehicle_inventory_events(id,vehicle,account,account_name,recorded_at,snapshot,notes,origin) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [sampleId(270+i),vehicle,account,event.actor||'Jan Weber',event.at,JSON.stringify(sample.vehicles.find(x=>x.id===event.vehicle)?.material||[]),event.notes||'',event.origin||'manual']);
  }
}
async function seedWorkManagement(c,admin,employee,primaryJob=sampleId(14)){
  const ids=[];
  for(const [index,order] of sample.workOrders.entries()){
    let existing=await one(c,'SELECT id,description,created_by FROM jobs WHERE number=$1',order.number);
    if(!existing){
      const id=index===0?primaryJob:sampleId(14+index);
      await c.query(`INSERT INTO jobs(id,number,name,description,location,status,planned_minutes,general_visible,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(number) DO NOTHING`,
        [id,order.number,order.name,order.description,order.location,order.status,order.plannedMinutes,order.generalVisible,admin]);
      existing=await one(c,'SELECT id,description,created_by FROM jobs WHERE number=$1',order.number);
    }
    ids.push(existing.id);
    if(!existing.created_by&&!existing.description)await c.query(`UPDATE jobs SET name=$1,description=$2,location=$3,status=$4,
      planned_minutes=$5,general_visible=$6,created_by=$7 WHERE id=$8`,
      [order.name,order.description,order.location,order.status,order.plannedMinutes,order.generalVisible,admin,existing.id]);
    if(index===0||index>=2)await c.query('INSERT INTO job_assignments(job,account,assigned_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[existing.id,employee,admin]);
  }
  const marker=sampleId(310);
  if(!(await one(c,'SELECT 1 FROM work_activities WHERE id=$1',marker))){
    await c.query('UPDATE work_settings SET allow_other=true WHERE singleton=true');
    for(const [event,at] of [['arrive','2026-11-26T06:00:00Z'],['pause','2026-11-26T12:00:00Z'],
      ['resume','2026-11-26T12:30:00Z'],['leave','2026-11-26T14:30:00Z']])
      await c.query(`INSERT INTO work_stamps(account,event,location,stamped_at)
        SELECT $1,$2,'field',$3 WHERE NOT EXISTS(SELECT 1 FROM work_stamps WHERE account=$1 AND event=$2 AND stamped_at=$3)`,[employee,event,at]);
    await c.query(`INSERT INTO work_activities(id,account,job,day,description,minutes,created_by,created_at,updated_at)
      VALUES($1,$2,$3,'2026-11-26',$4,$5,$6,$7,$7),($8,$2,$9,'2026-11-26',$10,$11,$6,$12,$12) ON CONFLICT(id) DO NOTHING`,[
        marker,employee,ids[0],'Grundstück vermessen und Messpunkte aufgenommen.',195,admin,'2026-11-26T09:15:00Z',
        sampleId(311),ids[2],'Stative, Prismen und Fluchtstäbe vorbereitet.',75,'2026-11-26T13:10:00Z']);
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
      if(localTest)await seedWorkManagement(c,sampleId(1),sampleId(2),sampleId(14));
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
