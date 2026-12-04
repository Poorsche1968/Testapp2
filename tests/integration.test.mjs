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
    assert.equal(v2.material.length, 0);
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
    success(
      await driver.act('inventory', {
        vehicle: v2.id,
        items: [
          {
            name: 'Stativ',
            unit: 'Stk.',
            qty: 2,
            target: 5,
            suggestedTarget: 5,
            state: 'gebraucht',
          },
        ],
      }),
    );
    assert.equal(
      lookup(success(await driver.get('state')), 'Bus 07').material[0].target,
      null,
    );
    assert.equal(
      lookup(success(await driver.get('state')), 'Bus 07').material[0]
        .suggestedTarget,
      5,
    );
    const projectItems = lookup(
      success(await admin.get('state')),
      'Bus 07',
    ).material;
    success(
      await admin.act('saveMaterial', {
        vehicle: v2.id,
        items: projectItems.map((m) => ({ ...m, target: m.suggestedTarget })),
      }),
    );
    const confirmed = lookup(success(await driver.get('state')), 'Bus 07')
      .material[0];
    assert.deepEqual(
      [confirmed.qty, confirmed.target, confirmed.suggestedTarget],
      [2, 5, null],
    );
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
    const arrive = { key: key(), event: 'arrive', location: 'office' };
    const concurrent = await Promise.all([
      lena.act('workStamp', arrive),
      lena.act('workStamp', { event: 'arrive', location: 'field' }),
    ]);
    assert.deepEqual(
      concurrent.map((result) => result.status).sort(),
      [200, 409],
    );
    const entered = success(await lena.get('state')).workStamps[0].location;
    assert.equal(success(await lena.get('state')).workStamps.length, 1);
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
      work.workStamps.map((entry) => entry.event),
      ['leave', 'resume', 'pause', 'location', 'arrive'],
    );
    assert.equal(work.workStamps[0].location, moved);
    assert.deepEqual(success(await jan.get('state')).workStamps, []);
    assert.deepEqual(work.teamWorkStamps, []);
    assert.equal(success(await admin.get('state')).teamWorkStamps.length, 5);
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
    assert.equal(success(await newClient.get('state')).workStamps.length, 5);
    const db = new pg.Client({ connectionString: DB });
    await db.connect();
    t.after(() => db.end());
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
    assert.deepEqual(
      captured.rows.map((s) => [s.event, s.location]),
      [
        ['pause', 'field'],
        ['resume', 'field'],
      ],
    );
    assert.equal(captured.rows[0].stamped_at.getTime(), due.due_at.getTime());
    assert.equal(
      captured.rows[1].stamped_at - captured.rows[0].stamped_at,
      22 * 60000,
    );
    assert.equal(success(await newClient.get('state')).workPausePlan, null);
    assert.equal(
      success(await newClient.get('state')).workStamps[0].automatic,
      true,
    );
    assert.equal(success(await jan.get('state')).workPause.enabled, false);
    const day = dateInput(captured.rows[1].stamped_at).slice(0, 10);
    const scoped = success(await newClient.get('work/week?day=' + day));
    assert.equal(scoped.stamps.filter((s) => s.automatic).length, 2);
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
    } finally { await db.query('ROLLBACK'); }
  },
);
