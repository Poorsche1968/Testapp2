import { db, tx, one, rows, uploadURL, ident, uuid, ensure, string, numeric } from './core.mjs';
import { historyInRange, maintenanceHistoryRows } from '../public/fleet-history.js';

export const vehicleStates = Object.freeze({
  ready: 'Einsatzbereit',
  maintenance_required: 'Wartung erforderlich',
  in_maintenance: 'In Wartung',
  blocked: 'Gesperrt',
  archived: 'Archiviert',
});
export const maintenanceLabels = Object.freeze({
  inspection: 'Hauptuntersuchung (HU/TÜV)',
  service: 'Inspektion',
  oil: 'Ölwechsel',
  tires: 'Reifenwechsel',
  brakes: 'Bremsenkontrolle',
  repair: 'Fahrzeugreparatur',
  other: 'Sonstige Wartung',
});
export const maintenanceStatusLabels = Object.freeze({
  planned: 'Geplant',
  soon: 'Bald fällig',
  due: 'Fällig',
  overdue: 'Überfällig',
  in_progress: 'In Bearbeitung',
  completed: 'Abgeschlossen',
  cancelled: 'Abgebrochen',
});
export const documentCategories = Object.freeze({
  registration: 'Zulassungsbescheinigung',
  insurance: 'Versicherungsnachweis',
  inspection: 'HU-Bericht',
  maintenance: 'Wartungsnachweis',
  repair: 'Reparaturrechnung',
  instruction: 'Betriebsanweisung',
  other: 'Sonstiges Dokument',
});

