import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uid } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile, rename, mkdtemp } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import jsQR from 'jsqr';
import pg from 'pg';
import { inflateSync } from 'node:zlib';
import { findVehicles, berlinInput, dateInput } from '../public/sample.js';
import { weekRange, weeklyTotals } from '../public/week.js';

const DB = process.env.WERKRAUM_TEST_DATABASE_URL;
const runPort = 18880,
  base = 'http://localhost:' + runPort,
  url = 'http://127.0.0.1:' + runPort;
const app = fileURLToPath(new URL('../server.mjs', import.meta.url));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const password = 'Werkraum-Lokal-2026!';
const scratch = resolve(process.env.WERKRAUM_TEST_SCRATCH || '../../work');
const key = () => uid();
const lookup = (state, name) => state.vehicles.find((x) => x.name === name);
const fixtures = ['Außen', 'Laderaum', 'Materialschubladen'];
function decodedPdfStreams(pdf){
  const source=pdf.toString('latin1'),streams=[];
  const pattern=/\d+ 0 obj([\s\S]*?)stream\r?\n/g;
  let match;
  while((match=pattern.exec(source))){
    const length=Number(match[1].match(/\/Length\s+(\d+)(?!\s+0\s+R)/)?.[1]);
    if(!Number.isFinite(length))continue;
    const start=pattern.lastIndex,end=source.indexOf('endstream',start+length);
    if(end<0)break;
    const bytes=pdf.subarray(start,start+length);
    try{streams.push(match[1].includes('/FlateDecode')?inflateSync(bytes).toString('latin1'):bytes.toString('latin1'));}catch{}
    pattern.lastIndex=end+9;
  }
  return streams.join('\n');
}
function parseSemicolonCsv(source){
  const text=source.replace(/^\uFEFF/,'');
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){
      if(ch==='"'&&text[i+1]==='"'){cell+='"';i++;}
      else if(ch==='"')quoted=false;
      else cell+=ch;
    }else if(ch==='"')quoted=true;
    else if(ch===';'){row.push(cell);cell='';}
    else if(ch==='\r'&&text[i+1]==='\n'){row.push(cell);rows.push(row);row=[];cell='';i++;}
    else cell+=ch;
  }
  if(row.length||cell!==''){row.push(cell);rows.push(row);}
  return rows;
}
const request = async (path, opts = {}) => {
  const r = await fetch(url + '/api/' + path, {
    ...opts,
    headers: { Origin: base, ...opts.headers },
  });
  const data = (r.headers.get('content-type') || '').includes(
    'application/json',
  )
    ? await r.json()
    : Buffer.from(await r.arrayBuffer());
  return {
    status: r.status,
    data,
    cookie: r.headers.get('set-cookie')?.split(';')[0],
  };
};
const client = (cookie) => ({
  get: (k) => request(k, { headers: { Cookie: cookie } }),
  post: (k, p) =>
    request(k, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(p),
    }),
  act: (k, p) =>
    request('action/' + k, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: key(), ...p }),
    }),
});
const success = (r) => {
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};
const sign = async (email, credential = password) => {
  const r = await client('').post('login', { email, password: credential });
  success(r);
  return client(r.cookie);
};
const img = async () =>
  'data:image/png;base64,' +
  (await readFile(new URL('../public/example.png', import.meta.url))).toString(
    'base64',
  );
