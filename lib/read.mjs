import { db, tx, one, rows, uploadURL, ident, fail } from './core.mjs';
import { readPausePlan, readPausePreferences } from './work-pause.mjs';
import { readWorkToday } from './work-management.mjs';
import { fleetOverview, vehicleScope } from './fleet.mjs';

const latest =
  'SELECT DISTINCT ON(vehicle) id,vehicle,end_at,end_km FROM uses WHERE end_at IS NOT NULL ORDER BY vehicle,end_at DESC,id DESC';
const assetList = (a) => (a || []).map(uploadURL);
const scope = (u) => (u.role === 'admin' ? null : u.vehicle_access);
export async function state(u) {
  if (!u) return { user: null };
  return tx(async (c) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const admin = u.role === 'admin',
      access = scope(u);
    const vehicles = (
      await rows(
        c,
        `SELECT v.id,v.name,v.plate,v.model,v.qr,v.requirements,v.manufacturer,v.internal_number AS "internalNumber",
    v.vin,v.first_registration::text AS "firstRegistration",v.fuel_type AS "fuelType",v.vehicle_type AS "vehicleType",
    v.image_upload AS "imageUpload",v.admin_state AS "adminState",v.notes,v.updated_at AS "updatedAt",
    coalesce(o.km,v.baseline) AS last,o.at AS returned,
    EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.end_at IS NULL) AS busy,
    CASE WHEN $3::boolean THEN (SELECT a.name FROM uses x JOIN accounts a ON a.id=x.driver WHERE x.vehicle=v.id AND x.end_at IS NULL LIMIT 1) END AS "currentDriver",
    (SELECT count(*)::int FROM damages d WHERE d.vehicle=v.id AND d.closed_at IS NULL) AS "openDamages",
    ARRAY(SELECT upload FROM use_photos WHERE usage=l.id AND purpose='return' ORDER BY slot) AS photos,
    coalesce((SELECT jsonb_agg(jsonb_build_object('name',p.name,'unit',p.unit,'target',p.target,'suggestedTarget',p.suggested_target,'qty',a.qty,'state',a.state) ORDER BY p.order_index)
      FROM material_plan p LEFT JOIN material_actual a USING(vehicle,name) WHERE p.vehicle=v.id),'[]'::jsonb) AS material
    FROM vehicles v LEFT JOIN LATERAL (SELECT km,at FROM (
      SELECT x.end_km AS km,x.end_at AS at,1 AS priority,x.id::text AS id FROM uses x WHERE x.vehicle=v.id AND x.end_at IS NOT NULL
      UNION ALL SELECT k.corrected_km,k.corrected_at,2,k.id::text FROM vehicle_km_corrections k WHERE k.vehicle=v.id
    ) odometer_events ORDER BY at DESC,priority DESC,id DESC LIMIT 1) o ON true
    LEFT JOIN (${latest}) l ON l.vehicle=v.id
    WHERE ($3::boolean OR v.admin_state<>'archived') AND
      ($1::uuid[] IS NULL OR v.id=ANY($1) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.driver=$2 AND x.end_at IS NULL))
    ORDER BY v.name,v.id`,
        access,
        u.id,
        admin,
      )
    ).map((v) => ({ ...v, photos: assetList(v.photos),imageUrl:v.imageUpload?uploadURL(v.imageUpload):null,
      internalNumber:admin?v.internalNumber:undefined,vin:admin?v.vin:undefined,notes:admin?v.notes:undefined }));
    const damages = (
      await rows(
        c,
        `SELECT d.id,d.vehicle,d.place,d.description,d.created,d.closed_at IS NOT NULL AS closed,
    ARRAY(SELECT upload FROM damage_photos WHERE damage=d.id ORDER BY upload) AS photos
    FROM damages d WHERE ($1::boolean OR d.closed_at IS NULL) AND ($2::uuid[] IS NULL OR d.vehicle=ANY($2))
    ORDER BY d.created DESC`,
        admin,
        access,
      )
    ).map((d) => ({ ...d, photos: assetList(d.photos) }));
    const trips = await rows(
      c,
      `SELECT t.id,x.vehicle,x.driver,v.name AS "vehicleName",a.name AS "driverName",
    j.id AS job,j.number||' · '||j.name AS "jobName",t.start_at AS start,t.end_at AS end
    FROM trips t JOIN uses x ON x.id=t.usage JOIN vehicles v ON v.id=x.vehicle
    JOIN accounts a ON a.id=x.driver LEFT JOIN jobs j ON j.id=t.job
    WHERE $1::boolean OR x.driver=$2 ORDER BY t.start_at DESC,t.id DESC`,
      admin,
      u.id,
    );
    const active = await one(
      c,
      `SELECT x.id,x.vehicle,x.start_km AS km,x.start_at AS start,
    (SELECT jsonb_build_object('id',t.id,'start',t.start_at,'job',t.job) FROM trips t WHERE t.usage=x.id AND t.end_at IS NULL) AS trip
    FROM uses x WHERE x.driver=$1 AND x.end_at IS NULL`,
      u.id,
    );
    const returns = admin
      ? (
          await rows(
            c,
            `SELECT x.id,x.vehicle,x.start_km AS "startKm",x.end_km AS "endKm",x.end_at AS end,
   x.material_snapshot AS material,
   ARRAY(SELECT upload FROM use_photos WHERE usage=x.id AND purpose='return' ORDER BY slot) AS photos,
   (SELECT upload FROM use_photos WHERE usage=x.id AND purpose='start_odo') AS "startOdo",
   (SELECT upload FROM use_photos WHERE usage=x.id AND purpose='start_condition') AS "startCondition",
   (SELECT upload FROM use_photos WHERE usage=x.id AND purpose='end_odo') AS "endOdo"
   FROM uses x WHERE x.end_at IS NOT NULL ORDER BY x.end_at DESC,x.id DESC`,
          )
        ).map((r) => ({
          ...r,
          photos: assetList(r.photos),
          startOdo: uploadURL(r.startOdo),
          startCondition: uploadURL(r.startCondition),
          endOdo: uploadURL(r.endOdo),
        }))
      : [];
    const pending = admin
      ? await rows(
          c,
          `SELECT k.id,k.expected,k.proposed,k.reason,k.resolved_at IS NOT NULL AS resolved,v.name AS "vehicleName",a.name AS "driverName"
   FROM km_reviews k JOIN vehicles v ON v.id=k.vehicle JOIN accounts a ON a.id=k.driver ORDER BY k.resolved_at NULLS FIRST,k.id`,
        )
      : [];
    const audits = admin
      ? await rows(
          c,
          'SELECT l.kind,l.subject,l.old,l.new,l.reason,l.at,a.name AS editor FROM audits l JOIN accounts a ON a.id=l.editor ORDER BY l.at DESC,l.id DESC',
        )
      : [];
    const users = admin
      ? await rows(
          c,
          'SELECT id,name,email,role,disabled,vehicle_access AS access FROM accounts ORDER BY name,id',
        )
      : [];
    const jobs = await rows(
      c,
      'SELECT id,number,name FROM jobs ORDER BY number',
    );
    const branding = await one(c, 'SELECT logo,organization_name FROM appearance');
    const workStamps = await rows(
      c,
      'SELECT event,location,stamped_at AS at,automatic FROM effective_work_stamps WHERE account=$1 ORDER BY id DESC LIMIT 60',
      u.id,
    );
    const teamWorkStamps = admin
      ? await rows(
          c,
          'SELECT s.event,s.location,s.stamped_at AS at,s.automatic,a.name FROM effective_work_stamps s JOIN accounts a ON a.id=s.account ORDER BY s.stamped_at DESC,s.id DESC LIMIT 500',
        )
      : [];
    return {
      user: { id: u.id, name: u.name, role: u.role },
      appearance: u.appearance,
      vehicles,
      fleet: await fleetOverview(c,u,vehicles),
      damages,
      trips,
      active: active ?? null,
      returns,
      pending,
      audits,
      users,
      jobs,
      workStamps,
      workToday: await readWorkToday(c, u.id),
      workPause: await readPausePreferences(c, u.id),
      workPausePlan: (await readPausePlan(c, u.id)) || null,
      teamWorkStamps,
      logo: uploadURL(branding.logo),
      companyName: branding.organization_name,
    };
  });
}
export async function readableFile(u, id) {
  const f = await one(
    db,
    `SELECT u.id,u.type,u.kind FROM uploads u WHERE u.id=$1 AND (
   EXISTS(SELECT 1 FROM appearance a WHERE a.logo=u.id)
   OR (u.kind='logo' AND $2::boolean AND u.owner=$3)
   OR (u.kind='vehicle_image' AND EXISTS(SELECT 1 FROM vehicles v WHERE v.image_upload=u.id AND
     ($2::boolean OR $4::uuid[] IS NULL OR v.id=ANY($4) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.driver=$3 AND x.end_at IS NULL))))
   OR (u.kind='vehicle_document' AND EXISTS(SELECT 1 FROM vehicle_documents d JOIN vehicles v ON v.id=d.vehicle
     WHERE d.upload=u.id AND ($2::boolean OR (d.employee_visible AND d.archived_at IS NULL AND d.superseded_by IS NULL AND
       ($4::uuid[] IS NULL OR v.id=ANY($4) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.driver=$3 AND x.end_at IS NULL))))))
   OR (u.kind='photo' AND (
     $2::boolean
     OR (u.owner=$3 AND NOT EXISTS(SELECT 1 FROM use_photos WHERE upload=u.id) AND NOT EXISTS(SELECT 1 FROM damage_photos WHERE upload=u.id))
     OR EXISTS(SELECT 1 FROM use_photos p JOIN uses x ON x.id=p.usage WHERE p.upload=u.id AND (
       (p.purpose<>'return' AND x.driver=$3) OR (
       p.purpose='return' AND ($4::uuid[] IS NULL OR x.vehicle=ANY($4)) AND
       x.id=(SELECT t.id FROM uses t WHERE t.vehicle=x.vehicle AND t.end_at IS NOT NULL ORDER BY t.end_at DESC,t.id DESC LIMIT 1)
     )))
     OR EXISTS(SELECT 1 FROM damage_photos p JOIN damages d ON d.id=p.damage WHERE p.upload=u.id AND d.closed_at IS NULL AND ($4::uuid[] IS NULL OR d.vehicle=ANY($4)))
   )))`,
    ident(id),
    u.role === 'admin',
    u.id,
    scope(u),
  );
  if (!f) fail('Bild nicht gefunden.', 404);
  return f;
}