export const vehicleScope = (user) => user.role === 'admin' ? null : user.vehicle_access;
const berlinDateParts=(value)=>Object.fromEntries(new Intl.DateTimeFormat('en-US',{
  timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',
}).formatToParts(value).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
const nowBerlinDay = () => {const p=berlinDateParts(new Date());return `${p.year}-${p.month}-${p.day}`;};
const dayDiff = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
const dateOnly = (value) => {
  if (value instanceof Date) {
    const p = berlinDateParts(value);
    return `${p.year}-${p.month}-${p.day}`;
  }
  return typeof value === 'string' ? value.slice(0, 10) : null;
};
const fileURL = (id) => id ? uploadURL(id) : null;
const activeUseStates = new Set(['ready', 'maintenance_required']);

export function usageState(vehicle) {
  if (vehicle.busy) return { key: 'busy', label: 'In Benutzung', canTake: false };
  if (!activeUseStates.has(vehicle.adminState))
    return { key: 'unavailable', label: 'Nicht verfügbar', canTake: false };
  return { key: 'available', label: 'Verfügbar', canTake: true };
}

export function maintenanceStatus(item, currentKm, today = nowBerlinDay(), settings = {}) {
  const warningDays = settings.warningDays ?? 30;
  const urgentDays = settings.urgentDays ?? 7;
  const warningKm = settings.warningKm ?? 1000;
  const urgentKm = settings.urgentKm ?? 500;
  const dueDate = dateOnly(item.dueDate ?? item.due_date ?? null);
  today = dateOnly(today);
  const dueKm = item.dueKm ?? item.due_km ?? null;
  const workflow = item.status || 'planned';
  const daysRemaining = dueDate ? dayDiff(today, dueDate) : null;
  const kmRemaining = dueKm != null && currentKm != null ? dueKm - currentKm : null;
  const missingKm = dueKm != null && currentKm == null;
  if (workflow === 'completed' || workflow === 'cancelled' || workflow === 'in_progress')
    return { status: workflow, label: maintenanceStatusLabels[workflow], daysRemaining, kmRemaining, kmUnknown:missingKm };
  const dateReached = daysRemaining != null && daysRemaining <= 0;
  const kmReached = kmRemaining != null && kmRemaining <= 0;
  if (dateReached || kmReached) {
    const overdue = (daysRemaining != null && daysRemaining < 0) || (kmRemaining != null && kmRemaining < 0);
    const status = overdue ? 'overdue' : 'due';
    return { status, label: maintenanceStatusLabels[status], daysRemaining, kmRemaining, kmUnknown:missingKm };
  }
  const dateSoon = daysRemaining != null && daysRemaining <= warningDays;
  const kmSoon = kmRemaining != null && kmRemaining <= warningKm;
  if (dateSoon || kmSoon)
    return { status: 'soon', label: maintenanceStatusLabels.soon, daysRemaining, kmRemaining,
      urgent: (daysRemaining != null && daysRemaining <= urgentDays) || (kmRemaining != null && kmRemaining <= urgentKm), kmUnknown:missingKm };
  return { status: 'planned', label: maintenanceStatusLabels.planned, daysRemaining, kmRemaining,
    kmUnknown: missingKm };
}

export async function latestOdometer(c, vehicle) {
  return await one(c, `SELECT km,at,source FROM (
    SELECT x.end_km AS km,x.end_at AS at,'return'::text AS source,x.id::text AS id,1 AS priority
      FROM uses x WHERE x.vehicle=$1 AND x.end_at IS NOT NULL
    UNION ALL
    SELECT k.corrected_km,k.corrected_at,'correction'::text,k.id::text,2
      FROM vehicle_km_corrections k WHERE k.vehicle=$1
  ) events ORDER BY at DESC,priority DESC,id DESC LIMIT 1`, ident(vehicle));
}

const accessibleVehicle = async (c, user, id) => {
  const vehicle = await one(c, 'SELECT * FROM vehicles WHERE id=$1', ident(id));
  ensure(vehicle, 'Fahrzeug nicht gefunden.', 404);
  const access = vehicleScope(user);
  const active = user.role !== 'admin' && await one(c,
    'SELECT 1 FROM uses WHERE vehicle=$1 AND driver=$2 AND end_at IS NULL', vehicle.id, user.id);
  ensure(user.role === 'admin' || vehicle.admin_state!=='archived' || active,
    'Archivierte Fahrzeuge stehen nur dem Büro zur Verfügung.',403);
  ensure(user.role === 'admin' || access == null || access.includes(vehicle.id) || active,
    'Fahrzeug nicht freigegeben.', 403);
  return vehicle;
};

export async function fleetOverview(c, user, vehicles) {
  if (!vehicles.length) return { available: 0, inUse: 0, inMaintenance: 0, blocked: 0, archived: 0, due: 0, overdue: 0, upcoming: [] };
  const ids = vehicles.map((vehicle) => vehicle.id);
  const settings = await one(c, `SELECT warning_days AS "warningDays",urgent_days AS "urgentDays",
    warning_km AS "warningKm",urgent_km AS "urgentKm" FROM fleet_settings WHERE singleton=true`);
  const items = await rows(c, `SELECT m.id,m.vehicle,m.category,m.description,m.due_date::text AS "dueDate",
    m.due_km AS "dueKm",m.status,v.name AS "vehicleName",coalesce(o.km,v.baseline) AS "currentKm"
    FROM vehicle_maintenance m JOIN vehicles v ON v.id=m.vehicle
    LEFT JOIN LATERAL (SELECT km FROM (
      SELECT x.end_km AS km,x.end_at AS at,1 AS priority,x.id::text AS id FROM uses x WHERE x.vehicle=v.id AND x.end_at IS NOT NULL
      UNION ALL SELECT k.corrected_km,k.corrected_at,2,k.id::text FROM vehicle_km_corrections k WHERE k.vehicle=v.id
    ) odometer_events ORDER BY at DESC,priority DESC,id DESC LIMIT 1) o ON true
    WHERE m.vehicle=ANY($1::uuid[]) AND m.status IN ('planned','in_progress')`, ids);
  const upcoming = items.map((item) => ({ ...item,
    ...maintenanceStatus(item, item.currentKm, nowBerlinDay(), settings || {}),
    categoryLabel: maintenanceLabels[item.category] || 'Wartung',
  })).filter((item) => ['soon','due','overdue','in_progress'].includes(item.status))
    .sort((a,b) => ({overdue:0,due:1,soon:2,in_progress:3}[a.status]-({overdue:0,due:1,soon:2,in_progress:3}[b.status]) ||
      (a.daysRemaining ?? Infinity)-(b.daysRemaining ?? Infinity) || (a.kmRemaining ?? Infinity)-(b.kmRemaining ?? Infinity)))
    .slice(0,8);
  const summary = { available:0,inUse:0,inMaintenance:0,blocked:0,archived:0,due:0,overdue:0 };
  for (const vehicle of vehicles) {
    const use = usageState(vehicle);
    if (use.key === 'busy') summary.inUse++;
    else if (use.canTake) summary.available++;
    if (vehicle.adminState === 'in_maintenance') summary.inMaintenance++;
    if (vehicle.adminState === 'blocked') summary.blocked++;
    if (vehicle.adminState === 'archived') summary.archived++;
  }
  for (const item of upcoming) {
    if (item.status === 'due' || item.status === 'overdue') summary.due++;
    if (item.status === 'overdue') summary.overdue++;
  }
  return { ...summary, upcoming, settings: user.role === 'admin' ? settings : undefined };
}

function validDay(value, label, optional = false) {
  if (optional && (value == null || value === '')) return null;
  ensure(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0,10) === value, label + ' prüfen.');
  return value;
}
function rangeFilter(raw) {
  return raw == null || raw === '' ? null : validDay(raw, 'Zeitraum');
}
const durationKm = (use) => use.endKm == null ? null : use.endKm >= use.startKm ? use.endKm-use.startKm : null;

