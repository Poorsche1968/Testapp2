import {
  defaultPause,
  duePause,
  newPausePlan,
  pausePreferences,
  workTransition,
} from './clock.js';

export const images = ['/example.png'];
export const sample = {
  vehicles: [
    {
      id: '03',
      name: 'Bus 03',
      plate: 'GÖ-DE 980',
      model: 'Mercedes Sprinter',
      last: 48210,
      returned: '2026-11-26T15:00:00Z',
      photos: images,
      requirements: ['Außen', 'Laderaum', 'Materialschubladen'],
      qr: 'bus-03',
      material: [
        { name: 'Fluchtstäbe', unit: 'Stk.', target: 5, qty: 2 },
        { name: 'Stative', unit: 'Stk.', target: 3, qty: 3 },
        { name: 'Prismen', unit: 'Stk.', target: 4, qty: 4 },
        { name: 'Prismenstäbe', unit: 'Stk.', target: 4, qty: 4 },
        { name: 'Markierspray', unit: 'Dosen', target: 4, qty: 4 },
        { name: 'Vermessungsnägel', unit: 'Stk.', target: 100, qty: 100 },
      ],
    },
    {
      id: '07',
      name: 'Bus 07',
      plate: 'GÖ-DE 1980',
      model: 'VW Crafter',
      last: 37110,
      requirements: ['Außen'],
      qr: 'bus-07',
      material: [],
      busy: true,
    },
  ],
  jobs: [{ id: 'j1', number: '2026-0148', name: 'Vermessung Industriehalle' }],
  damages: [
    {
      id: 'd1',
      vehicle: '03',
      place: 'Hinten rechts',
      description: 'Kratzer hinten rechts',
      photos: images,
      created: '2026-11-26T15:00:00Z',
    },
  ],
  users: [
    {
      id: 'admin',
      name: 'Mara Becker',
      email: 'admin@example.test',
      role: 'admin',
    },
    {
      id: 'employee',
      name: 'Lena Hoffmann',
      email: 'team@example.test',
      role: 'employee',
    },
  ],
  trips: [
    {
      id: 't0',
      vehicle: '03',
      driver: 'employee',
      driverName: 'Lena Hoffmann',
      vehicleName: 'Bus 03',
      job: 'j1',
      jobName: '2026-0148 · Vermessung Industriehalle',
      start: '2026-11-26T04:00:00Z',
      end: '2026-11-26T09:00:00Z',
    },
  ],
  returns: [],
  pending: [],
  audits: [],
  active: null,
  logo: null,
};
export function demoState(role) {
  const data =
    JSON.parse(localStorage.getItem('werkraum-demo-v1') || 'null') ||
    structuredClone(sample);
  let changed = false;
  for (const [account, pending] of Object.entries(data.pausePlans || {})) {
    let plan = pending;
    let last = data.workRecords?.find((stamp) => stamp.account === account);
    while (plan && new Date(plan.dueAt) <= Date.now()) {
      changed = true;
      const next = duePause(plan, last, new Date());
      plan = next?.plan;
      if (next) {
        last = {
          ...next.stamp,
          account,
          name: data.users.find((user) => user.id === account)?.name || '',
        };
        (data.workRecords ||= []).unshift(last);
      }
    }
    if (plan) data.pausePlans[account] = plan;
    else delete data.pausePlans[account];
  }
  if (changed) {
    data.workRecords?.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    localStorage.setItem('werkraum-demo-v1', JSON.stringify(data));
  }
  return {
    ...data,
    workPause: data.pauseSettings?.[role] || defaultPause,
    workPausePlan: data.pausePlans?.[role] || null,
    workStamps:
      data.workRecords?.filter((stamp) => stamp.account === role) || [],
    teamWorkStamps: role === 'admin' ? data.workRecords || [] : [],
    user: data.users.find((u) => u.id === role),
    appearance: data.users.find((u) => u.id === role)?.appearance,
    demo: true,
  };
}
export function demoMutation(action, p, role) {
  const d = demoState(role),
    v = d.vehicles.find((x) => x.id === p.vehicle),
    a = d.active;
  if (action === 'workStamp') {
    const location = workTransition(d.workStamps[0], p.event, p.location);
    const at = new Date().toISOString();
    d.workRecords = [
      {
        account: role,
        name: d.user.name,
        event: p.event,
        location,
        at,
      },
      ...(d.workRecords || []),
    ];
    const plans = (d.pausePlans ||= {});
    if (p.event === 'arrive') {
      const plan = newPausePlan(d.workPause, at);
      if (plan) plans[role] = plan;
    } else if (p.event !== 'location') delete plans[role];
  }
  if (action === 'workPausePreferences') {
    const settings = pausePreferences(p);
    if (!settings)
      throw Error(
        'Bitte gib gültige Minutenwerte für Pausenbeginn und Pausendauer ein.',
      );
    (d.pauseSettings ||= {})[role] = settings;
    if (!settings.enabled && d.pausePlans?.[role]?.phase === 'waiting')
      delete d.pausePlans[role];
  }
  if (action === 'take') {
    if (v.busy || a) throw new Error('Das Fahrzeug ist bereits übernommen.');
    if (p.km < v.last)
      throw new Error(
        'Ein niedrigerer Kilometerstand muss durch das Büro geklärt werden.',
      );
    if (p.km > v.last && !p.reason)
      throw new Error('Bitte begründe den höheren Kilometerstand.');
    v.busy = true;
    d.active = {
      id: crypto.randomUUID(),
      vehicle: v.id,
      km: p.km,
      start: p.time,
      trip: null,
    };
  }
  if (action === 'start') {
    if (a.trip) throw new Error('Eine Fahrt läuft bereits.');
    const last = d.trips.find((t) => t.usage === a.id)?.end || a.start;
    if (Date.parse(p.time) < Date.parse(last))
      throw new Error(
        'Die Startzeit muss nach der Übernahme oder der vorherigen Fahrt liegen.',
      );
    a.trip = { id: crypto.randomUUID(), start: p.time, job: p.job };
  }
  if (action === 'end') {
    if (new Date(p.time) <= new Date(a.trip.start))
      throw new Error('Das Ende muss nach dem Start liegen.');
    const bus = d.vehicles.find((x) => x.id === a.vehicle),
      job = d.jobs.find((x) => x.id === (p.job || a.trip.job));
    d.trips.unshift({
      ...a.trip,
      usage: a.id,
      end: p.time,
      vehicle: a.vehicle,
      vehicleName: bus.name,
      driver: d.user.id,
      driverName: d.user.name,
      job: job?.id,
      jobName: job && job.number + ' · ' + job.name,
    });
    a.trip = null;
  }
  if (action === 'return') {
    if (a.trip || p.km < a.km)
      throw new Error(
        'Die Rückgabe benötigt einen plausiblen Kilometerstand und eine beendete Fahrt.',
      );
    const last = d.trips.find((t) => t.usage === a.id)?.end || a.start;
    if (Date.parse(p.time) < Date.parse(last))
      throw new Error(
        'Die Rückgabezeit muss nach der Übernahme und den gespeicherten Fahrten liegen.',
      );
    if (v.requirements.some((k) => !p.photos[k]))
      throw new Error('Bitte ergänze alle Pflichtfotos.');
    v.last = p.km;
    v.returned = p.time;
    v.photos = Object.values(p.photos);
    v.busy = false;
    for (const change of p.changes) {
      const item = v.material.find((x) => x.name === change.name);
      Object.assign(item, change);
    }
    d.returns.unshift({
      id: a.id,
      vehicle: v.id,
      startKm: a.km,
      endKm: p.km,
      end: p.time,
      material: structuredClone(v.material),
      photos: v.photos,
    });
    d.active = null;
  }
  if (['take', 'return'].includes(action) && p.damage)
    d.damages.unshift({
      id: crypto.randomUUID(),
      vehicle: p.vehicle,
      ...p.damage,
      created: p.time,
    });
  if (action === 'damage')
    d.damages.unshift({
      id: crypto.randomUUID(),
      ...p,
      created: new Date().toISOString(),
    });
  if (action === 'closeDamage')
    d.damages.find((x) => x.id === p.id).closed = true;
  if (action === 'saveDamage')
    Object.assign(
      d.damages.find((x) => x.id === p.id),
      p,
    );
  if (action === 'inventory') v.material = p.items;
  if (action === 'saveMaterial') v.material = p.items;
  if (action === 'copyMaterial')
    v.material = d.vehicles
      .find((x) => x.id === p.source)
      .material.map((x) => ({ ...x, qty: null, state: '' }));
  if (action === 'saveJob') {
    const existing = d.jobs.find((x) => x.id === p.id);
    if (existing) Object.assign(existing, p);
    else d.jobs.push({ ...p, id: crypto.randomUUID() });
  }
  if (action === 'saveVehicle') {
    const existing = d.vehicles.find((x) => x.id === p.id);
    if (existing) Object.assign(existing, p);
    else
      d.vehicles.push({
        ...p,
        id: crypto.randomUUID(),
        qr: crypto.randomUUID(),
        material: [],
      });
  }
  if (action === 'saveUser') {
    const { password, ...data } = p;
    const existing = d.users.find((x) => x.id === p.id);
    if (existing) Object.assign(existing, data);
    else d.users.push({ ...data, id: crypto.randomUUID() });
  }
  if (action === 'logo') d.logo = p.url;
  if (action === 'profileLook')
    d.users.find((u) => u.id === role).appearance = p.look;
  if (action === 'correctTrip') {
    const trip = d.trips.find((x) => x.id === p.id);
    d.audits.unshift({
      reason: p.reason,
      old: [trip.start, trip.end],
      new: [p.start, p.end],
      at: new Date().toISOString(),
      editor: d.user.name,
    });
    Object.assign(trip, { start: p.start, end: p.end });
  }
  if (action === 'correctKm') {
    const item = d.returns.find((x) => x.id === p.id);
    d.audits.unshift({
      reason: p.reason,
      old: [item.startKm, item.endKm],
      new: [p.startKm, p.endKm],
      at: new Date().toISOString(),
      editor: d.user.name,
    });
    Object.assign(item, { startKm: p.startKm, endKm: p.endKm });
  }
  localStorage.setItem('werkraum-demo-v1', JSON.stringify(d));
}
export const berlin = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Berlin',
});
export const number = new Intl.NumberFormat('de-DE');
export function findVehicles(vehicles, q) {
  const input = q.trim().toLowerCase();
  return vehicles.filter(
    (v) =>
      !input ||
      (/^\d{3,4}$/.test(input)
        ? v.plate.replace(/\D/g, '').endsWith(input)
        : (v.name + ' ' + v.plate).toLowerCase().includes(input)),
  );
}
export const duration = (start, end) => {
  if (!end) return 'Läuft';
  const min = Math.round((new Date(end) - new Date(start)) / 60000);
  return (
    (min >= 60 ? Math.floor(min / 60) + ' Std. ' : '') +
    (min % 60 ? (min % 60) + ' Min.' : min < 60 ? '0 Min.' : '')
  );
};
export function dateInput(value) {
  if (!value) return '';
  const f = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  });
  return f.format(new Date(value)).replace(' ', 'T');
}
export function berlinInput(value) {
  let utc = Date.parse(value + 'Z');
  if (!Number.isFinite(utc))
    throw new Error('Bitte gib ein gültiges Datum ein.');
  for (let i = 0; i < 3; i++) {
    const actual = Date.parse(dateInput(utc) + 'Z');
    if (dateInput(utc) === value) return new Date(utc).toISOString();
    utc += Date.parse(value + 'Z') - actual;
  }
  throw new Error(
    'Diese Berliner Ortszeit existiert wegen der Zeitumstellung nicht.',
  );
}