const logo = async () =>
  'data:image/png;base64,' +
  (
    await sharp({
      create: {
        width: 18,
        height: 12,
        channels: 4,
        background: { r: 40, g: 76, b: 214, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer()
  ).toString('base64');

test('Wochenansicht trennt über Mitternacht und zählt Berliner Zeitumstellung', () => {
  const range = weekRange('2026-03-29');
  assert.equal(range.monday, '2026-03-23');
  assert.equal(range.limits[7] - range.limits[6], 23 * 3600000);
  const monday = weekRange('2026-03-30');
  const stamp = (event, at) => ({
    event,
    at: berlinInput(at),
    location: 'office',
  });
  const first = weeklyTotals(
    monday,
    {
      before: stamp('arrive', '2026-03-29T23:30'),
      stamps: [
        stamp('pause', '2026-03-30T00:15'),
        stamp('resume', '2026-03-30T00:45'),
        stamp('leave', '2026-03-30T01:30'),
      ],
    },
    monday.limits[7],
  )[0];
  assert.deepEqual(
    [first.working, first.paused, first.stamps.length],
    [60 * 60000, 30 * 60000, 3],
  );
  assert.throws(() => weekRange('2026-02-30'));
});

test(
  'PostgreSQL-Abnahme mit getrennten Konten und Neustart',
  { skip: !DB, timeout: 90000 },
  async (t) => {
    const storage = await mkdtemp(join(scratch, 'integration-uploads-'));
    let proc,
      errors = '';
    async function start() {
      proc = spawn(process.execPath, [app], {
        windowsHide: true,
        env: {
          ...process.env,
          APP_MODE: 'local-test',
          BASE_URL: base,
          DATABASE_URL: DB,
          UPLOAD_DIR: storage,
          APP_BIND: '127.0.0.1',
          INTERNAL_PORT: String(runPort),
          ENABLE_DEMO: 'true',
        },
      });
      proc.stderr.on('data', (x) => (errors += x));
      proc.on('error', (x) => (errors += x));
      for (let i = 0; i < 70; i++) {
        try {
          if ((await request('health')).status === 200) return;
        } catch {}
        if (proc.exitCode != null) break;
        await pause(150);
      }
      throw new Error('Serverstart fehlgeschlagen: ' + errors);
    }
    async function stop() {
      if (proc && proc.exitCode == null && proc.signalCode == null) {
        const exit = once(proc, 'exit');
        proc.kill();
        await exit;
      }
    }
    t.after(stop);
    await start();
    const admin = await sign('admin@example.test'),
      lena = await sign('team@example.test'),
      jan = await sign('test2@example.test');
    const fleet = success(await lena.get('state')),
      a0 = success(await admin.get('state')),
      v = lookup(fleet, 'Bus 03'),
      v2 = lookup(fleet, 'Bus 07');
    assert.deepEqual(
      findVehicles(fleet.vehicles, '980').map((x) => x.plate),
      ['GÖ-DE 980', 'GÖ-DE 1980'],
    );
    assert.equal(v2.material.length, 6);
    assert.equal(a0.materials.catalog.find((m)=>m.name==='Fluchtstäbe').category,'Vermessungsgeräte');
    assert.ok(a0.materials.categories.some((category)=>category.name==='Vermessungszubehör'));
    assert.equal(fleet.trips.length, 0);
    assert.equal(a0.trips[0].driverName, 'Jan Weber');
    const qr = success(await admin.get('qr/' + v.id)),
      decoded = await sharp(qr)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    assert.equal(
      jsQR(
        new Uint8ClampedArray(decoded.data),
        decoded.info.width,
        decoded.info.height,
      ).data,
      base + '/?v=' + v.qr,
    );
    assert.equal((await lena.get('qr/' + v.id)).status, 403);
    assert.equal((await client('').get(v.photos[0].slice(5))).status, 401);
    const take = { vehicle: v.id, km: 48210, key: key() };
    const [l, j] = await Promise.all([
      lena.act('take', take),
      jan.act('take', { ...take, key: key() }),
    ]);
    assert.deepEqual([l.status, j.status].sort(), [200, 409]);
    const driver = l.status === 200 ? lena : jan,
      next = l.status === 200 ? jan : lena;
    success(await driver.act('take', take)); // idempotent replay
    const current = success(await driver.get('state')).active;
    assert.equal(current.km, 48210);
    assert.equal((await next.get('state')).data.active, null);
    const job = fleet.jobs[0].id;
    success(await driver.act('start', { use: current.id, job }));
    assert.ok(success(await driver.get('state')).active.trip);
    assert.equal(
      (
        await driver.act('return', {
          use: current.id,
          vehicle: v.id,
          km: 48275,
        })
      ).status,
      409,
    );
    success(await driver.act('end', { use: current.id }));
    success(await driver.act('start', { use: current.id }));
    success(await driver.act('end', { use: current.id }));
    const uploads = {};
    const bytes = await img(),
      retryKey = key();
    await rename(storage, storage + '-unavailable');
    try {
      assert.equal(
        (
          await driver.post('upload', {
            kind: 'photo',
            key: retryKey,
            data: bytes,
          })
        ).status,
        503,
      );
    } finally {
      await rename(storage + '-unavailable', storage);
    }
    const first = success(
      await driver.post('upload', {
        kind: 'photo',
        key: retryKey,
        data: bytes,
      }),
    ).url;
    assert.equal(
      success(
        await driver.post('upload', {
          kind: 'photo',
          key: retryKey,
          data: bytes,
        }),
      ).url,
      first,
    );
    assert.equal((await next.get(first.slice(5))).status, 404);
    uploads[fixtures[0]] = first;
    for (const slot of fixtures.slice(1))
      uploads[slot] = success(
        await driver.post('upload', { kind: 'photo', key: key(), data: bytes }),
      ).url;
    assert.equal(
      (
        await driver.act('return', {
          use: current.id,
          vehicle: v.id,
          km: 48275,
          photos: {},
        })
      ).status,
      400,
    );
    const endOdo = success(
      await driver.post('upload', { kind: 'photo', key: key(), data: bytes }),
    ).url;
    assert.equal(
      (
        await driver.act('return', {
          use: current.id,
          vehicle: v.id,
          km: 48209,
          reason: 'Tacho wurde ersetzt',
        })
      ).status,
      409,
    );
    assert.equal(
      success(await admin.get('state')).pending.filter((x) => !x.resolved)
        .length,
      1,
    );
    const checkpoint = {
      use: current.id,
      vehicle: v.id,
      km: 48275,
      photos: uploads,
      changes: [],
      odo: endOdo,
      key: key(),
    };
    success(await driver.act('return', checkpoint));
    success(await driver.act('return', checkpoint));
    const history = success(await admin.get('state')),
      record = history.returns.find((r) => r.id === current.id);
    assert.equal(record.endKm - record.startKm, 65);
    assert.equal(record.material.find((x) => x.name === 'Fluchtstäbe').qty, 2);
    assert.equal(history.trips.filter((x) => x.vehicle === v.id).length, 3);
    assert.equal(
      success(await next.get('state')).trips.some(
        (x) => x.id === history.trips[0].id,
      ),
      false,
    );
    assert.equal(
      success(await next.get('state')).damages.some(
        (x) => x.description === 'Kratzer hinten rechts',
      ),
      true,
    );
    assert.equal((await next.get(first.slice(5))).status, 200);
    assert.equal((await next.get(endOdo.slice(5))).status, 404);
    assert.equal((await next.get(v.photos[0].slice(5))).status, 404);
    const low = {
      vehicle: v.id,
      km: 48274,
      reason: 'Ablesung weicht ab',
      key: key(),
    };
    assert.equal((await next.act('take', low)).status, 409);
    const review = success(await admin.get('state')).pending.find(
      (x) => x.proposed === 48274,
    );
    success(
      await admin.act('resolve', {
        id: review.id,
        reason: 'Ablesung am Fahrzeug durch Büro geprüft',
      }),
    );
    success(await next.act('take', low));
    assert.ok(success(await next.get('state')).active);
    const initialBus07=lookup(success(await driver.get('state')),'Bus 07').material;
    success(
      await driver.act('inventory', {
        vehicle: v2.id,
        notes: 'Startbestand erfasst; Ist-Menge bestätigt.',
        expectedItems: initialBus07.map(({name,unit,target,suggestedTarget,qty})=>({name,unit,target:target??null,suggestedTarget:suggestedTarget??null,qty:qty??null})),
        items: initialBus07.map((m)=>({...m,qty:m.name==='Stative'?2:m.qty,suggestedTarget:m.name==='Stative'?5:m.suggestedTarget,
          expectedQty:m.qty??null,state:m.name==='Stative'?'gebraucht':m.state||''})),
      }),
    );
    assert.equal(lookup(success(await driver.get('state')), 'Bus 07').material.find(m=>m.name==='Stative').target,3);
    assert.equal(lookup(success(await driver.get('state')), 'Bus 07').material.find(m=>m.name==='Stative').suggestedTarget,5);
    const projectItems = lookup(
      success(await admin.get('state')),
      'Bus 07',
    ).material;
    success(
      await admin.act('saveMaterial', {
        vehicle: v2.id,
        items: projectItems.map((m) => ({ ...m, target: m.suggestedTarget??m.target })),
      }),
    );
    const confirmed = lookup(success(await driver.get('state')), 'Bus 07')
      .material.find(m=>m.name==='Stative');
    assert.deepEqual(
      [confirmed.qty, confirmed.target, confirmed.suggestedTarget],
      [2, 5, null],
    );
    assert.ok(confirmed.materialId);
    success(await admin.act('saveMaterialCategory',{name:'Phase-6-Tests',sortOrder:90}));
    const categoryId=success(await admin.get('state')).materials.categories.find(x=>x.name==='Phase-6-Tests').id;
    const materialImage=await sharp({create:{width:8,height:8,channels:3,background:'#345678'}}).png().toBuffer();
    const uploadedMaterialImage=success(await admin.post('upload',{kind:'material_image',key:key(),data:'data:image/png;base64,'+materialImage.toString('base64')})).url;
    const catalogPayload={name:'Prüfmaterial Phase 6',categoryId,unit:'Meter',precision:2,articleNumber:'PH6-'+uid().slice(0,8),description:'Testkatalogeintrag',image:uploadedMaterialImage,active:true};
    success(await admin.act('saveMaterialCatalog',catalogPayload));
    const catalogId=success(await admin.get('state')).materials.catalog.find(x=>x.name==='Prüfmaterial Phase 6').id;
    assert.equal((await admin.get('file/'+uploadedMaterialImage.slice('/api/file/'.length))).status,200);
    assert.equal((await lena.get('file/'+uploadedMaterialImage.slice('/api/file/'.length))).status,404);
    assert.equal((await admin.act('saveMaterialCategory',{id:categoryId,name:'Phase-6-Tests',sortOrder:90,archived:true})).status,409);
    assert.equal((await lena.act('saveMaterialCategory',{name:'Unberechtigte Kategorie',sortOrder:1})).status,403);
    assert.equal((await admin.act('saveMaterialCatalog',{...catalogPayload,name:'Ungültige Präzision',precision:4})).status,400);
    success(await admin.act('saveMaterialCatalog',{...catalogPayload,id:catalogId,image:undefined,active:false,archived:true}));
    success(await admin.act('saveMaterialCategory',{id:categoryId,name:'Phase-6-Tests',sortOrder:90,archived:true}));
    assert.equal((await driver.act('saveMaterialCatalog',{name:'Unberechtigt',category:'Test',unit:'Stk.',precision:0})).status,403);
    success(await admin.act('materialMovement',{kind:'correction',vehicle:v2.id,materialId:confirmed.materialId,
      expectedQty:2,quantity:10,reason:'Isolierter Integrationstest'}));
    assert.equal((await admin.act('materialMovement',{kind:'correction',vehicle:v2.id,materialId:confirmed.materialId,
      expectedQty:10,quantity:8,reason:''})).status,400);
    const withdrawals=await Promise.all([
      lena.act('materialMovement',{kind:'withdrawal',vehicle:v2.id,materialId:confirmed.materialId,expectedQty:10,quantity:7,purpose:'consumption',reason:'Parallele Entnahme A'}),
      jan.act('materialMovement',{kind:'withdrawal',vehicle:v2.id,materialId:confirmed.materialId,expectedQty:10,quantity:7,reason:'Parallele Entnahme B'}),
    ]);
    assert.deepEqual(withdrawals.map(x=>x.status).sort(),[200,409]);
    let materialState=success(await admin.get('state'));
    let stock=lookup(materialState,'Bus 07').material.find(x=>x.materialId===confirmed.materialId);
    assert.equal(stock.qty,3);
    const idemKey=key(),refill={kind:'refill',vehicle:v2.id,materialId:confirmed.materialId,expectedQty:3,quantity:1,reason:'Idempotenztest',key:idemKey};
    success(await jan.act('materialMovement',refill));
    success(await jan.act('materialMovement',refill));
    materialState=success(await admin.get('state'));
    stock=lookup(materialState,'Bus 07').material.find(x=>x.materialId===confirmed.materialId);
    assert.equal(stock.qty,4);
    assert.equal(materialState.materials.movements.filter(x=>x.reason==='Idempotenztest').length,1);
    const inventoryVehicle=lookup(materialState,'Bus 07');
    const expectedItems=inventoryVehicle.material.map(({name,unit,target,suggestedTarget,qty})=>({name,unit,target:target??null,suggestedTarget:suggestedTarget??null,qty:qty??null}));
    const inventoryItems=inventoryVehicle.material.map(x=>({name:x.name,unit:x.unit,target:x.target,suggestedTarget:x.suggestedTarget,qty:x.qty==null?null:x.qty+(x.name==='Stative'?1:0),expectedQty:x.qty??null,state:x.state}));
    const raced=await Promise.all([
      lena.act('inventory',{vehicle:v2.id,expectedItems,items:inventoryItems}),
      jan.act('materialMovement',{kind:'refill',vehicle:v2.id,materialId:confirmed.materialId,expectedQty:4,quantity:1,reason:'Bestandsaufnahme-Rennen'}),
    ]);
    assert.deepEqual(raced.map(x=>x.status).sort(),[200,409]);
    materialState=success(await admin.get('state'));
    stock=lookup(materialState,'Bus 07').material.find(x=>x.materialId===confirmed.materialId);
    assert.equal(stock.qty,5);
    const bus03=lookup(materialState,'Bus 03');
    success(await admin.act('saveMaterial',{vehicle:v.id,items:bus03.material.map(x=>({...x}))}));
    let bus03After=lookup(success(await admin.get('state')),'Bus 03');
    const expected03=bus03After.material.map(({name,unit,target,suggestedTarget,qty})=>({name,unit,target:target??null,suggestedTarget:suggestedTarget??null,qty:qty??null}));
    success(await admin.act('inventory',{vehicle:v.id,expectedItems:expected03,items:bus03After.material.map(x=>({name:x.name,unit:x.unit,target:x.target,suggestedTarget:x.suggestedTarget,qty:x.name==='Stative'?0:x.qty,expectedQty:x.qty??null,state:x.state||''}))}));
    materialState=success(await admin.get('state'));
    const bus03Stativ=lookup(materialState,'Bus 03').material.find(x=>x.name==='Stative');
    assert.ok(bus03Stativ.lastConfirmedAt,'Die bestätigte Bestandsmenge hat einen eigenen Zeitpunkt.');
    const bus07Nails=lookup(materialState,'Bus 07').material.find(x=>x.name==='Vermessungsnägel');
    assert.equal(bus07Nails.qty,null);
    assert.equal(bus07Nails.lastConfirmedAt,null,'Eine nicht erfasste Position darf keine Bestätigungszeit erhalten.');
    const legacySnapshotDb=new pg.Client({connectionString:DB});
    await legacySnapshotDb.connect();
    let legacyEventAt;
    try{
      const legacyEvent=await legacySnapshotDb.query(`INSERT INTO vehicle_inventory_events
        (vehicle,account,account_name,recorded_at,snapshot,previous_snapshot,notes,origin)
        SELECT e.vehicle,e.account,e.account_name,clock_timestamp()+interval '100 years',
          (SELECT jsonb_agg(CASE WHEN item->>'name'='Stative' THEN jsonb_set(item,'{materialId}','"legacy-mat-demo-2"'::jsonb) ELSE item END)
            FROM jsonb_array_elements(e.snapshot) item),e.previous_snapshot,
          'Legacy name-only inventory snapshot regression fixture','manual'
        FROM vehicle_inventory_events e WHERE e.id=(SELECT id FROM vehicle_inventory_events
          WHERE vehicle=$1 AND snapshot @> '[{"name":"Stative"}]'::jsonb
          ORDER BY recorded_at DESC,id DESC LIMIT 1) RETURNING recorded_at`,[v.id]);
      assert.equal(legacyEvent.rowCount,1,'Isolierter Legacy-Snapshot mit früherer Material-ID ist vorhanden.');
      legacyEventAt=legacyEvent.rows[0].recorded_at;
    } finally { await legacySnapshotDb.end(); }
    const legacyState=success(await admin.get('state'));
    const legacyStative=lookup(legacyState,'Bus 03').material.find(x=>x.name==='Stative');
    assert.ok(legacyStative.lastConfirmedAt,'UI-Zeitpunkt wird bei älteren Material-IDs über den eindeutigen Namen gefunden.');
    assert.ok(Date.parse(legacyStative.lastConfirmedAt)>=Date.parse(legacyEventAt),
      'Der neue Legacy-Snapshot ohne Material-ID wird als letzte bestätigte Menge erkannt.');
    const legacyOverview=success(await admin.get('materials/report?kind=overview&format=json'));
    const lastConfirmedColumn=legacyOverview.columns.indexOf('Letzte Bestätigung am');
    const legacyOverviewStative=legacyOverview.rows.find(row=>row[0]==='Bus 03'&&row[2]==='Stative');
    assert.ok(legacyOverviewStative);
    assert.notEqual(legacyOverviewStative[lastConfirmedColumn],'Keine bestätigte Menge',
      'Aktueller Materialbericht findet den letzten bestätigten Legacy-Bestand wieder.');
    const transferDb=new pg.Client({connectionString:DB});
    await transferDb.connect();
    try{
      await transferDb.query(`CREATE FUNCTION phase6_fail_transfer_insert() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.reason='Atomic transfer rollback test' THEN RAISE EXCEPTION 'Injected transfer failure' USING ERRCODE='P0001'; END IF; RETURN NEW; END $$`);
      await transferDb.query('CREATE TRIGGER phase6_fail_transfer_insert BEFORE INSERT ON material_movements FOR EACH ROW EXECUTE FUNCTION phase6_fail_transfer_insert()');
      const failedTransfer=await admin.act('materialMovement',{kind:'transfer',vehicle:v2.id,relatedVehicle:v.id,materialId:confirmed.materialId,expectedQty:5,expectedRelatedQty:0,quantity:2,reason:'Atomic transfer rollback test'});
      assert.equal(failedTransfer.status,503);
      const afterFailedTransfer=success(await admin.get('state'));
      assert.deepEqual([
        lookup(afterFailedTransfer,'Bus 07').material.find(x=>x.materialId===confirmed.materialId).qty,
        lookup(afterFailedTransfer,'Bus 03').material.find(x=>x.materialId===confirmed.materialId).qty,
      ],[5,0]);
      assert.equal((await transferDb.query("SELECT count(*)::integer AS count FROM material_movements WHERE reason='Atomic transfer rollback test'")).rows[0].count,0);
    } finally {
      await transferDb.query('DROP TRIGGER IF EXISTS phase6_fail_transfer_insert ON material_movements');
      await transferDb.query('DROP FUNCTION IF EXISTS phase6_fail_transfer_insert()');
      await transferDb.end();
    }
    const transfers=await Promise.all([
      admin.act('materialMovement',{kind:'transfer',vehicle:v2.id,relatedVehicle:v.id,materialId:confirmed.materialId,expectedQty:5,expectedRelatedQty:0,quantity:4,reason:'Testumbuchung'}),
    ]);
    assert.equal(transfers[0].status,200);
    materialState=success(await admin.get('state'));
    const afterTransfer07=lookup(materialState,'Bus 07').material.find(x=>x.materialId===confirmed.materialId);
    const afterTransfer03=lookup(materialState,'Bus 03').material.find(x=>x.materialId===confirmed.materialId);
    assert.deepEqual([afterTransfer07.qty,afterTransfer03.qty],[1,4]);
    const opposite=await Promise.all([
      admin.act('materialMovement',{kind:'transfer',vehicle:v2.id,relatedVehicle:v.id,materialId:confirmed.materialId,expectedQty:1,expectedRelatedQty:4,quantity:1,reason:'Transfer gleichzeitig vorwärts'}),
      admin.act('materialMovement',{kind:'transfer',vehicle:v.id,relatedVehicle:v2.id,materialId:confirmed.materialId,expectedQty:4,expectedRelatedQty:1,quantity:1,reason:'Transfer gleichzeitig rückwärts'}),
    ]);
    assert.deepEqual(opposite.map(x=>x.status).sort(),[200,409]);
    materialState=success(await admin.get('state'));
    const final07=lookup(materialState,'Bus 07').material.find(x=>x.materialId===confirmed.materialId).qty;
    const final03=lookup(materialState,'Bus 03').material.find(x=>x.materialId===confirmed.materialId).qty;
    assert.equal(final07+final03,5);
    assert.ok(final07>=0&&final03>=0);
    const oldCompanyName=success(await admin.get('state')).companyName||'';
    success(await admin.act('organization',{name:'Fiktivwerk Material GmbH'}));
    const materialLogoUrl=success(await admin.post('upload',{key:key(),data:await logo(),kind:'logo'})).url;
    success(await admin.act('logo',{url:materialLogoUrl}));
    for(const kind of ['overview','shortages','movements','inventory','vehicle']){
      const report=success(await admin.get('materials/report?kind='+kind+'&format=json'));
      assert.equal(report.companyName,'Fiktivwerk Material GmbH',kind);
      assert.equal(report.isDemo,true,kind);
      assert.ok(report.logo,kind+' muss das hinterlegte Logo führen.');
      assert.equal(kind==='movements'?report.summary.movementCount:report.summary.positions,report.rows.length,kind+' summary rows');
      const pdf=await admin.get('materials/report?kind='+kind+'&format=pdf');
      assert.equal(pdf.status,200,kind);assert.equal(pdf.data.subarray(0,5).toString('ascii'),'%PDF-');
      assert.match(pdf.data.toString('latin1'),/\/Subtype\s*\/Image/,kind+' enthält das hinterlegte Testlogo.');
      const pdfPage=decodedPdfStreams(pdf.data);
      assert.ok(pdfPage.includes(Buffer.from(report.companyName,'ascii').toString('hex')),kind+' PDF platziert den konfigurierten Firmennamen.');
      assert.match(pdfPage,/\/I\d+ Do/,kind+' PDF platziert das hinterlegte Firmenlogo auf der Seite.');
      const csv=await admin.get('materials/report?kind='+kind+'&format=csv');
      assert.equal(csv.status,200,kind);assert.equal(csv.data.subarray(0,3).toString('utf8'),'\uFEFF');
      assert.match(csv.data.toString('utf8'),/DEMO · BEISPIELDOKUMENT/,kind);
      const expectedCsv=[
        ['DEMO · BEISPIELDOKUMENT','Alle Angaben sind fiktive Beispieldaten',...Array(Math.max(0,report.columns.length-2)).fill('')],
        report.columns,
        ...report.rows.map(row=>row.map(value=>String(value??''))),
      ];
      assert.deepEqual(parseSemicolonCsv(csv.data.toString('utf8')),expectedCsv,
        kind+' CSV-Fachwerte stimmen zeilen- und spaltenweise mit dem Berichtsdatenstrom überein.');
      assert.ok(pdfPage.includes(Buffer.from('Bus 03','ascii').toString('hex')),kind+' PDF enthält die zugehörigen Fahrzeugdaten.');
      if(kind==='movements'){
        const unit=report.columns.indexOf('Einheit');
        assert.ok(unit>=0);
        assert.ok(report.rows.some(row=>row[unit]==='Stk.'||row[unit]==='Dosen'));
      }
      if(kind==='inventory'){
        const qty=report.columns.indexOf('Aktuell gezählt'),status=report.columns.indexOf('Bestandsstatus'),last=report.columns.indexOf('Letzte bestätigte Menge am');
        const unknown=report.rows.find(row=>String(row[1]).includes('Bus 07')&&row[2]==='Vermessungsnägel'&&row[qty]==='Nicht erfasst');
        assert.ok(unknown,'Historische Position mit nicht erfasster Menge bleibt sichtbar.');
        assert.equal(unknown[status],'Nicht erfasst');
        assert.equal(unknown[last],'Keine bestätigte Menge');
        assert.notEqual(unknown[qty],'0');
      }
    }
    success(await admin.act('logo',{url:null}));
    success(await admin.act('organization',{name:oldCompanyName}));
    const noLogo=await admin.get('materials/report?kind=overview&format=pdf');
    assert.equal(noLogo.status,200);
    assert.doesNotMatch(noLogo.data.toString('latin1'),/\/Subtype\s*\/Image/,'Ohne Logo wird kein Bild erfunden.');
    const employeeMaterialReport=await lena.get('materials/report?kind=overview&format=json');
    assert.equal(employeeMaterialReport.status,200);
    const employeeMovements=success(await lena.get('materials/report?kind=movements&format=json'));
    const actorColumn=employeeMovements.columns.indexOf('Mitarbeiter');
    assert.ok(actorColumn>=0);
    assert.ok(employeeMovements.rows.every(r=>r[actorColumn]==null||r[actorColumn]===''));
    success(
      await admin.act('saveUser', {
        name: 'Uhrzeit Test',
        email: 'uhrzeit@example.test',
        role: 'employee',
        password,
      }),
    );
    const clockUser = await sign('uhrzeit@example.test');
    const from = new Date(Date.now() - 3600000).toISOString(),
      started = new Date(Date.parse(from) + 600000).toISOString(),
      ended = new Date(Date.parse(from) + 1800000).toISOString();
    success(
      await clockUser.act('take', { vehicle: v2.id, km: 37110, time: from }),
    );
    const use2 = success(await clockUser.get('state')).active.id;
    assert.equal(
      (
        await clockUser.act('start', {
          use: use2,
          time: new Date(Date.parse(from) - 1000).toISOString(),
        })
      ).status,
      400,
    );
    success(await clockUser.act('start', { use: use2, time: started }));
    success(await clockUser.act('end', { use: use2, time: ended, job }));
    const timed = success(await clockUser.get('state')).trips.find(
      (t) => t.start === started,
    );
    assert.equal(timed.end, ended);
    success(
      await admin.act('correctTrip', {
        id: timed.id,
        start: started,
        end: new Date(Date.parse(ended) + 60000).toISOString(),
        reason: 'Uhrzeit im Büro berichtigt',
      }),
    );
    assert.ok(
      success(await admin.get('state')).audits.some(
        (a) => a.kind === 'trip-time' && a.subject === timed.id,
      ),
    );
    success(
      await admin.act('correctKm', {
        id: record.id,
        startKm: 48210,
        endKm: 48275,
        reason: 'Kilometerstand am Tacho geprüft',
      }),
    );
    const personal = { mode: 'dark', palette: key(), custom: [] };
    personal.custom.push({
      id: personal.palette,
      name: 'Werkstatt',
      base: 'ink',
      colors: {
        light: { bg: '#f3f1ec' },
        dark: { accent: '#b97720', bg: '#484858' },
      },
    });
    success(await lena.act('profileLook', { look: personal }));
    assert.deepEqual(
      success(await (await sign('team@example.test')).get('state')).appearance,
      personal,
    );
    assert.equal(success(await jan.get('state')).appearance.palette, 'ink');
    const logoData = await logo();
    assert.equal(
      (
        await driver.post('upload', {
          key: key(),
          data: logoData,
          kind: 'logo',
        })
      ).status,
      403,
    );
    const logoURL = success(
      await admin.post('upload', { key: key(), data: logoData, kind: 'logo' }),
    ).url;
    success(await admin.act('logo', { url: logoURL }));
    assert.deepEqual(
      success(await driver.get(logoURL.slice(5))),
      Buffer.from(logoData.split(',')[1], 'base64'),
    );
    assert.equal((await client('').get(logoURL.slice(5))).status, 401);
    assert.equal((await driver.act('logo', { url: null })).status, 403);
    // Restrict the account in both projected records and direct protected downloads.

    const restricted = success(await admin.get('state')).users.find(
      (x) => x.id === fleet.user.id,
    );
    success(await admin.act('saveUser', { ...restricted, access: [v2.id] }));
    const restrictedState = success(await lena.get('state'));
    assert.equal(
      restrictedState.damages.some((d) => d.vehicle === v.id),
      false,
    );
    assert.equal((await lena.get(first.slice(5))).status, 404);
    await stop();
    if (process.env.WERKRAUM_TEST_PG_CTL)
      execFileSync(
        process.env.WERKRAUM_TEST_PG_CTL,
        [
          '-D',
          process.env.WERKRAUM_TEST_PG_DATA,
          '-m',
          'fast',
          '-w',
          'restart',
        ],
        { stdio: 'ignore', windowsHide: true },
      );
    await start();
    assert.equal(success(await admin.get('state')).logo, logoURL);
    assert.deepEqual(success(await lena.get('state')).appearance, personal);
    assert.deepEqual(
      success(await admin.get(logoURL.slice(5))),
      Buffer.from(logoData.split(',')[1], 'base64'),
    );
    assert.deepEqual(
      success(await admin.get(first.slice(5))),
      Buffer.from(bytes.split(',')[1], 'base64'),
    );
    assert.equal(
      success(await admin.get('state')).returns.find((x) => x.id === current.id)
        .endKm,
      48275,
    );
    success(await admin.act('logo', { url: null }));
    assert.equal(success(await driver.get('state')).logo, null);
    assert.equal((await driver.get(logoURL.slice(5))).status, 404);
    const priorWorkStampCount=success(await lena.get('state')).workStamps.length;
    const priorTeamStampCount=success(await admin.get('state')).teamWorkStamps.length;
    const arrive = { key: key(), event: 'arrive', location: 'office' };
    const concurrent = await Promise.all([
      lena.act('workStamp', arrive),
      lena.act('workStamp', { event: 'arrive', location: 'field' }),
    ]);
    assert.deepEqual(
      concurrent.map((result) => result.status).sort(),
      [200, 409],
    );
    const workStampsAfterRace=success(await lena.get('state')).workStamps;
    const entered = workStampsAfterRace[0].location;
    assert.equal(workStampsAfterRace.length,priorWorkStampCount+1);
    const moved = entered === 'office' ? 'field' : 'office';
    success(
      await lena.act('workStamp', { event: 'location', location: moved }),
    );
    success(await lena.act('workStamp', { event: 'pause' }));
    assert.equal(
      (await lena.act('workStamp', { event: 'location', location: entered }))
        .status,
      409,
    );
    success(await lena.act('workStamp', { event: 'resume' }));
    success(await lena.act('workStamp', { event: 'leave' }));
    const work = success(await lena.get('state'));
    assert.deepEqual(
      work.workStamps.slice(0,5).map((entry) => entry.event),
      ['leave', 'resume', 'pause', 'location', 'arrive'],
    );
    assert.equal(work.workStamps[0].location, moved);
    assert.deepEqual(success(await jan.get('state')).workStamps, []);
    assert.deepEqual(work.teamWorkStamps, []);
    assert.equal(success(await admin.get('state')).teamWorkStamps.length, priorTeamStampCount+5);
    const staff = success(await admin.get('state')).users.find(
      (u) => u.id === fleet.user.id,
    );
    const reset = 'Fiktives-Startpasswort-24!';
    const own = 'Fiktives-Ersatzpasswort-25!';
    assert.equal(
      (
        await jan.act('setPassword', {
          id: staff.id,
          password: reset,
          confirm: reset,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await lena.act('setPassword', {
          current: password,
          password: reset,
          confirm: own,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await lena.act('setPassword', {
          current: 'falsch',
          password: own,
          confirm: own,
        })
      ).status,
      403,
    );
    assert.equal(
      success(
        await admin.act('setPassword', {
          id: staff.id,
          password: reset,
          confirm: reset,
        }),
      ).reauthenticate,
      false,
    );
    assert.equal(success(await lena.get('state')).user, null);
    assert.equal(
      (await client('').post('login', { email: staff.email, password })).status,
      401,
    );
    const resetClient = await sign(staff.email, reset);
    assert.equal(
      success(
        await resetClient.act('setPassword', {
          current: reset,
          password: own,
          confirm: own,
        }),
      ).reauthenticate,
      true,
    );
    assert.equal(success(await resetClient.get('state')).user, null);
    const newClient = await sign(staff.email, own);
    await stop();
    await start();
    assert.equal(success(await newClient.get('state')).workStamps.length, priorWorkStampCount+5);
    const db = new pg.Client({ connectionString: DB });
    await db.connect();
    t.after(() => db.end());
    const countEvent=(await db.query("SELECT id,snapshot,previous_snapshot,notes,origin,account_name FROM vehicle_inventory_events WHERE notes='Startbestand erfasst; Ist-Menge bestätigt.' ORDER BY recorded_at DESC LIMIT 1")).rows[0];
    assert.ok(countEvent);
    assert.equal(countEvent.origin,'manual');
    assert.equal(countEvent.account_name,'Lena Hoffmann');
    assert.equal(countEvent.notes,'Startbestand erfasst; Ist-Menge bestätigt.');
    assert.equal(countEvent.previous_snapshot.length,6);
    assert.ok(countEvent.snapshot.some(item=>item.name==='Stative'));
    await assert.rejects(db.query('UPDATE vehicle_inventory_events SET notes=notes WHERE id=$1',[countEvent.id]),/unveränderlich/);
    const loggedParallelMovement=(await db.query("SELECT reason,purpose FROM material_movements WHERE reason IN ('Parallele Entnahme A','Parallele Entnahme B') ORDER BY recorded_at DESC LIMIT 1")).rows[0];
    assert.ok(loggedParallelMovement);
    assert.equal(loggedParallelMovement.purpose,loggedParallelMovement.reason.endsWith('A')?'consumption':'other');
    assert.equal(
      success(await newClient.get('state')).workPause.enabled,
      false,
    );
    assert.equal(
      (
        await newClient.act('workPausePreferences', {
          enabled: true,
          afterMinutes: 0,
          durationMinutes: 30,
        })
      ).status,
      400,
    );
    const preferences = {
      enabled: true,
      afterMinutes: 37,
      durationMinutes: 22,
    };
    success(await newClient.act('workPausePreferences', preferences));
    assert.deepEqual(
      success(await newClient.get('state')).workPause,
      preferences,
    );
    success(
      await newClient.act('workStamp', { event: 'arrive', location: 'office' }),
    );
    assert.equal(
      success(await newClient.get('state')).workPausePlan.phase,
      'waiting',
    );
    success(await newClient.act('workStamp', { event: 'pause' }));
    assert.equal(success(await newClient.get('state')).workPausePlan, null);
    success(await newClient.act('workStamp', { event: 'leave' }));
    success(
      await newClient.act('workStamp', { event: 'arrive', location: 'field' }),
    );
    success(
      await newClient.act('workPausePreferences', {
        ...preferences,
        enabled: false,
      }),
    );
    assert.equal(success(await newClient.get('state')).workPausePlan, null);
    success(await newClient.act('workStamp', { event: 'leave' }));
    success(await newClient.act('workPausePreferences', preferences));
    success(
      await newClient.act('workStamp', { event: 'arrive', location: 'field' }),
    );
    const scheduled = success(await newClient.get('state'));
    assert.equal(
      Date.parse(scheduled.workPausePlan.dueAt) -
        Date.parse(scheduled.workStamps[0].at),
      37 * 60000,
    );
    const {
      rows: [due],
    } = await db.query(
      "UPDATE work_pause_plans SET due_at=clock_timestamp()-interval '23 minutes' WHERE account=$1 RETURNING due_at",
      [staff.id],
    );
    await db.query(
      "UPDATE work_stamps SET stamped_at=$2::timestamptz-interval '37 minutes' WHERE id=(SELECT max(id) FROM work_stamps WHERE account=$1)",
      [staff.id, due.due_at],
    );
    await stop();
    await start();
    const captured = await db.query(
      'SELECT event,location,stamped_at FROM work_stamps WHERE account=$1 AND automatic ORDER BY id',
      [staff.id],
    );
    assert.deepEqual(captured.rows, []);
    assert.equal(success(await newClient.get('state')).workPausePlan, null);
    assert.equal(success(await newClient.get('state')).workStamps[0].event,'arrive');
    assert.equal(success(await newClient.get('state')).workStamps[0].automatic,false);
    assert.equal(success(await jan.get('state')).workPause.enabled, false);
    const day = dateInput(due.due_at).slice(0, 10);
    const scoped = success(await newClient.get('work/week?day=' + day));
    assert.equal(scoped.stamps.filter((s) => s.automatic).length, 0);
    assert.ok(scoped.stamps.some((s) => s.event === 'arrive'));
    assert.deepEqual(
      success(await jan.get('work/week?day=' + day + '&account=' + staff.id))
        .stamps,
      [],
    );
    assert.equal((await newClient.get('work/week?day=2026-02-30')).status, 400);

    const employeeId = success(await jan.get('state')).user.id;
    const workHistoryQuery = 'from=2024-06-03&to=2024-06-05';
    await db.query(
      "INSERT INTO work_stamps(account,event,location,stamped_at) VALUES ($1,'arrive','office','2024-06-03T07:00Z'),($1,'leave','office','2024-06-03T11:00Z')",
      [employeeId],
    );
    assert.equal((await jan.get('work/admin')).status,403);
    assert.equal((await client('').get('work/report?' + workHistoryQuery)).status,401);
    assert.equal((await newClient.get('work/report?' + workHistoryQuery + '&accounts=' + employeeId)).status,403);
    assert.equal((await newClient.get('work/export.csv?' + workHistoryQuery + '&team=1')).status,403);
    assert.equal((await jan.act('workModel',{account:employeeId})).status,403);
    success(await admin.act('workModel',{account:employeeId,validFrom:'2024-06-01',
      name:'Teilzeit',minutes:[240,240,240,0,0,0,0],reason:'Befristetes Modell'}));
    success(await admin.act('workModel',{account:employeeId,validFrom:'2024-06-05',
      name:'Neue Teilzeit',minutes:[180,180,180,0,0,0,0],reason:'Neues Modell'}));
    success(await admin.act('workRules',{longMinutes:180,pauseAfterMinutes:180,minPauseMinutes:15,reason:'Interne Hinweise'}));
    success(await admin.act('workAdminPause',{account:employeeId,enabled:true,afterMinutes:360,durationMinutes:30,reason:'Konfiguration'}));
    const beforeCorrection = success(await jan.get('work/report?' + workHistoryQuery)).people[0];
    assert.equal(beforeCorrection.days[0].balance,0);
    assert.equal(beforeCorrection.days[1].balance,null);
    assert.equal(beforeCorrection.days[2].target,180*60000);
    assert.equal(beforeCorrection.days[0].warnings.length,2);
    const workClockOut = beforeCorrection.days[0].stamps.find((workRequest) => workRequest.event === 'leave');
    const workEdit = {account:employeeId,day:'2024-06-03',stamp:workClockOut.id,
      proposedAt:'2024-06-03T11:30:00Z',reason:'Arbeitsende korrigieren'};
    assert.equal((await newClient.act('workCorrection',workEdit)).status,403);
    success(await jan.act('workCorrection',workEdit));
    const workRequest = success(await jan.get('work/report?' + workHistoryQuery)).people[0].corrections[0];
    assert.equal(workRequest.status,'open');
    assert.equal((await jan.act('workReview',{id:workRequest.id,status:'approved'})).status,403);
    const workReviewRace = await Promise.all([
      admin.act('workReview',{id:workRequest.id,status:'approved'}),
      admin.act('workReview',{id:workRequest.id,status:'approved'}),
    ]);
    assert.deepEqual(workReviewRace.map((result) => result.status).sort(),[200,409]);
    const afterCorrection = success(await jan.get('work/report?' + workHistoryQuery)).people[0];
    assert.equal(afterCorrection.days[0].balance,30*60000);
    assert.equal(afterCorrection.days[0].stamps.at(-1).correctionId,workRequest.id);
    const originalWorkStamp = (await db.query('SELECT stamped_at FROM work_stamps WHERE id=$1',[workClockOut.id])).rows[0];
    assert.equal(originalWorkStamp.stamped_at.toISOString(),'2024-06-03T11:00:00.000Z');
    success(await jan.act('workCorrection',{account:employeeId,day:'2024-06-03',event:'arrive',location:'office',
      proposedAt:'2024-06-03T08:00:00Z',reason:'Nicht plausible zweite Ankunft'}));
    const invalidWorkRequest = success(await jan.get('work/report?' + workHistoryQuery)).people[0].corrections[0];
    assert.equal((await admin.act('workReview',{id:invalidWorkRequest.id,status:'approved'})).status,409);
    success(await admin.act('workReview',{id:invalidWorkRequest.id,status:'rejected',decision:'Reihenfolge'}));
    assert.equal(success(await jan.get('work/report?' + workHistoryQuery)).people[0].corrections[0].status,'rejected');
    await db.query("INSERT INTO work_stamps(account,event,location,stamped_at) VALUES($1,'arrive','field','2024-06-05T07:00Z')",[employeeId]);
    success(await jan.act('workCorrection',{day:'2024-06-05',event:'leave',location:'office',
      proposedAt:'2024-06-05T10:00:00Z',reason:'Fehlendes Gehen nachtragen'}));
    const addedWorkRequest = success(await jan.get('work/report?' + workHistoryQuery)).people[0].corrections[0];
    success(await admin.act('workReview',{id:addedWorkRequest.id,status:'approved'}));
    const restoredWorkDay = success(await jan.get('work/report?' + workHistoryQuery)).people[0].days[2];
    assert.equal(restoredWorkDay.balance,0);
    assert.equal(restoredWorkDay.stamps.at(-1).location,'field');
    assert.ok(success(await admin.get('work/admin')).audits.some((audit) => audit.correction === workRequest.id));
    const workCsvOutput = success(await jan.get('work/export.csv?' + workHistoryQuery)).toString('utf8');
    assert.match(workCsvOutput,/03\.06\.2024/);
    assert.match(workCsvOutput,/Genehmigt/);
    await stop();
    await start();
    assert.equal(success(await jan.get('work/report?' + workHistoryQuery)).people[0].days[0].balance,30*60000);

    const lenaId=success(await newClient.get('state')).user.id;
    assert.equal((await jan.act('organization',{name:'Unberechtigter Zugriff'})).status,403);
    success(await admin.act('organization',{name:'Testbetrieb Beispiel GmbH'}));
    assert.equal(success(await jan.get('state')).companyName,'Testbetrieb Beispiel GmbH');
    success(await admin.act('workOrder',{number:'AU-TEST-41',name:'Fiktiver Integrationstest',description:'Nur Testdaten',
      location:'Testgelände',status:'open',plannedMinutes:240,generalVisible:false,accounts:[employeeId],reason:'Testauftrag'}));
    success(await admin.act('workOrder',{number:'AU-TEST-42',name:'Nicht zugewiesener Testauftrag',status:'open',
      accounts:[lenaId],reason:'Testzuweisung'}));
    success(await admin.act('workOrder',{number:'AU-TEST-43',name:'Zweiter zugewiesener Testauftrag',status:'open',
      accounts:[employeeId],reason:'Testauftrag für auftragsübergreifende Konkurrenz'}));
    const orderData=success(await jan.get('work/orders'));
    const order=orderData.jobs.find((item)=>item.number==='AU-TEST-41');
    const orderB=orderData.jobs.find((item)=>item.number==='AU-TEST-43');
    assert.ok(order);
    assert.ok(orderB);
    assert.equal(orderData.jobs.some((item)=>item.number==='AU-TEST-42'),false);
    assert.ok(success(await admin.get('work/admin')).jobs.some((item)=>item.number==='AU-TEST-41'&&item.createdBy));
    await db.query("INSERT INTO work_stamps(account,event,location,stamped_at) VALUES($1,'arrive','office','2024-06-10T06:00Z'),($1,'leave','office','2024-06-10T14:00Z')",[employeeId]);
    const activityBase={day:'2024-06-10',job:order.id,description:'Fiktive dokumentierte Tätigkeit'};
    assert.equal((await newClient.act('workActivity',{...activityBase,account:employeeId,minutes:30})).status,403);
    assert.equal((await jan.act('workActivity',{...activityBase,minutes:-1})).status,400);
    assert.equal((await jan.act('workActivity',{...activityBase,minutes:0})).status,400);
    assert.equal((await jan.act('workActivity',{...activityBase,day:'2099-01-01',minutes:30})).status,400);
    assert.equal((await jan.act('workActivity',{...activityBase,job:success(await admin.get('work/admin')).jobs.find((item)=>item.number==='AU-TEST-42').id,minutes:30})).status,403);
    success(await jan.act('workActivity',{...activityBase,description:'Auftrag A',minutes:180}));
    success(await jan.act('workActivity',{...activityBase,description:'Auftrag B',minutes:120}));
    success(await jan.act('workActivity',{...activityBase,description:'Auftrag C',minutes:60}));
    assert.equal((await jan.act('workActivity',{...activityBase,minutes:180})).status,409);
    const competing=await Promise.all([
      jan.act('workActivity',{...activityBase,description:'Buchung Gerät 1',minutes:120}),
      jan.act('workActivity',{...activityBase,description:'Buchung Gerät 2',minutes:120}),
    ]);
    assert.deepEqual(competing.map((result)=>result.status).sort(),[200,409]);
    const activityReport=()=>jan.get('work/report?from=2024-06-10&to=2024-06-10').then(success);
    let person=(await activityReport()).people[0];
    assert.equal(person.days[0].working,480*60000);
    assert.equal(person.days[0].assignedMinutes,480);
    assert.equal(person.days[0].availableMinutes,0);
    const activityA=person.activities.find((item)=>item.description==='Auftrag A');
    success(await jan.act('workActivity',{...activityBase,id:activityA.id,description:'Auftrag A bearbeitet',minutes:180}));
    const activityC=person.activities.find((item)=>item.description==='Auftrag C');
    success(await jan.act('workActivity',{...activityBase,id:activityC.id,description:'Auftrag C angepasst',minutes:30}));

    const addShift=async(day)=>db.query("INSERT INTO work_stamps(account,event,location,stamped_at) VALUES($1,'arrive','office',$2),($1,'leave','office',$3)",
      [employeeId,day+'T06:00:00Z',day+'T14:00:00Z']);
    await addShift('2024-06-11');
    const crossOrderRace=await Promise.all([
      jan.act('workActivity',{day:'2024-06-11',job:order.id,description:'Gleichzeitig Auftrag 41',minutes:300}),
      jan.act('workActivity',{day:'2024-06-11',job:orderB.id,description:'Gleichzeitig Auftrag 43',minutes:300}),
    ]);
    assert.deepEqual(crossOrderRace.map((result)=>result.status).sort(),[200,409]);
    let raceReport=success(await jan.get('work/report?from=2024-06-11&to=2024-06-11')).people[0];
    assert.equal(raceReport.days[0].working,480*60000);
    assert.ok(raceReport.days[0].assignedMinutes<=480);

    await addShift('2024-06-12');
    success(await jan.act('workActivity',{day:'2024-06-12',job:order.id,description:'Änderungsrennen A',minutes:150}));
    success(await jan.act('workActivity',{day:'2024-06-12',job:orderB.id,description:'Änderungsrennen B',minutes:150}));
    const editDayReport=success(await jan.get('work/report?from=2024-06-12&to=2024-06-12')).people[0];
    const editA=editDayReport.activities.find((item)=>item.description==='Änderungsrennen A');
    const editB=editDayReport.activities.find((item)=>item.description==='Änderungsrennen B');
    const editRace=await Promise.all([
      jan.act('workActivity',{day:'2024-06-12',job:order.id,id:editA.id,description:'Änderungsrennen A größer',minutes:300}),
      jan.act('workActivity',{day:'2024-06-12',job:orderB.id,id:editB.id,description:'Änderungsrennen B größer',minutes:300}),
    ]);
    assert.deepEqual(editRace.map((result)=>result.status).sort(),[200,409]);
    raceReport=success(await jan.get('work/report?from=2024-06-12&to=2024-06-12')).people[0];
    assert.equal(raceReport.days[0].working,480*60000);
    assert.ok(raceReport.days[0].assignedMinutes<=480);

    await addShift('2024-06-13');
    const correctionSource=success(await jan.get('work/report?from=2024-06-13&to=2024-06-13')).people[0].days[0].stamps.find((item)=>item.event==='arrive');
    success(await jan.act('workCorrection',{day:'2024-06-13',stamp:correctionSource.id,proposedAt:'2024-06-13T05:00:00Z',reason:'Test der parallelen Arbeitszeitkorrektur'}));
    const correction=success(await jan.get('work/report?from=2024-06-13&to=2024-06-13')).people[0].corrections[0];
    const correctionActivityRace=await Promise.all([
      admin.act('workReview',{id:correction.id,status:'approved'}),
      jan.act('workActivity',{day:'2024-06-13',job:order.id,description:'Parallel zur Zeitkorrektur',minutes:510}),
    ]);
    assert.equal(correctionActivityRace[0].status,200,JSON.stringify(correctionActivityRace[0].data));
    assert.ok([200,409].includes(correctionActivityRace[1].status));
    raceReport=success(await jan.get('work/report?from=2024-06-13&to=2024-06-13')).people[0];
    assert.ok(raceReport.days[0].assignedMinutes<=Math.floor(raceReport.days[0].working/60000));

    await addShift('2024-06-14');
    const closeActivityRace=await Promise.all([
      admin.act('workPeriod',{account:employeeId,period:'2024-06',locked:true,reason:'Gleichzeitiger Monatsabschluss'}),
      jan.act('workActivity',{day:'2024-06-14',job:order.id,description:'Parallel zum Monatsabschluss',minutes:300}),
    ]);
    assert.equal(closeActivityRace[0].status,200,JSON.stringify(closeActivityRace[0].data));
    assert.ok([200,409].includes(closeActivityRace[1].status));
    raceReport=success(await jan.get('work/report?from=2024-06-14&to=2024-06-14')).people[0];
    assert.ok(raceReport.days[0].assignedMinutes<=Math.floor(raceReport.days[0].working/60000));
    assert.equal((await jan.act('workActivity',{day:'2024-06-14',job:order.id,description:'Nach Sperre',minutes:1})).status,409);

    assert.equal((await jan.act('workActivity',{...activityBase,id:activityA.id,description:'Nach Abschluss',minutes:180})).status,409);
    success(await admin.act('workPeriod',{account:employeeId,period:'2024-06',locked:false,reason:'Integrationstest Wiederöffnung'}));
    success(await jan.act('workActivityDelete',{id:activityC.id,reason:'Testlöschung'}));
    success(await admin.act('workOrder',{...order,status:'archived',reason:'Testarchivierung'}));
    assert.equal(success(await jan.get('work/orders')).jobs.some((item)=>item.id===order.id),false);
    person=(await activityReport()).people[0];
    assert.equal(person.days[0].working,480*60000);
    assert.equal(person.days[0].assignedMinutes,420);
    assert.equal(person.days[0].availableMinutes,60);
    assert.equal(person.activities.find((item)=>item.id===activityA.id).jobLabel,'AU-TEST-41 · Fiktiver Integrationstest');
    assert.ok(success(await admin.get('work/admin')).audits.filter((item)=>item.kind==='activity').length>=7);
    const activityCsv=await jan.get('work/activities.csv?from=2024-06-10&to=2024-06-10');
    assert.equal(activityCsv.status,200);
    assert.match(activityCsv.data.toString('utf8'),/Auftrag A bearbeitet/);
    assert.equal((await newClient.get('work/report.pdf?from=2024-06-10&to=2024-06-10&accounts='+employeeId)).status,403);
    const workLogoURL=success(await admin.post('upload',{key:key(),data:await logo(),kind:'logo'})).url;
    success(await admin.act('logo',{url:workLogoURL}));
    const personalPdf=await jan.get('work/report.pdf?from=2024-06-10&to=2024-06-10&kind=combined');
    assert.equal(personalPdf.status,200);
    assert.equal(personalPdf.data.subarray(0,5).toString('ascii'),'%PDF-');
    assert.match(personalPdf.data.toString('latin1'),/\/Subtype\s*\/Image/);
    const teamPdf=await admin.get('work/report.pdf?from=2024-06-10&to=2024-06-10&accounts='+employeeId+'&kind=time');
    assert.equal(teamPdf.status,200);
    assert.equal(teamPdf.data.subarray(0,5).toString('ascii'),'%PDF-');
    assert.match(teamPdf.data.toString('latin1'),/\/Subtype\s*\/Image/);
    success(await admin.act('logo',{url:null}));

    // Phase 5: serializes all fleet state changes on the vehicle row and keeps
    // the usage, odometer, maintenance and private-document data on existing tables.
    const fleetVehicle=async(suffix)=>{
      const plate=('QF-'+suffix).toUpperCase().slice(0,20),internal='FLEET-'+suffix;
      success(await admin.act('saveVehicle',{name:'Testfahrzeug '+suffix,plate,manufacturer:'Volkswagen',model:'Crafter',internalNumber:internal,
        fuelType:'Diesel',vehicleType:'Kastenwagen',adminState:'ready',requirements:[]}));
      return success(await admin.get('state')).vehicles.find(x=>x.plate===plate);
    };
    const fleetPassword='Fleet-Phase5-Test-2026!';
    const fleetEmail='fleet-'+key().slice(0,12)+'@example.test';
    success(await admin.act('saveUser',{name:'Fuhrpark Testkonto',email:fleetEmail,role:'employee',password:fleetPassword}));
    const fleetEmployee=await sign(fleetEmail,fleetPassword);
    const f1=await fleetVehicle(key().slice(0,8)),f2=await fleetVehicle(key().slice(0,8));
    assert.ok(f1&&f2);
    assert.equal((await db.query("SELECT count(*)::integer AS n FROM schema_migrations WHERE file='014_fleet_management.sql'")).rows[0].n,1);
    const sameVehicleRace=await Promise.all([
      fleetEmployee.act('take',{vehicle:f1.id,km:100,key:key()}),
      jan.act('take',{vehicle:f1.id,km:100,key:key()}),
    ]);
    assert.deepEqual(sameVehicleRace.map(x=>x.status).sort(),[200,409]);
    let fleetActive=success(await fleetEmployee.get('state')).active,janActive=success(await jan.get('state')).active;
    if(fleetActive)success(await fleetEmployee.act('return',{vehicle:f1.id,use:fleetActive.id,km:100,reason:'Gleichzeitigkeitstest',photos:{},changes:[]}));
    if(janActive?.vehicle===f1.id)success(await jan.act('return',{vehicle:janActive.vehicle,use:janActive.id,km:100,reason:'Gleichzeitigkeitstest',photos:{},changes:[]}));

    const sameDriverRace=await Promise.all([
      fleetEmployee.act('take',{vehicle:f1.id,km:100,key:key()}),
      fleetEmployee.act('take',{vehicle:f2.id,km:100,key:key()}),
    ]);
    assert.deepEqual(sameDriverRace.map(x=>x.status).sort(),[200,409]);
    fleetActive=success(await fleetEmployee.get('state')).active;
    if(fleetActive)success(await fleetEmployee.act('return',{vehicle:fleetActive.vehicle,use:fleetActive.id,km:100,reason:'Ein Mitarbeiter darf nur eine aktive Übernahme haben.',photos:{},changes:[]}));

    success(await admin.act('vehicleState',{vehicle:f1.id,state:'blocked',reason:'Sicherheitstest Sperre'}));
    assert.equal((await fleetEmployee.act('take',{vehicle:f1.id,km:100,key:key()})).status,409);
    assert.equal(success(await admin.get('fleet/vehicle/'+f1.id)).vehicle.adminState,'blocked');
    success(await admin.act('vehicleState',{vehicle:f1.id,state:'ready',reason:'Sicherheitstest Freigabe'}));

    success(await fleetEmployee.act('take',{vehicle:f1.id,km:48275,reason:'Testfahrt mit bestätigtem Ausgangsstand',key:key()}));
    fleetActive=success(await fleetEmployee.get('state')).active;
    const parallelReturnAndBlock=await Promise.all([
      fleetEmployee.act('return',{vehicle:f1.id,use:fleetActive.id,km:48275,reason:'Statusrennen Rückgabe',photos:{},changes:[]}),
      admin.act('vehicleState',{vehicle:f1.id,state:'blocked',reason:'Parallel zur laufenden Nutzung'}),
    ]);
    assert.ok(parallelReturnAndBlock.every(x=>x.status===200),JSON.stringify(parallelReturnAndBlock));
    assert.equal(success(await admin.get('fleet/vehicle/'+f1.id)).vehicle.adminState,'blocked');
    assert.equal(success(await admin.get('fleet/vehicle/'+f1.id)).vehicle.busy,false);

    const blockedReturnUse=success(await admin.get('state')).vehicles.find(x=>x.id===f1.id);
    assert.equal(blockedReturnUse.adminState,'blocked');
    success(await admin.act('correctVehicleOdometer',{vehicle:f1.id,km:48275,reason:'Korrigierter bestätigter Stand'}));
    const maintenance=success(await admin.act('saveMaintenance',{vehicle:f1.id,category:'service',description:'Kilometerbasierte Inspektion',dueKm:50000,status:'planned'}));
    const f1Detail=success(await admin.get('fleet/vehicle/'+f1.id));
    assert.equal(f1Detail.vehicle.currentKm,48275);
    assert.equal(f1Detail.maintenance.find(x=>x.description==='Kilometerbasierte Inspektion').kmRemaining,1725);
    assert.equal(f1Detail.maintenance.find(x=>x.description==='Kilometerbasierte Inspektion').status,'planned');
    const yesterday=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()-86400000));
    success(await admin.act('saveMaintenance',{vehicle:f1.id,category:'inspection',description:'Manuell überfälliger Termin',dueDate:yesterday,status:'planned'}));
    assert.equal(success(await admin.get('fleet/vehicle/'+f1.id)).maintenance.find(x=>x.description==='Manuell überfälliger Termin').status,'overdue');
    assert.ok(maintenance.saved);
    success(await admin.act('vehicleState',{vehicle:f1.id,state:'ready',reason:'Archivierungstest'}));
    success(await fleetEmployee.act('take',{vehicle:f1.id,km:48275,reason:'Testfahrt vor Archivierung',key:key()}));
    fleetActive=success(await fleetEmployee.get('state')).active;
    assert.equal((await admin.act('archiveVehicle',{vehicle:f1.id,reason:'Test während aktiver Nutzung',key:key()})).status,409);
    success(await fleetEmployee.act('return',{vehicle:f1.id,use:fleetActive.id,km:48275,reason:'Nutzung vor Archivierung beendet',photos:{},changes:[]}));

    const privateUpload=success(await admin.post('upload',{key:key(),kind:'vehicle_document',data:await img()})).url;
    success(await admin.act('saveVehicleDocument',{vehicle:f1.id,name:'Fiktive Reparaturrechnung',category:'repair',employeeVisible:false,url:privateUpload}));
    const employeeFiles=success(await fleetEmployee.get('fleet/vehicle/'+f1.id));
    assert.equal(employeeFiles.documents.some(x=>x.name==='Fiktive Reparaturrechnung'),false);
    assert.equal((await fleetEmployee.get(privateUpload.slice(5))).status,404);
    const visibleUpload=success(await admin.post('upload',{key:key(),kind:'vehicle_document',data:await img()})).url;
    success(await admin.act('saveVehicleDocument',{vehicle:f1.id,name:'Betriebsanweisung Beispiel',category:'instruction',employeeVisible:true,url:visibleUpload}));
    assert.equal((await fleetEmployee.get(visibleUpload.slice(5))).status,200);
    const fakePdf=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF').toString('base64');
    assert.equal((await admin.post('upload',{key:key(),kind:'vehicle_document',data:'data:application/pdf;base64,'+fakePdf})).status,200);
    assert.equal((await admin.post('upload',{key:key(),kind:'vehicle_document',data:'data:application/pdf;base64,'+Buffer.from('<html>not pdf</html>').toString('base64')})).status,400);

    const correctionAndReturnTake=await Promise.all([
      fleetEmployee.act('take',{vehicle:f2.id,km:37110,reason:'Bestätigter Testkilometerstand',key:key()}),
      jan.act('take',{vehicle:f2.id,km:37110,reason:'Bestätigter Testkilometerstand',key:key()}),
    ]);
    assert.deepEqual(correctionAndReturnTake.map(x=>x.status).sort(),[200,409]);
    const successfulDriver=correctionAndReturnTake[0].status===200?fleetEmployee:jan;
    const successfulState=success(await successfulDriver.get('state'));
    const activeUse=successfulState.active;
    const returnCorrection=await Promise.all([
      successfulDriver.act('return',{vehicle:f2.id,use:activeUse.id,km:37110,reason:'Rückgabe parallel zur Korrektur',photos:{},changes:[]}),
      admin.act('correctVehicleOdometer',{vehicle:f2.id,km:37111,reason:'Parallelprüfung nach Rückgabe'}),
    ]);
    assert.equal(returnCorrection[0].status,200);
    assert.ok([200,409].includes(returnCorrection[1].status));
    const detailAfterRace=success(await admin.get('fleet/vehicle/'+f2.id));
    assert.ok([37110,37111].includes(detailAfterRace.vehicle.currentKm));
    assert.equal(detailAfterRace.vehicle.busy,false);

    success(await admin.act('archiveVehicle',{vehicle:f1.id,reason:'Historie erhalten',key:key()}));
    assert.equal((await fleetEmployee.act('take',{vehicle:f1.id,km:48275,key:key()})).status,409);
    assert.equal((await admin.get('fleet/vehicle/'+f1.id)).status,200);
    const berlinTodayParts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
    const todayBerlin=berlinTodayParts.year+'-'+berlinTodayParts.month+'-'+berlinTodayParts.day;
    const planned=await admin.act('saveMaintenance',{vehicle:f2.id,category:'inspection',description:'Regression: künftige HU-Fälligkeit',dueDate:'2099-12-20',status:'planned'});
    assert.equal(planned.status,200);
    const detailWithHistory=success(await admin.get('fleet/vehicle/'+f2.id+'?from='+todayBerlin+'&to='+todayBerlin));
    const plannedEvent=detailWithHistory.history.find(x=>x.description.includes('Regression: künftige HU-Fälligkeit'));
    assert.ok(plannedEvent);
    assert.equal(plannedEvent.type,'maintenance-plan');
    assert.match(plannedEvent.description,/Fälligkeit: 20\.12\.2099/);
    const boundedHistory=await admin.get('fleet/report?kind=history&format=csv&from='+todayBerlin+'&to='+todayBerlin+'&vehicle='+f2.id);
    assert.equal(boundedHistory.status,200);
    assert.match(boundedHistory.data.toString('utf8'),/Wartungstermin/);
    assert.match(boundedHistory.data.toString('utf8'),/Fälligkeit: 20\.12\.2099/);

    for(const kind of ['overview','trips','maintenance','history']){
      const pdf=await admin.get('fleet/report?kind='+kind+'&format=pdf');
      assert.equal(pdf.status,200,`${kind}: ${JSON.stringify(pdf.data)}`);assert.equal(pdf.data.subarray(0,5).toString('ascii'),'%PDF-');
      const csv=await admin.get('fleet/report?kind='+kind+'&format=csv');
      assert.equal(csv.status,200,kind);assert.equal(csv.data.subarray(0,3).toString('utf8'),'\uFEFF');
    }
    assert.equal((await fleetEmployee.get('fleet/report?kind=overview&format=csv')).status,403);
    const fleetLogoUrl=success(await admin.post('upload',{key:key(),data:await logo(),kind:'logo'})).url;
    success(await admin.act('logo',{url:fleetLogoUrl}));
    const fleetLogoPdf=await admin.get('fleet/report?kind=overview&format=pdf&vehicle='+f1.id);
    assert.equal(fleetLogoPdf.status,200);assert.match(fleetLogoPdf.data.toString('latin1'),/\/Subtype\s*\/Image/);
    const printView=await admin.get('fleet/report?kind=overview&format=print&vehicle='+f1.id);
    assert.equal(printView.status,200);assert.match(printView.data.toString('utf8'),/<table>/);
    success(await admin.act('logo',{url:null}));
    assert.ok(success(await admin.get('state')).vehicles.some(x=>x.id===f1.id&&x.adminState==='archived'));

    await db.query('BEGIN');
    try {
      await db.query('CREATE SCHEMA phase4_legacy_fixture');
      await db.query('SET LOCAL search_path=phase4_legacy_fixture');
      await db.query('CREATE TABLE accounts (id uuid PRIMARY KEY)');
      const migration = (name) => readFile(new URL('../migrations/' + name + '.sql',import.meta.url),'utf8');
      for (const name of ['007_work_stamps','008_auto_pause','009_work_week_index'])
        await db.query(await migration(name));
      await db.query('INSERT INTO accounts VALUES ($1)',[employeeId]);
      await db.query("INSERT INTO work_stamps(account,event,location,stamped_at) VALUES($1,'arrive','office','2024-06-03T07:00Z')",[employeeId]);
      await db.query(await migration('010_work_management'));
      const [legacy] = (await db.query('SELECT event,stamped_at,correction_id FROM effective_work_stamps')).rows;
      assert.equal(legacy.event,'arrive');
      assert.equal(legacy.stamped_at.toISOString(),'2024-06-03T07:00:00.000Z');
      assert.equal(legacy.correction_id,null);
      await db.query("INSERT INTO work_stamps(account,event,location,stamped_at,automatic) VALUES($1,'pause','office','2024-06-03T08:00Z',true),($1,'resume','office','2024-06-03T08:30Z',true)",[employeeId]);
      await db.query('CREATE TABLE jobs(id uuid PRIMARY KEY)');
      await db.query(await migration('011_work_orders_activities'));
      assert.equal((await db.query("SELECT count(*)::integer AS count FROM recorded_work_stamps WHERE automatic AND stamped_at<'2026-01-01'" )).rows[0].count,2);
      const afterCutover=await db.query("INSERT INTO work_stamps(account,event,location,stamped_at,automatic) VALUES($1,'pause','office',clock_timestamp()+interval '1 day',true) RETURNING id",[employeeId]);
      assert.equal((await db.query('SELECT count(*)::integer AS count FROM effective_work_stamps WHERE automatic AND id=$1',[afterCutover.rows[0].id])).rows[0].count,1);
      assert.equal((await db.query('SELECT count(*)::integer AS count FROM recorded_work_stamps WHERE automatic AND id=$1',[afterCutover.rows[0].id])).rows[0].count,0);
      await db.query('CREATE TABLE appearance(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),logo uuid)');
      await db.query('INSERT INTO appearance DEFAULT VALUES');
      await db.query(await migration('012_organization_name'));
      assert.equal((await db.query('SELECT organization_name FROM appearance')).rows[0].organization_name,'');
      await db.query('CREATE TABLE audits(subject uuid NOT NULL)');
      await db.query(await migration('013_nullable_audit_subject'));
      assert.equal((await db.query("SELECT is_nullable FROM information_schema.columns WHERE table_schema='phase4_legacy_fixture' AND table_name='audits' AND column_name='subject'")).rows[0].is_nullable,'YES');
    } finally { await db.query('ROLLBACK'); }
  },
);