export async function readVehicleDetail(user, rawId, query = {}) {
  return tx(async (c) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const v = await accessibleVehicle(c, user, rawId);
    const odometer = await latestOdometer(c, v.id);
    const currentKm = odometer?.km ?? v.baseline ?? null;
    const admin = user.role === 'admin';
    const from = rangeFilter(query.from), to = rangeFilter(query.to);
    ensure(!from || !to || from <= to, 'Zeitraum prüfen.');
    ensure(admin||!query.driver,'Fahrerfilter sind dem Büro vorbehalten.',403);
    const driver=query.driver?ident(query.driver):null;
    const uses = await rows(c, `SELECT x.id,x.start_at AS "startAt",x.end_at AS "endAt",
      x.start_km AS "startKm",x.end_km AS "endKm",x.start_reason AS "startReason",x.end_reason AS "endReason",
      x.driver AS "driverId",a.name AS "driverName",x.material_snapshot AS material
      FROM uses x JOIN accounts a ON a.id=x.driver WHERE x.vehicle=$1
      AND ($2::boolean OR x.driver=$3) AND ($4::date IS NULL OR (x.end_at AT TIME ZONE 'Europe/Berlin')::date >= $4)
      AND ($5::date IS NULL OR (coalesce(x.end_at,x.start_at) AT TIME ZONE 'Europe/Berlin')::date <= $5)
      AND ($6::uuid IS NULL OR x.driver=$6) ORDER BY x.start_at DESC,x.id DESC`, v.id, admin, user.id, from, to,driver);
    const tripRows = await rows(c, `SELECT t.id,t.usage AS "usageId",t.start_at AS start,t.end_at AS end,
      x.driver AS "driverId",a.name AS "driverName",j.id AS job,j.number,j.name AS "jobName",
      x.start_km AS "startKm",x.end_km AS "endKm",x.start_reason AS "startReason",x.end_reason AS "endReason"
      FROM trips t JOIN uses x ON x.id=t.usage JOIN accounts a ON a.id=x.driver LEFT JOIN jobs j ON j.id=t.job
      WHERE x.vehicle=$1 AND ($2::boolean OR x.driver=$3)
      AND ($4::date IS NULL OR (t.start_at AT TIME ZONE 'Europe/Berlin')::date >= $4)
      AND ($5::date IS NULL OR (coalesce(t.end_at,t.start_at) AT TIME ZONE 'Europe/Berlin')::date <= $5)
      AND ($6::uuid IS NULL OR x.driver=$6) ORDER BY t.start_at DESC,t.id DESC`, v.id, admin, user.id, from, to,driver);
    const maintenanceRows = await rows(c, `SELECT m.id,m.vehicle,m.category,m.description,m.due_date::text AS "dueDate",
      m.due_km AS "dueKm",m.status,m.completed_on::text AS "completedOn",m.completed_km AS "completedKm",
      m.workshop,m.cost_eur AS "costEur",m.created_at AS "createdAt",m.updated_at AS "updatedAt",
      a.name AS "updatedBy",creator.name AS "createdBy"
      FROM vehicle_maintenance m JOIN accounts a ON a.id=m.updated_by
      JOIN accounts creator ON creator.id=m.created_by WHERE m.vehicle=$1 ORDER BY coalesce(m.due_date,'9999-12-31'),m.due_km NULLS LAST,m.created_at DESC`, v.id);
    const settings = await one(c, `SELECT warning_days AS "warningDays",urgent_days AS "urgentDays",
      warning_km AS "warningKm",urgent_km AS "urgentKm" FROM fleet_settings WHERE singleton=true`);
    const maintenance = maintenanceRows.map((item) => ({ ...item,
      ...maintenanceStatus(item, currentKm, nowBerlinDay(), settings || {}),
      categoryLabel: maintenanceLabels[item.category] || item.category,
      ...(admin ? {} : { workshop: undefined, costEur: undefined }),
    }));
    const damages = await rows(c, `SELECT d.id,d.place,d.description,d.created,d.closed_at AS "closedAt",
      a.name AS reporter,closer.name AS "closedBy",ARRAY(SELECT p.upload FROM damage_photos p WHERE p.damage=d.id ORDER BY p.upload) AS "photoIds"
      FROM damages d JOIN accounts a ON a.id=d.reporter LEFT JOIN accounts closer ON closer.id=d.closed_by WHERE d.vehicle=$1
      AND ($2::boolean OR (d.closed_at IS NULL AND d.reporter=$3)) ORDER BY d.created DESC,d.id`, v.id, admin, user.id);
    const documents = await rows(c, `SELECT d.id,d.document_name AS name,d.category,d.valid_through::text AS "validThrough",
      d.employee_visible AS "employeeVisible",d.uploaded_at AS "uploadedAt",d.upload AS "uploadId",
      d.maintenance,d.supersedes,d.archived_at AS "archivedAt",u.type AS "fileType",u.id AS upload,
      CASE WHEN $2::boolean THEN uploader.name END AS "uploadedBy"
      FROM vehicle_documents d JOIN uploads u ON u.id=d.upload JOIN accounts uploader ON uploader.id=d.uploaded_by WHERE d.vehicle=$1
      AND ($2::boolean OR (d.employee_visible AND d.archived_at IS NULL AND d.superseded_by IS NULL))
      ORDER BY d.uploaded_at DESC,d.id`, v.id, admin);
    const material = (await rows(c, `SELECT p.name,p.unit,p.target,p.suggested_target AS "suggestedTarget",p.catalog_id AS "materialId",mc.category,mc.precision,
      a.qty,a.state,CASE WHEN p.target IS NOT NULL AND a.qty IS NOT NULL THEN greatest(0,p.target-a.qty) END AS missing
      FROM material_plan p JOIN material_catalog mc ON mc.id=p.catalog_id LEFT JOIN material_actual a ON a.vehicle=p.vehicle AND a.name=p.name WHERE p.vehicle=$1 ORDER BY p.order_index`, v.id)).map((m)=>({
        ...m,target:m.target==null?null:Number(m.target),suggestedTarget:m.suggestedTarget==null?null:Number(m.suggestedTarget),
        qty:m.qty==null?null:Number(m.qty),missing:m.missing==null?null:Number(m.missing),
      }));
    const inventoryEvents = await rows(c, `SELECT e.id,e.recorded_at AS at,a.name AS actor FROM vehicle_inventory_events e
      JOIN accounts a ON a.id=e.account WHERE e.vehicle=$1 ORDER BY e.recorded_at DESC,e.id DESC`, v.id);
    const inventory=inventoryEvents[0]||null;
    const auditEvents=admin?await rows(c,`SELECT l.id,l.kind,l.reason,l.at,a.name AS actor
      FROM audits l JOIN accounts a ON a.id=l.editor WHERE l.subject=$1
      AND l.kind IN ('vehicle-master','vehicle-state','vehicle-document','vehicle-odometer')
      ORDER BY l.at DESC,l.id DESC`,v.id):[];
    const returns = await rows(c, `SELECT x.id,x.end_at AS at,x.start_km AS "startKm",x.end_km AS "endKm",
      x.start_reason AS "startReason",x.end_reason AS "endReason",a.name AS actor
      FROM uses x JOIN accounts a ON a.id=x.driver WHERE x.vehicle=$1 AND x.end_at IS NOT NULL AND ($2::boolean OR x.driver=$3)
      ORDER BY x.end_at DESC,x.id DESC`, v.id,admin,user.id);
    const maintenanceAudits = admin ? await rows(c, `SELECT l.id,l.subject,l.old AS "oldValue",l.new AS "newValue",
      l.reason,l.at,a.name AS actor FROM audits l JOIN accounts a ON a.id=l.editor
      JOIN vehicle_maintenance m ON m.id=l.subject WHERE l.kind='vehicle-maintenance' AND m.vehicle=$1
      ORDER BY l.at,l.id`, v.id) : [];
    const corrections = admin ? await rows(c, `SELECT k.id,k.previous_km AS "previousKm",k.corrected_km AS "correctedKm",
      k.tachometer_replaced AS "tachometerReplaced",k.reason,k.corrected_at AS at,a.name AS editor
      FROM vehicle_km_corrections k JOIN accounts a ON a.id=k.editor WHERE k.vehicle=$1 ORDER BY k.corrected_at DESC,k.id DESC`, v.id) : [];
    const history = [
      ...uses.map((x) => ({id:x.id,at:x.startAt,type:'take',actor:admin?x.driverName:undefined,description:'Fahrzeugübernahme · '+x.startKm+' km',link:'use:'+x.id})),
      ...returns.map((x) => ({id:x.id,at:x.at,type:'return',actor:admin?x.actor:undefined,description:'Fahrzeugrückgabe · '+(x.endKm-x.startKm)+' km',link:'use:'+x.id})),
      ...tripRows.map((x) => ({id:x.id,at:x.start,type:'trip',actor:admin?x.driverName:undefined,description:'Fahrt'+(x.jobName?' · '+x.jobName:''),link:'trip:'+x.id})),
      ...damages.map((x) => ({id:x.id,at:x.created,type:'damage',actor:admin?x.reporter:undefined,description:'Schadensmeldung · '+x.place+': '+x.description,link:'damage:'+x.id})),
      ...damages.filter((x)=>x.closedAt).map((x)=>({id:x.id+':repair',at:x.closedAt,type:'damage-repair',actor:admin?x.closedBy:undefined,description:'Schadensbehebung dokumentiert',link:'damage:'+x.id})),
      ...maintenanceHistoryRows(maintenance,maintenanceAudits,admin),
      ...inventoryEvents.map((x)=>({id:x.id,at:x.at,type:'inventory',actor:admin?x.actor:undefined,description:'Fahrzeugbezogene Bestandsaufnahme',link:'inventory:'+x.id})),
      ...documents.map((x)=>({id:x.id,at:x.uploadedAt,type:'document',actor:admin?x.uploadedBy:undefined,description:'Dokument hochgeladen · '+x.name,link:'document:'+x.id})),
      ...corrections.map((x)=>({id:x.id,at:x.at,type:'odometer',actor:x.editor,description:'Kilometerstand '+(x.previousKm ?? '—')+' → '+x.correctedKm+' km · '+x.reason,link:'odometer:'+x.id})),
      ...auditEvents.map((x)=>({id:String(x.id),at:x.at,type:x.kind,actor:x.actor,description:x.reason,link:x.kind+':'+String(x.id)})),
    ].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).filter((event)=>historyInRange(event,from,to));
    const month = nowBerlinDay().slice(0,7);
    const year = nowBerlinDay().slice(0,4);
    const keyAt=(value,part)=>{if(!value)return '';const p=berlinDateParts(new Date(value));return part==='month'?`${p.year}-${p.month}`:p.year;};
    const validReturns=returns.filter(x=>x.endKm>=x.startKm);
    const monthlyKm = validReturns.filter((x)=>keyAt(x.at,'month')===month).reduce((n,x)=>n+x.endKm-x.startKm,0);
    const yearlyKm = validReturns.filter((x)=>keyAt(x.at,'year')===year).reduce((n,x)=>n+x.endKm-x.startKm,0);
    const completedTripsRow=await one(c,'SELECT count(*)::int AS count FROM trips t JOIN uses x ON x.id=t.usage WHERE x.vehicle=$1 AND t.end_at IS NOT NULL AND ($2::boolean OR x.driver=$3)',v.id,admin,user.id);
    const completedTrips = completedTripsRow?.count||0;
    const active = await one(c, `SELECT x.id,x.driver,a.name AS "driverName",x.start_at AS "startAt"
      FROM uses x JOIN accounts a ON a.id=x.driver WHERE x.vehicle=$1 AND x.end_at IS NULL`,v.id);
    const settingsRow = admin ? await one(c,'SELECT * FROM fleet_settings WHERE singleton=true') : undefined;
    const company = await one(c,'SELECT organization_name,logo FROM appearance WHERE singleton=true');
    return {
      vehicle:{ id:v.id,name:v.name,plate:v.plate,model:v.model,manufacturer:v.manufacturer,
        internalNumber:admin?v.internal_number:undefined,vin:admin?v.vin:undefined,
        firstRegistration:v.first_registration instanceof Date ? dateOnly(v.first_registration) : v.first_registration,fuelType:v.fuel_type,vehicleType:v.vehicle_type,
        imageUrl:fileURL(v.image_upload),notes:admin?v.notes:undefined,adminState:v.admin_state,
        adminStateLabel:vehicleStates[v.admin_state]||v.admin_state,busy:!!active,activeDriver:admin?active?.driverName:undefined,
        currentKm,returned:odometer?.at||null,updatedAt:v.updated_at },
      uses,trips:tripRows.map((x)=>({...x,distanceKm:durationKm({startKm:x.startKm,endKm:x.endKm})})),
      maintenance,damages:damages.map((x)=>({...x,photos:x.photoIds.map(fileURL),photoIds:undefined})),
      documents:documents.map((x)=>({...x,url:fileURL(x.upload),uploadId:undefined,upload:undefined,fileType:x.fileType})),
      material,lastInventory:inventory?.at||null,history,statistics:{currentKm,monthlyKm,yearlyKm,completedTrips,
        monthlyRange:month,yearlyRange:year,missingOdometer:currentKm==null,invalidKilometerReturns:returns.length-validReturns.length},
      kmCorrections:corrections,settings:settingsRow,
      branding:{companyName:company?.organization_name||'',logo:fileURL(company?.logo)},
    };
  });
}

