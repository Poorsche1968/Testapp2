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
    (SELECT max(e.recorded_at) FROM vehicle_inventory_events e WHERE e.vehicle=v.id) AS "materialCountAt",
    (SELECT CASE WHEN $3::boolean OR e.account=$2 THEN e.account_name END FROM vehicle_inventory_events e WHERE e.vehicle=v.id ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1) AS "materialCountBy",
    (SELECT e.notes FROM vehicle_inventory_events e WHERE e.vehicle=v.id ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1) AS "materialCountNotes",
    EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.end_at IS NULL) AS busy,
    CASE WHEN $3::boolean THEN (SELECT a.name FROM uses x JOIN accounts a ON a.id=x.driver WHERE x.vehicle=v.id AND x.end_at IS NULL LIMIT 1) END AS "currentDriver",
    (SELECT count(*)::int FROM damages d WHERE d.vehicle=v.id AND d.closed_at IS NULL) AS "openDamages",
    ARRAY(SELECT upload FROM use_photos WHERE usage=l.id AND purpose='return' ORDER BY slot) AS photos,
    coalesce((SELECT jsonb_agg(jsonb_build_object('name',p.name,'unit',p.unit,'target',p.target,'suggestedTarget',p.suggested_target,'qty',a.qty,'state',a.state,'materialId',p.catalog_id,'category',k.name,'categoryId',mc.category_id,'precision',mc.precision,'archived',mc.archived,'active',mc.active,'articleNumber',mc.article_number,'description',mc.description,'imageUpload',mc.image_upload,'lastConfirmedAt',(SELECT e.recorded_at FROM vehicle_inventory_events e CROSS JOIN LATERAL jsonb_array_elements(e.snapshot) item WHERE e.vehicle=p.vehicle AND (item->>'materialId'=p.catalog_id::text OR lower(item->>'name')=lower(p.name)) AND item->>'qty' IS NOT NULL ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1),'lastUpdatedAt',(SELECT mm.recorded_at FROM material_movements mm WHERE mm.vehicle=p.vehicle AND mm.material_id=p.catalog_id ORDER BY mm.recorded_at DESC,mm.id DESC LIMIT 1),'lastUpdatedBy',(SELECT CASE WHEN $3::boolean OR mm.actor=$2 THEN mm.actor_name END FROM material_movements mm WHERE mm.vehicle=p.vehicle AND mm.material_id=p.catalog_id ORDER BY mm.recorded_at DESC,mm.id DESC LIMIT 1)) ORDER BY p.order_index)
      FROM material_plan p JOIN material_catalog mc ON mc.id=p.catalog_id JOIN material_categories k ON k.id=mc.category_id LEFT JOIN material_actual a ON a.vehicle=p.vehicle AND a.name=p.name WHERE p.vehicle=v.id),'[]'::jsonb) AS material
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
      material:v.material.map((m)=>({...m,target:m.target==null?null:Number(m.target),suggestedTarget:m.suggestedTarget==null?null:Number(m.suggestedTarget),qty:m.qty==null?null:Number(m.qty),imageUrl:m.imageUpload?uploadURL(m.imageUpload):null})),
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
    const materialCatalog = admin ? await rows(c, `SELECT m.id,m.name,k.name AS category,m.category_id AS "categoryId",m.unit,m.precision,m.archived,m.active,
      m.article_number AS "articleNumber",m.description,m.image_upload AS "imageUpload",m.created_at AS "createdAt",m.updated_at AS "updatedAt",
      created.name AS "createdBy",updated.name AS "updatedBy"
      FROM material_catalog m JOIN material_categories k ON k.id=m.category_id
      LEFT JOIN accounts created ON created.id=m.created_by LEFT JOIN accounts updated ON updated.id=m.updated_by
      ORDER BY m.archived,m.active DESC,m.name`) : [];
    for (const item of materialCatalog) item.imageUrl=uploadURL(item.imageUpload);
    const materialCategories = admin ? await rows(c, `SELECT id,name,sort_order AS "sortOrder",archived
      FROM material_categories ORDER BY archived,sort_order,name`) : [];
    const materialMovements = await rows(c, `SELECT m.id,m.material_id AS "materialId",m.material_name AS "materialName",
      m.unit,m.kind,m.purpose,mc.category,m.vehicle,v.name AS "vehicleName",m.related_vehicle AS "relatedVehicle",
      rv.name AS "relatedVehicleName",m.amount,m.before_qty AS "beforeQty",m.after_qty AS "afterQty",
      m.related_before_qty AS "relatedBeforeQty",m.related_after_qty AS "relatedAfterQty",m.reason,
      m.job,j.number||' · '||j.name AS "jobName",m.reference,m.recorded_at AS at,
      CASE WHEN $1::boolean THEN m.actor_name END AS actor
      FROM material_movements m JOIN vehicles v ON v.id=m.vehicle JOIN material_catalog mc ON mc.id=m.material_id
      LEFT JOIN vehicles rv ON rv.id=m.related_vehicle
      LEFT JOIN jobs j ON j.id=m.job
      WHERE $1::boolean OR (m.actor=$2 AND ($3::uuid[] IS NULL OR m.vehicle=ANY($3) OR m.related_vehicle=ANY($3)))
      ORDER BY m.recorded_at DESC,m.id DESC LIMIT 300`, admin, u.id, access);
    for (const m of materialMovements)
      for (const field of ['amount','beforeQty','afterQty','relatedBeforeQty','relatedAfterQty'])
        if (m[field] != null) m[field] = Number(m[field]);
    const inventoryEvents=await rows(c,`SELECT e.id,e.vehicle,v.name AS "vehicleName",v.plate,e.recorded_at AS at,
      e.snapshot,e.previous_snapshot AS "previousSnapshot",e.notes,e.origin,
      CASE WHEN $1::boolean OR e.account=$2 THEN e.account_name END AS actor
      FROM vehicle_inventory_events e JOIN vehicles v ON v.id=e.vehicle
      WHERE ($1::boolean OR v.admin_state<>'archived') AND
      ($3::uuid[] IS NULL OR e.vehicle=ANY($3) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=e.vehicle AND x.driver=$2 AND x.end_at IS NULL))
      AND ($1::boolean OR e.account=$2)
      ORDER BY e.recorded_at DESC,e.id DESC LIMIT 500`,admin,u.id,access);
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
      materials: {
        catalog: materialCatalog,
        categories: materialCategories,
        movements: materialMovements,
        inventoryEvents,
        assigned: vehicles.reduce((n,v) => n + v.material.length, 0),
        known: vehicles.reduce((n,v) => n + v.material.filter(m => m.qty != null).length, 0),
        shortages: vehicles.reduce((n,v) => n + v.material.filter(m => m.qty != null && m.target != null && m.qty < m.target).length, 0),
      },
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
   OR (u.kind='material_image' AND EXISTS(SELECT 1 FROM material_catalog m WHERE m.image_upload=u.id AND m.active AND NOT m.archived AND
     ($2::boolean OR EXISTS(SELECT 1 FROM material_plan p JOIN vehicles v ON v.id=p.vehicle WHERE p.catalog_id=m.id AND
       ($4::uuid[] IS NULL OR v.id=ANY($4) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.driver=$3 AND x.end_at IS NULL))))))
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
