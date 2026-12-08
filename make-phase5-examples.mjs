import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sample } from './public/sample.js';
import { historyInRange, maintenanceHistoryRows } from './public/fleet-history.js';
import { buildFleetPdf, fleetCSV, fleetPrintHTML } from './lib/fleet-output.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const out = resolve(root, '..', 'Beispielberichte-Phase-5');
const publicDir = resolve(root, 'public');
await mkdir(out, { recursive: true });
const categories = {
  inspection: 'Hauptuntersuchung (HU/TÜV)', service: 'Inspektion', oil: 'Ölwechsel',
  tires: 'Reifenwechsel', brakes: 'Bremsenkontrolle',
  repair: 'Fahrzeugreparatur', other: 'Sonstige Wartung',
};
const states = {
  ready: 'Einsatzbereit', maintenance_required: 'Wartung erforderlich',
  in_maintenance: 'In Wartung', blocked: 'Gesperrt', archived: 'Archiviert',
};
const statusLabels = {
  planned: 'Geplant', soon: 'Bald fällig', due: 'Fällig', overdue: 'Überfällig',
  in_progress: 'In Bearbeitung', completed: 'Abgeschlossen', cancelled: 'Abgebrochen',
};
const berlinToday = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
};
const dayDiff = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
const maintenanceStatus = (item, vehicle) => {
  const days = item.dueDate ? dayDiff(berlinToday(), item.dueDate) : null;
  const kmLeft = item.dueKm != null && vehicle.last != null ? item.dueKm - vehicle.last : null;
  let status = item.status || 'planned';
  if (!['completed', 'cancelled', 'in_progress'].includes(status)) {
    if ((days != null && days < 0) || (kmLeft != null && kmLeft < 0)) status = 'overdue';
    else if (days === 0 || kmLeft === 0) status = 'due';
    else if ((days != null && days <= sample.fleetSettings.warningDays) ||
      (kmLeft != null && kmLeft <= sample.fleetSettings.warningKm)) status = 'soon';
  }
  return { status, label: statusLabels[status] || 'Unbekannter Status', daysRemaining: days, kmRemaining: kmLeft };
};
const vehicleById = (id) => sample.vehicles.find((x) => x.id === id);
const maintenanceFor = (vehicle) => sample.maintenance.filter((x) => x.vehicle === vehicle.id)
  .map((x) => ({ ...x, ...maintenanceStatus(x, vehicle) }));
const rowsByKind = {
  overview: sample.vehicles.map((vehicle) => ({
    vehicle: { ...vehicle, adminStateLabel: states[vehicle.adminState] || 'Einsatzbereit', currentKm: vehicle.last },
    openDamages: sample.damages.filter((x) => x.vehicle === vehicle.id && !x.closed).length,
    maintenance: maintenanceFor(vehicle).filter((x) => !['completed', 'cancelled'].includes(x.status))
      .map((x) => x.label).join(', ') || 'Keine Wartung fällig',
    materialMissing: vehicle.material.reduce((n, x) =>
      n + (x.target != null && x.qty != null ? Math.max(0, x.target - x.qty) : 0), 0),
  })),
  trips: sample.trips.map((x) => ({
    vehicleName: vehicleById(x.vehicle)?.name || x.vehicleName,
    plate: vehicleById(x.vehicle)?.plate || '', driverName: x.driverName,
    start: x.start, end: x.end, startKm: x.startKm ?? null, endKm: x.endKm ?? null,
    distanceKm: x.startKm != null && x.endKm != null ? x.endKm - x.startKm : null,
    jobName: x.jobName, startReason: x.startReason, endReason: x.endReason,
  })),
  maintenance: sample.maintenance.map((x) => {
    const vehicle = vehicleById(x.vehicle);
    return {
      vehicleName: vehicle.name, plate: vehicle.plate, category: x.category,
      categoryLabel: categories[x.category], description: x.description,
      dueDate: x.dueDate, dueKm: x.dueKm, ...maintenanceStatus(x, vehicle),
      completedOn: x.completedOn || null, workshop: x.workshop || '', costEur: x.costEur ?? null,
    };
  }),
  history: [],
};
for (const trip of rowsByKind.trips) rowsByKind.history.push({
  vehicleName: trip.vehicleName, plate: trip.plate, at: trip.start, type: 'trip',
  actor: trip.driverName, description: 'Fahrt · ' + (trip.jobName || 'ohne Arbeitsauftrag'),
});
for (const item of sample.returns || []) {
  const vehicle = vehicleById(item.vehicle);
  rowsByKind.history.push({
    vehicleName: vehicle.name, plate: vehicle.plate, at: item.end, type: 'return',
    actor: item.driverName || 'Demo-Team',
    description: 'Fahrzeugrückgabe · ' + (item.endKm - item.startKm) + ' km',
  });
}