export async function fleetReport(user, query = {}) {
  ensure(user.role === 'admin', 'Fahrzeugberichte sind dem Büro vorbehalten.',403);
  const kind = query.kind || 'overview';
  ensure(['overview','trips','maintenance','history'].includes(kind),'Berichtstyp prüfen.');
  const vehicles = await rows(db, `SELECT v.id,v.name,v.manufacturer,v.model,v.plate,v.admin_state,
    coalesce(o.km,v.baseline) AS "currentKm" FROM vehicles v LEFT JOIN LATERAL
    (SELECT km FROM (SELECT x.end_km AS km,x.end_at AS at,1 priority,x.id::text id FROM uses x WHERE x.vehicle=v.id AND x.end_at IS NOT NULL
    UNION ALL SELECT k.corrected_km,k.corrected_at,2,k.id::text FROM vehicle_km_corrections k WHERE k.vehicle=v.id)
    e ORDER BY at DESC,priority DESC,id DESC LIMIT 1) o ON true
    WHERE ($1::uuid IS NULL OR v.id=$1) ORDER BY v.name`, query.vehicle ? ident(query.vehicle) : null);
  const from = rangeFilter(query.from), to = rangeFilter(query.to);
  ensure(!from||!to||from<=to,'Zeitraum prüfen.');
  const output = [];
  for (const v of vehicles) {
    const detail = await readVehicleDetail(user,v.id,{from,to});
    if(kind==='overview') output.push({vehicle:detail.vehicle,openDamages:detail.damages.filter(x=>!x.closedAt).length,
      maintenance:detail.maintenance.filter(x=>!['completed','cancelled'].includes(x.status)).map(x=>x.label).join(', '),materialMissing:detail.material.reduce((n,x)=>n+(x.missing||0),0)});
    if(kind==='trips') output.push(...detail.trips.map(x=>({vehicleName:v.name,plate:v.plate,...x})));
    if(kind==='maintenance') output.push(...detail.maintenance.map(x=>({vehicleName:v.name,plate:v.plate,...x})));
    if(kind==='history') output.push(...detail.history.map(x=>({vehicleName:v.name,plate:v.plate,...x})));
  }
  const brand=await one(db,'SELECT organization_name,logo FROM appearance WHERE singleton=true');
  return {kind,from,to,vehicles,rows:output,companyName:brand?.organization_name||'',logo:brand?.logo||null,createdAt:new Date().toISOString()};
}