for (const damage of sample.damages) {
  const vehicle = vehicleById(damage.vehicle);
  rowsByKind.history.push({
    vehicleName: vehicle.name, plate: vehicle.plate, at: damage.created, type: 'damage',
    actor: 'Demo-Team', description: 'Schadensmeldung · ' + damage.place + ': ' + damage.description,
  });
  if (damage.closedAt) rowsByKind.history.push({
    vehicleName: vehicle.name, plate: vehicle.plate, at: damage.closedAt, type: 'damage-repair',
    actor: 'Demo-Team', description: damage.repairInformation || 'Schadensbehebung dokumentiert',
  });
}
for (const item of sample.maintenance) {
  const vehicle = vehicleById(item.vehicle);
  for (const event of maintenanceHistoryRows([{
    ...item, categoryLabel: categories[item.category], label: statusLabels[item.status] || item.status,
  }])) rowsByKind.history.push({ vehicleName: vehicle.name, plate: vehicle.plate, ...event });
}
for (const item of sample.vehicleDocuments) {
  const vehicle = vehicleById(item.vehicle);
  rowsByKind.history.push({
    vehicleName: vehicle.name, plate: vehicle.plate, at: item.uploadedAt, type: 'document',
    actor: 'Demo-Verwaltung', description: 'Dokument hochgeladen · ' + item.name,
  });
}
for (const item of sample.inventoryEvents || []) {
  const vehicle = vehicleById(item.vehicle);
  rowsByKind.history.push({
    vehicleName: vehicle.name, plate: vehicle.plate, at: item.at, type: 'inventory',
    actor: 'Demo-Team', description: 'Fahrzeugbezogene Bestandsaufnahme',
  });
}
const reportFrom = '2026-11-01';
const reportTo = '2026-11-28';
rowsByKind.history = rowsByKind.history
  .filter((event) => historyInRange(event, reportFrom, reportTo))
  .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
for (const kind of ['overview', 'trips', 'maintenance', 'history']) {
  const report = {
    kind, from: reportFrom, to: reportTo, rows: rowsByKind[kind],
    companyName: sample.companyName, logo: null, createdAt: new Date().toISOString(),
  };
  const pdf = await buildFleetPdf(report);
  const csv = fleetCSV(report);
  await Promise.all([
    writeFile(resolve(out, 'Fahrzeugbericht-' + kind + '.pdf'), pdf),
    writeFile(resolve(out, 'Fahrzeugbericht-' + kind + '.csv'), csv, 'utf8'),
    writeFile(resolve(publicDir, 'vehicle-example-' + kind + '.pdf'), pdf),
    writeFile(resolve(publicDir, 'vehicle-example-' + kind + '.csv'), csv, 'utf8'),
  ]);
}
const overview = {
  kind: 'overview', from: reportFrom, to: reportTo, rows: rowsByKind.overview,
  companyName: sample.companyName, logo: null, createdAt: new Date().toISOString(),
};
await writeFile(resolve(out, 'Fahrzeugbericht-Druckansicht.html'), fleetPrintHTML(overview), 'utf8');
await writeFile(resolve(out, 'HINWEIS.txt'), [
  'Fiktive Phase-5-Beispieldaten. Keine realen Fahrzeug- oder Personendaten.',
  'Berichtszeitraum: ' + reportFrom + ' bis ' + reportTo + '.',
  'Im Demo-Datensatz ist kein Firmenlogo hinterlegt. Der serverseitige PDF-Export bindet ein gespeichertes Firmenlogo ein; der Integrationstest prüft diese Bildressource.',
  'Fahrzeugfotos und Fahrzeugdokumente in der klickbaren Demo sind Demonstrationsdateien, keine Originalbelege.',
].join('\r\n') + '\r\n', 'utf8');
console.log('Created four PDF and CSV report pairs in ' + out);

