import {
  uuid,
  hash,
  tx,
  rows,
  one,
  fail,
  ensure,
  string,
  numeric,
  ident,
  timestamp,
  passwordHash,
  passwordMatches,
  validateEmail,
  writeMaterial,
  getMaterial,
  standard,
  storage,
} from './core.mjs';
import { cleanLook } from './appearance.mjs';
import { workAction } from './work-management.mjs';
import { latestOdometer } from './fleet.mjs';
import {
  reconcileDuePause,
  savePausePreferences,
  stampWork,
} from './work-pause.mjs';
import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';

const actionNames = new Set([
  'take',
  'start',
  'end',
  'return',
  'damage',
  'inventory',
  'saveMaterial',
  'copyMaterial',
  'saveMaterialCatalog',
  'saveMaterialCategory',
  'materialMovement',
  'saveDamage',
  'closeDamage',
  'saveJob',
  'saveVehicle',
  'saveUser',
  'logo',
  'organization',
  'correctTrip',
  'correctKm',
  'resolve',
  'profileLook',
  'setPassword',
  'workStamp',
  'workPausePreferences',
  'workModel', 'workRules', 'workCorrection', 'workReview', 'workAdminPause',
  'workOrder','workOtherSetting','workActivity','workActivityDelete','workPeriod',
  'archiveVehicle','correctVehicleOdometer','saveMaintenance','saveVehicleDocument',
  'archiveVehicleDocument','fleetSettings',
  'vehicleState',
]);
const adminActions = new Set([
  'saveMaterial',
  'copyMaterial',
  'saveMaterialCatalog',
  'saveMaterialCategory',
  'saveDamage',
  'closeDamage',
  'saveJob',
  'saveVehicle',
  'saveUser',
  'logo',
  'organization',
  'correctTrip',
  'correctKm',
  'resolve',
  'workModel', 'workRules', 'workReview', 'workAdminPause',
  'workOrder','workOtherSetting','workPeriod',
  'archiveVehicle','correctVehicleOdometer','saveMaintenance','saveVehicleDocument',
  'archiveVehicleDocument','fleetSettings',
  'vehicleState',
]);

async function changePassword(u, p) {
  const target = p.id ? ident(p.id) : u.id;
  ensure(
    !p.id || u.role === 'admin',
    'Diese Aktion ist dem Büro vorbehalten.',
    403,
  );
  ensure(
    p.password === p.confirm,
    'Die neuen Passwörter stimmen nicht überein.',
  );
  const next = await passwordHash(p.password);
  return tx(async (c) => {
    const account = await one(
      c,
      'SELECT password_hash,disabled FROM accounts WHERE id=$1 FOR UPDATE',
      target,
    );
    ensure(account, 'Das Konto wurde nicht gefunden.', 404);
    if (!p.id) {
      ensure(
        !account.disabled &&
          typeof p.current === 'string' &&
          p.current.length <= 128 &&
          (await passwordMatches(p.current, account.password_hash)),
        'Das aktuelle Passwort stimmt nicht.',
        403,
      );
    }
    await c.query('UPDATE accounts SET password_hash=$1 WHERE id=$2', [
      next,
      target,
    ]);
    await c.query('DELETE FROM sessions WHERE account=$1', [target]);
    return { saved: true, reauthenticate: target === u.id };
  });
}
const cleanReason = (p) => string(p.reason ?? '', 'Begründung', 500, 0);
const bounded = (x, max) => {
  ensure(Array.isArray(x) && x.length <= max, 'Zu viele Einträge.');
  return x;
};
function exactQuantity(value, label, precision = 3, allowZero = true) {
  ensure(typeof value === 'number' && Number.isFinite(value), label + ' prüfen.');
  ensure(value >= (allowZero ? 0 : Number.EPSILON) && value <= 999999999,
    label + ' außerhalb des zulässigen Bereichs.');
  const scale = 10 ** precision;
  ensure(Math.abs(value * scale - Math.round(value * scale)) < 1e-7,
    label + ' hat mehr Nachkommastellen als die Einheit erlaubt.');
  return Number(value.toFixed(precision));
}
function quantityUnits(value, precision) {
  return Math.round(Number(value) * (10 ** precision));
}
function unitsQuantity(value, precision) {
  const quantity=Number((value / (10 ** precision)).toFixed(precision));
  ensure(Number.isFinite(quantity)&&quantity>=0&&quantity<=999999999,'Berechneter Bestand außerhalb des zulässigen Bereichs.');
  return quantity;
}
async function lockVehicles(c, ids) {
  const sorted = [...new Set(ids.map(ident))].sort();
  const locked = await rows(c,
    'SELECT id FROM vehicles WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
    sorted,
  );
  ensure(locked.length === sorted.length, 'Fahrzeug nicht gefunden.', 404);
}
async function assignedMaterial(c, vehicle, materialId) {
  const item = await one(c, `SELECT p.vehicle,p.name,p.unit,p.catalog_id AS "materialId",
    mc.precision,mc.archived,mc.active,a.qty,a.state FROM material_plan p JOIN material_catalog mc ON mc.id=p.catalog_id
    LEFT JOIN material_actual a ON a.vehicle=p.vehicle AND a.name=p.name
    WHERE p.vehicle=$1 AND p.catalog_id=$2 FOR UPDATE OF p,mc`, vehicle, materialId);
  ensure(item, 'Material ist diesem Fahrzeug nicht zugeordnet.', 409);
  if (item.qty != null) item.qty = Number(item.qty);
  return item;
}
async function storeMaterialMovement(c, u, p, data) {
  await c.query(`INSERT INTO material_movements(request_key,material_id,material_name,unit,kind,purpose,
    vehicle,related_vehicle,amount,before_qty,after_qty,related_before_qty,related_after_qty,
    reason,job,reference,actor,actor_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
  [ident(p.key), data.materialId, data.name, data.unit, data.kind, data.purpose||'other', data.vehicle,
    data.relatedVehicle ?? null, data.amount, data.beforeQty ?? null, data.afterQty ?? null,
    data.relatedBeforeQty ?? null, data.relatedAfterQty ?? null, data.reason,
    data.job ?? null, data.reference ?? null, u.id, u.name]);
}
const photoId = (url) => {
  ensure(
    typeof url === 'string' && url.startsWith('/api/file/'),
    'Ungültiges Foto.',
  );
  return ident(url.slice(10));
};
const toJson = (x) => JSON.stringify(x);
async function getVehicle(c, user, id, returning = false) {
  const v = await one(
    c,
    'SELECT * FROM vehicles WHERE id=$1 FOR UPDATE',
    ident(id),
  );
  ensure(v, 'Fahrzeug nicht gefunden.', 404);
  ensure(
    user.role === 'admin' ||
      user.vehicle_access === null ||
      user.vehicle_access.includes(v.id) ||
      returning,
    'Fahrzeug nicht freigegeben.',
    403,
  );
  return v;
}
async function latest(c, v) {
  const event=await latestOdometer(c,v.id);
  return event?{id:event.id,end_km:event.km}:null;
}
async function ownUse(c, u, id) {
  const x = await one(
    c,
    'SELECT * FROM uses WHERE id=$1 AND driver=$2 AND end_at IS NULL FOR UPDATE',
    ident(id),
    u.id,
  );
  ensure(x, 'Keine aktive Fahrzeugübernahme gefunden.', 409);
  return x;
}
async function job(c, id) {
  if (!id) return null;
  const x = await one(c, 'SELECT id FROM jobs WHERE id=$1', ident(id));
  ensure(x, 'Auftrag nicht gefunden.');
  return x.id;
}
async function uploadFor(c, u, url, kind = 'photo') {
  const id = photoId(url);
  const photo = await one(
    c,
    'SELECT id FROM uploads WHERE id=$1 AND owner=$2 AND kind=$3 FOR UPDATE',
    id,
    u.id,
    kind,
  );
  ensure(photo, 'Dieses Bild steht für die Aktion nicht zur Verfügung.', 403);
  if (kind === 'photo') {
    const used = await one(
      c,
      'SELECT 1 FROM use_photos WHERE upload=$1 UNION ALL SELECT 1 FROM damage_photos WHERE upload=$1',
      id,
    );
    ensure(!used, 'Das Bild ist bereits einer Dokumentation zugeordnet.', 409);
  }
  return id;
}
async function addPhoto(c, u, use, purpose, slot, url) {
  if (!url) return;
  await c.query(
    'INSERT INTO use_photos(usage,purpose,slot,upload) VALUES($1,$2,$3,$4)',
    [use, purpose, slot, await uploadFor(c, u, url)],
  );
}
async function addDamage(c, u, v, p, id = null) {
  const damage = id || uuid(),
    place = string(p.place, 'Betroffene Stelle'),
    description = string(p.description, 'Schadensbeschreibung', 1000);
  if (id) {
    const changed = await c.query(
      'UPDATE damages SET place=$1,description=$2 WHERE id=$3 AND closed_at IS NULL',
      [place, description, id],
    );
    ensure(changed.rowCount, 'Offener Schaden nicht gefunden.', 404);
  } else
    await c.query(
      'INSERT INTO damages(id,vehicle,reporter,place,description) VALUES($1,$2,$3,$4,$5)',
      [damage, v, u.id, place, description],
    );
  for (const url of bounded(p.photos ?? [], 8))
    await c.query('INSERT INTO damage_photos VALUES($1,$2)', [
      damage,
      await uploadFor(c, u, url),
    ]);
}
async function kmReview(c, u, kind, v, usage, expected, proposed, reason) {
  const prev = await one(
    c,
    'SELECT * FROM km_reviews WHERE kind=$1 AND vehicle=$2 AND driver=$3 AND usage IS NOT DISTINCT FROM $4::uuid AND expected=$5 AND proposed=$6 AND used_at IS NULL FOR UPDATE',
    kind,
    v,
    u.id,
    usage,
    expected,
    proposed,
  );
  if (prev?.resolved_at) return prev.id;
  if (!prev)
    await c.query(
      'INSERT INTO km_reviews(id,kind,vehicle,driver,usage,expected,proposed,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        uuid(),
        kind,
        v,
        u.id,
        usage,
        expected,
        proposed,
        reason || 'Keine zusätzliche Angabe',
      ],
    );
  return null;
}
const blockedKm = {
  blocked:
    'Kilometerstand liegt unter dem Vergleichswert. Die Klärung wurde dem Büro vorgelegt. Lass dieses Formular geöffnet und sende es nach Freigabe erneut.',
};
function defineItems(raw) {
  const items = bounded(raw, 150).map((m) => ({
    name: string(m.name, 'Artikel'),
    unit: string(m.unit, 'Einheit', 30),
    target: m.target == null ? null : exactQuantity(m.target, 'Soll-Menge'),
    suggestedTarget:
      m.suggestedTarget == null
        ? null
        : exactQuantity(m.suggestedTarget, 'Soll-Vorschlag'),
    qty: m.qty == null ? null : exactQuantity(m.qty, 'Ist-Menge'),
    expectedQty: Object.hasOwn(m, 'expectedQty')
      ? m.expectedQty == null ? null : exactQuantity(m.expectedQty, 'Vergleichsbestand')
      : undefined,
    state: string(m.state ?? '', 'Zustand', 120, 0),
  }));
  ensure(
    new Set(items.map((x) => x.name.toLowerCase())).size === items.length,
    'Jeder Artikel darf nur einmal vorkommen.',
  );
  return items;
}
async function setActual(c, id, items) {
  for (const m of items)
    await c.query(
      'INSERT INTO material_actual VALUES($1,$2,$3,$4) ON CONFLICT(vehicle,name) DO UPDATE SET qty=excluded.qty,state=excluded.state',
      [id, m.name, m.qty, m.state],
    );
}
async function audit(c, u, kind, id, old, next, reason) {
  await c.query(
    'INSERT INTO audits(kind,subject,old,new,reason,editor) VALUES($1,$2,$3,$4,$5,$6)',
    [kind, id, toJson(old), toJson(next), reason, u.id],
  );
}
async function action(c, u, a, p) {
  if (['workModel', 'workRules', 'workCorrection', 'workReview', 'workAdminPause',
    'workOrder','workOtherSetting','workActivity','workActivityDelete','workPeriod'].includes(a))
    return workAction(c, u, a, p);
  if (a === 'workStamp') return stampWork(c, u.id, p);
  if (a === 'workPausePreferences') return savePausePreferences(c, u.id, p);
  if (a === 'profileLook') {
    await c.query('UPDATE accounts SET appearance=$1 WHERE id=$2', [
      toJson(cleanLook(p.look)),
      u.id,
    ]);
    return;
  }
  if (a === 'organization') {
    const old = await one(c,'SELECT organization_name FROM appearance FOR UPDATE');
    const name = string(p.name ?? '', 'Unternehmensname', 120, 0);
    await c.query('UPDATE appearance SET organization_name=$1',[name]);
    await audit(c,u,'branding',null,old.organization_name,name,'Unternehmensname aktualisiert');
    return;
  }
  const instant = () => {
    const now = new Date();
    if (p.time == null) return now;
    const chosen = timestamp(p.time);
    ensure(
      chosen.getTime() <= now.getTime(),
      'Der Zeitpunkt darf nicht in der Zukunft liegen.',
    );
    return chosen;
  };
  if (a === 'saveMaterialCatalog') {
    const id = p.id ? ident(p.id) : uuid();
    const previousMaster = p.id ? await one(c,'SELECT id,category_id FROM material_catalog WHERE id=$1',id) : null;
    if (p.id) ensure(previousMaster, 'Material nicht gefunden.', 404);
    const name = string(p.name, 'Materialname', 120),
      categoryId = p.categoryId ? ident(p.categoryId) : previousMaster?.category_id,
      unit = string(p.unit, 'Einheit', 30),
      precision = Number(p.precision ?? 0),
      archived = p.archived === true,
      active = p.archived === true ? false : p.active !== false,
      articleNumber = string(p.articleNumber ?? old?.article_number ?? '', 'Artikelnummer', 80, 0) || null,
      description = string(p.description ?? old?.description ?? '', 'Beschreibung', 1000, 0),
      imageId = p.image ? await uploadFor(c,u,p.image,'material_image') : null;
    ensure(Number.isInteger(precision) && precision >= 0 && precision <= 3,
      'Nachkommastellen müssen zwischen 0 und 3 liegen.');
    const category = await one(c,'SELECT id,name,archived FROM material_categories WHERE id=$1 FOR UPDATE',categoryId);
    ensure(category && !category.archived, 'Bitte eine aktive Materialkategorie auswählen.',409);
    const old = p.id ? await one(c,'SELECT * FROM material_catalog WHERE id=$1 FOR UPDATE',id) : null;
    if (old) {
      const assigned = await one(c,
        'SELECT 1 FROM material_plan WHERE catalog_id=$1 LIMIT 1', id);
      ensure(!assigned || old.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'),
        'Der Name kann erst geändert werden, wenn das Material von allen Fahrzeugen entfernt wurde.', 409);
      ensure(!assigned || (old.unit === unit && Number(old.precision) === precision),
        'Einheit und Genauigkeit können bei zugeordnetem Material nicht geändert werden.', 409);
      if (archived) {
        const remaining = await one(c, `SELECT 1 FROM material_plan p LEFT JOIN material_actual a
          ON a.vehicle=p.vehicle AND a.name=p.name WHERE p.catalog_id=$1 AND (a.qty IS NULL OR a.qty<>0) LIMIT 1`, id);
        ensure(!remaining, 'Archivierung erst möglich, wenn alle Fahrzeugbestände bestätigt null sind.',409);
      }
      const clash = await one(c,
        'SELECT 1 FROM material_catalog WHERE lower(name)=lower($1) AND id<>$2', name, id);
      ensure(!clash, 'Dieser Materialname ist bereits vorhanden.', 409);
      await c.query(`UPDATE material_catalog SET name=$1,category=$2,category_id=$3,unit=$4,precision=$5,
        archived=$6,active=$7,article_number=$8,description=$9,image_upload=coalesce($10,image_upload),
        updated_by=$11,updated_at=clock_timestamp() WHERE id=$12`,
      [name, category.name, category.id, unit, precision, archived, active, articleNumber, description, imageId, u.id, id]);
    } else {
      ensure(!archived, 'Ein neues Material kann nicht archiviert angelegt werden.');
      await c.query(`INSERT INTO material_catalog(id,name,category,category_id,unit,precision,active,
        article_number,description,image_upload,created_by,updated_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)`,
      [id, name, category.name, category.id, unit, precision, active, articleNumber, description, imageId, u.id]);
    }
    await audit(c, u, 'material-master', id, old, { name, category:category.name, unit, precision, archived, active, articleNumber, description },
      old ? 'Materialstamm aktualisiert' : 'Materialstamm angelegt');
    return;
  }
  if (a === 'saveMaterialCategory') {
    const id=p.id?ident(p.id):uuid(), old=p.id?await one(c,'SELECT * FROM material_categories WHERE id=$1 FOR UPDATE',id):null;
    if(p.id)ensure(old,'Materialkategorie nicht gefunden.',404);
    const name=string(p.name,'Kategoriename',80), sortOrder=Number(p.sortOrder??old?.sort_order??0), archived=p.archived===true;
    ensure(Number.isInteger(sortOrder)&&sortOrder>=0&&sortOrder<=10000,'Sortierreihenfolge prüfen.');
    if(archived){
      const active=await one(c,'SELECT 1 FROM material_catalog WHERE category_id=$1 AND active AND NOT archived LIMIT 1',id);
      ensure(!active,'Zuerst aktive Materialien dieser Kategorie einer anderen Kategorie zuordnen.',409);
    }
    const clash=await one(c,'SELECT 1 FROM material_categories WHERE lower(btrim(name))=lower(btrim($1)) AND id<>$2',name,id);
    ensure(!clash,'Diese Kategorie ist bereits vorhanden.',409);
    if(old)await c.query('UPDATE material_categories SET name=$1,sort_order=$2,archived=$3,updated_by=$4,updated_at=clock_timestamp() WHERE id=$5',[name,sortOrder,archived,u.id,id]);
    else await c.query('INSERT INTO material_categories(id,name,sort_order,created_by,updated_by) VALUES($1,$2,$3,$4,$4)',[id,name,sortOrder,u.id]);
    if(old&&old.name!==name)await c.query('UPDATE material_catalog SET category=$1,updated_by=$2,updated_at=clock_timestamp() WHERE category_id=$3',[name,u.id,id]);
    await audit(c,u,'material-category',id,old,{name,sortOrder,archived},old?'Materialkategorie aktualisiert':'Materialkategorie angelegt');
    return;
  }
  if (a === 'materialMovement') {
    const kind = p.kind;
    ensure(['withdrawal', 'refill', 'transfer', 'correction'].includes(kind),
      'Materialbewegung prüfen.');
    ensure(!['transfer', 'correction'].includes(kind) || u.role === 'admin',
      'Umbuchungen und Korrekturen sind dem Büro vorbehalten.', 403);
    const sourceId = ident(p.vehicle),
      relatedId = kind === 'transfer' ? ident(p.relatedVehicle) : null;
    if (relatedId) ensure(relatedId !== sourceId, 'Quell- und Zielfahrzeug müssen verschieden sein.');
    await lockVehicles(c, relatedId ? [sourceId, relatedId] : [sourceId]);
    const source = await getVehicle(c, u, sourceId),
      destination = relatedId ? await getVehicle(c, u, relatedId) : null,
      materialId = ident(p.materialId),
      item = await assignedMaterial(c, source.id, materialId),
      quantity = exactQuantity(p.quantity, kind === 'correction' ? 'Neuer Bestand' : 'Menge', item.precision, kind === 'correction');
    ensure(source.admin_state!=='archived' && (!destination || destination.admin_state!=='archived'),
      'Archivierte Fahrzeuge können keine neuen Materialbewegungen erhalten.',409);
    ensure((!item.archived && item.active) || kind==='correction', 'Archiviertes oder deaktiviertes Material ist nicht für neue Bewegungen verfügbar.',409);
    ensure(item.qty != null, 'Der aktuelle Bestand ist unbekannt. Bitte zuerst eine Bestandsaufnahme durchführen.', 409);
    ensure(Object.hasOwn(p,'expectedQty') && p.expectedQty === item.qty,
      'Der Materialbestand wurde zwischenzeitlich geändert. Bitte lade die Bestände neu.',409);
    const reason = kind==='correction' ? string(p.reason,'Begründung',500) : string(p.reason || ({ withdrawal:'Entnahme', refill:'Nachfüllung', transfer:'Umbuchung' }[kind]), 'Begründung', 500),
      jobId = await job(c, p.job),
      reference = string(p.reference || '', 'Referenz', 120, 0) || null,
      purpose = kind==='withdrawal' ? (p.purpose==='consumption'?'consumption':'other') : 'other';
    let after, other, amount;
    if (kind === 'withdrawal') {
      ensure(quantity > 0, 'Die Entnahmemenge muss größer als null sein.');
      after = unitsQuantity(quantityUnits(item.qty,item.precision)-quantityUnits(quantity,item.precision),item.precision);
      ensure(after >= 0, 'Die Entnahme überschreitet den verfügbaren Bestand.', 409);
      amount = quantity;
    } else if (kind === 'refill') {
      ensure(quantity > 0, 'Die Nachfüllmenge muss größer als null sein.');
      after = unitsQuantity(quantityUnits(item.qty,item.precision)+quantityUnits(quantity,item.precision),item.precision);
      amount = quantity;
    } else if (kind === 'correction') {
      after = quantity;
      amount = unitsQuantity(Math.abs(quantityUnits(after,item.precision)-quantityUnits(item.qty,item.precision)),item.precision);
    } else {
      ensure(quantity > 0, 'Die Umbuchungsmenge muss größer als null sein.');
      const target = await assignedMaterial(c, destination.id, materialId);
      ensure(target.unit===item.unit, 'Die Mengeneinheiten von Quell- und Zielfahrzeug stimmen nicht überein.',409);
      ensure(!target.archived && target.active, 'Das Material ist am Zielfahrzeug nicht aktiv verfügbar.',409);
      ensure(target.qty != null, 'Der Bestand am Zielfahrzeug ist unbekannt. Bitte zuerst eine Bestandsaufnahme durchführen.', 409);
      ensure(Object.hasOwn(p,'expectedRelatedQty') && p.expectedRelatedQty === target.qty,
        'Der Bestand am Zielfahrzeug wurde zwischenzeitlich geändert. Bitte lade die Bestände neu.',409);
      after = unitsQuantity(quantityUnits(item.qty,item.precision)-quantityUnits(quantity,item.precision),item.precision);
      ensure(after >= 0, 'Die Umbuchung überschreitet den verfügbaren Bestand.', 409);
      other = unitsQuantity(quantityUnits(target.qty,item.precision)+quantityUnits(quantity,item.precision),item.precision);
      amount = quantity;
      await c.query('UPDATE material_actual SET qty=$1 WHERE vehicle=$2 AND name=$3', [other, destination.id, target.name]);
      await storeMaterialMovement(c, u, p, {
        kind, purpose, materialId, name:item.name, unit:item.unit, vehicle:source.id, relatedVehicle:destination.id,
        amount, beforeQty:item.qty, afterQty:after, relatedBeforeQty:target.qty, relatedAfterQty:other,
        reason, job:jobId, reference,
      });
      await c.query('UPDATE material_actual SET qty=$1 WHERE vehicle=$2 AND name=$3', [after, source.id, item.name]);
      return;
    }
    await c.query('UPDATE material_actual SET qty=$1 WHERE vehicle=$2 AND name=$3', [after, source.id, item.name]);
    await storeMaterialMovement(c, u, p, {
      kind, purpose, materialId, name:item.name, unit:item.unit, vehicle:source.id,
      amount, beforeQty:item.qty, afterQty:after, reason, job:jobId, reference,
    });
    if (kind === 'correction')
      await audit(c, u, 'material-correction', source.id, item.qty, after, reason);
    return;
  }
  if (a === 'take') {
    const v = await getVehicle(c, u, p.vehicle),
      km = numeric(p.km, 'Kilometerstand'),
      reason = cleanReason(p),
      last = (await latest(c, v))?.end_km ?? v.baseline;
    ensure(!['in_maintenance','blocked','archived'].includes(v.admin_state),
      v.admin_state === 'archived' ? 'Archivierte Fahrzeuge können nicht übernommen werden.' : 'Dieses Fahrzeug ist administrativ gesperrt.', 409);
    const open = await one(
      c,
      'SELECT 1 FROM uses WHERE end_at IS NULL AND (vehicle=$1 OR driver=$2)',
      v.id,
      u.id,
    );
    ensure(
      !open,
      'Der Bus oder dein Konto hat bereits eine aktive Übernahme.',
      409,
    );
    let review;
    if (last != null && km < last) {
      review = await kmReview(c, u, a, v.id, null, last, km, reason);
      if (!review) return blockedKm;
    }
    if (last != null && km > last)
      ensure(
        reason,
        'Kilometerstand höher als bei der letzten Rückgabe. Bitte gib eine Begründung ein.',
      );
    const id = uuid(),
      started = instant(),
      previous = await one(
        c,
        'SELECT max(end_at) AS t FROM uses WHERE vehicle=$1 OR driver=$2',
        v.id,
        u.id,
      );
    ensure(
      !previous.t || started >= previous.t,
      'Die Übernahmezeit darf nicht vor der letzten Rückgabe liegen.',
    );
    await c.query(
      'INSERT INTO uses(id,vehicle,driver,start_at,start_km,start_reason) VALUES($1,$2,$3,$4,$5,$6)',
      [id, v.id, u.id, started, km, reason || null],
    );
    if (review)
      await c.query('UPDATE km_reviews SET used_at=now() WHERE id=$1', [
        review,
      ]);
    await addPhoto(c, u, id, 'start_odo', 'Tacho', p.odo);
    await addPhoto(c, u, id, 'start_condition', 'Zustand', p.condition);
    if (p.damage) await addDamage(c, u, v.id, p.damage);
    return;
  }
  if (a === 'start' || a === 'end') {
    const x = await ownUse(c, u, p.use),
      j = await job(c, p.job),
      current = await one(
        c,
        'SELECT * FROM trips WHERE usage=$1 AND end_at IS NULL',
        x.id,
      );
    if (a === 'start') {
      ensure(!current, 'Für diesen Bus läuft bereits eine Fahrt.', 409);
      const start = instant(),
        prev = await one(
          c,
          'SELECT max(end_at) AS t FROM trips WHERE usage=$1',
          x.id,
        );
      ensure(
        start >= x.start_at && (!prev.t || start >= prev.t),
        'Die Startzeit muss nach der Übernahme oder der vorherigen Fahrt liegen.',
      );
      await c.query(
        'INSERT INTO trips(id,usage,job,start_at) VALUES($1,$2,$3,$4)',
        [uuid(), x.id, j, start],
      );
    } else {
      ensure(current, 'Es läuft keine Fahrt.', 409);
      const end =
        p.time == null
          ? new Date(Math.max(Date.now(), current.start_at.getTime() + 1))
          : instant();
      ensure(end > current.start_at, 'Die Endzeit muss nach dem Start liegen.');
      await c.query(
        'UPDATE trips SET end_at=$1,job=coalesce($2,job) WHERE id=$3',
        [end, j, current.id],
      );
    }
    return;
  }
  if (a === 'return') {
    const v = await getVehicle(c, u, p.vehicle, true),
      x = await ownUse(c, u, p.use),
      km = numeric(p.km, 'Kilometerstand'),
      reason = cleanReason(p);
    ensure(x.vehicle === v.id, 'Das Fahrzeug passt nicht zur Übernahme.', 409);
    ensure(
      !(await one(
        c,
        'SELECT 1 FROM trips WHERE usage=$1 AND end_at IS NULL',
        x.id,
      )),
      'Beende zuerst die laufende Fahrt.',
      409,
    );
    let review;
    const confirmed=await latestOdometer(c,v.id),floor=Math.max(x.start_km,confirmed?.km??0);
    if (km < floor) {
      review = await kmReview(c, u, a, v.id, x.id, floor, km, reason);
      if (!review) return blockedKm;
    }
    const picture = p.photos ?? {};
    ensure(
      picture && typeof picture === 'object' && !Array.isArray(picture),
      'Zustandsfotos prüfen.',
    );
    const photoEntries = bounded(Object.entries(picture), 12);
    ensure(
      v.requirements.every((slot) => picture[slot]),
      'Bitte alle Pflichtaufnahmen hochladen.',
    );
    for (const [slot, url] of photoEntries)
      await addPhoto(
        c,
        u,
        x.id,
        'return',
        string(slot, 'Fotokategorie', 50),
        url,
      );
    await addPhoto(c, u, x.id, 'end_odo', 'Tacho', p.odo);
    const material = await getMaterial(c, v.id);
    const changes = bounded(p.changes ?? [], 150).map((m) => {
      const current = material.find((x) => x.name === m.name);
      ensure(current, 'Materialliste wurde geändert. Bitte öffne das Fahrzeug erneut.', 409);
      ensure(Object.hasOwn(m, 'expectedQty') && m.expectedQty === current.qty,
        'Der Materialbestand wurde zwischenzeitlich geändert. Bitte öffne die Rückgabe erneut.', 409);
      return {
        name: m.name,
        materialId: current.materialId,
        beforeQty: current.qty,
        qty: exactQuantity(m.qty, 'Ist-Menge', current.precision),
        state: string(m.state ?? '', 'Zustand', 120, 0),
      };
    });
    for (const change of changes) {
      const old = material.find((x) => x.name === change.name);
      if (old.qty !== change.qty || old.state !== change.state) {
        await storeMaterialMovement(c, u, p, {
          kind:'return', materialId:change.materialId, name:old.name, unit:old.unit,
          vehicle:v.id, amount:old.qty == null ? 0 : Math.abs((change.qty ?? 0) - old.qty),
          beforeQty:old.qty, afterQty:change.qty, reason:'Fahrzeugrückgabe', reference:x.id,
        });
      }
    }
    await setActual(c, v.id, changes);
    if (p.damage) await addDamage(c, u, v.id, p.damage);
    const snapshot = await getMaterial(c, v.id);
    const lastTrip = await one(
      c,
      'SELECT max(end_at) AS t FROM trips WHERE usage=$1',
      x.id,
    );
    const end =
      p.time == null
        ? new Date(
            Math.max(
              Date.now(),
              x.start_at.getTime(),
              lastTrip.t?.getTime() || 0,
            ),
          )
        : instant();
    ensure(
      end >= x.start_at && (!lastTrip.t || end >= lastTrip.t),
      'Die Rückgabezeit muss nach der Übernahme und den gespeicherten Fahrten liegen.',
    );

    await c.query(
      'UPDATE uses SET end_at=$1,end_km=$2,end_reason=$3,material_snapshot=$4 WHERE id=$5',
      [end, km, reason || null, toJson(snapshot), x.id],
    );
    if(changes.length)await c.query(`INSERT INTO vehicle_inventory_events(vehicle,account,snapshot,previous_snapshot,notes,origin,account_name)
      VALUES($1,$2,$3,$4,'Bestand bei Fahrzeugrückgabe bestätigt.','return',$5)`,
      [v.id,u.id,toJson(snapshot),toJson(material),u.name]);
    if (review)
      await c.query('UPDATE km_reviews SET used_at=now() WHERE id=$1', [
        review,
      ]);
    return;
  }
  if (a === 'damage') {
    const v = await getVehicle(c, u, p.vehicle);
    await addDamage(c, u, v.id, p);
    return;
  }
  if (a === 'saveDamage') {
    await addDamage(c, u, null, p, ident(p.id));
    return;
  }
  if (a === 'closeDamage') {
    await c.query(
      'UPDATE damages SET closed_at=now(),closed_by=$2 WHERE id=$1 AND closed_at IS NULL',
      [ident(p.id), u.id],
    );
    return;
  }
  if (a === 'inventory' || a === 'saveMaterial' || a === 'copyMaterial') {
    const vehicleId = ident(p.vehicle);
    if (a === 'copyMaterial') await lockVehicles(c, [vehicleId, ident(p.source)]);
    const v = await getVehicle(c, u, vehicleId),
      previous = await getMaterial(c, v.id);
    if (a === 'copyMaterial') {
      const source = ident(p.source);
      ensure(source !== v.id, 'Bitte einen anderen Bus auswählen.');
      const base = (await getMaterial(c, source)).filter(
        (m) => m.target != null,
      );
      ensure(base.length, 'Der ausgewählte Bus hat keine Soll-Liste.');
      await writeMaterial(
        c,
        v.id,
        base.map((m) => ({
          ...m,
          qty: previous.find((x) => x.name === m.name)?.qty ?? null,
          state: previous.find((x) => x.name === m.name)?.state || '',
        })),
      );
      await audit(c,u,'material-plan',v.id,previous,base,'Material-Soll-Liste von anderem Fahrzeug übernommen');
      return;
    }
    const items = defineItems(p.items);
    if (a === 'inventory') {
      const expectedItems = bounded(p.expectedItems ?? [], 150);
      const signature = (list) => JSON.stringify(list.map((m) => [m.name,m.unit,m.target??null,m.suggestedTarget??null,m.qty??null])
        .sort((x,y)=>String(x[0]).localeCompare(String(y[0]),'de')));
      ensure(Object.hasOwn(p,'expectedItems') && signature(expectedItems) === signature(previous),
        'Der Fahrzeugbestand wurde zwischenzeitlich geändert. Bitte öffne die Bestandsaufnahme erneut.', 409);
      ensure(previous.every((x)=>items.some((m)=>m.name===x.name&&m.unit===x.unit&&m.target===x.target)),
        'Eine Bestandsaufnahme darf bestehende Positionen oder Soll-Mengen nicht entfernen beziehungsweise ändern.',409);
      for (const m of items) {
        const old = previous.find((x) => x.name === m.name);
        ensure(m.expectedQty !== undefined && (m.expectedQty ?? null) === (old?.qty ?? null),
          'Der Bestand wurde zwischenzeitlich geändert. Bitte öffne die Bestandsaufnahme erneut.', 409);
        const catalog = await one(c, 'SELECT id,unit,precision,archived,active FROM material_catalog WHERE lower(name)=lower($1) FOR UPDATE', m.name);
        ensure(catalog,'Material muss zuerst im zentralen Materialstamm angelegt werden.',409);
        ensure(!catalog.archived && catalog.active, 'Archiviertes oder deaktiviertes Material kann nicht gezählt werden.', 409);
        ensure(catalog.unit===m.unit, 'Bitte verwende die im Materialstamm hinterlegte Einheit.',409);
        if (m.qty != null) m.qty = exactQuantity(m.qty, 'Ist-Menge', catalog.precision);
        if (old?.qty !== m.qty || (old?.state || '') !== m.state) {
          await storeMaterialMovement(c, u, p, {
            kind:'inventory', materialId:old?.materialId||catalog.id, name:m.name, unit:m.unit,
            vehicle:v.id, amount:old?.qty == null || m.qty == null ? 0 : unitsQuantity(Math.abs(quantityUnits(m.qty,catalog.precision)-quantityUnits(old.qty,catalog.precision)),catalog.precision),
            beforeQty:old?.qty??null, afterQty:m.qty, reason:'Bestandsaufnahme',
          });
        }
        m.target = old?.target ?? null;
        m.suggestedTarget = old?.suggestedTarget ?? (m.suggestedTarget ?? null);
        m.materialId=old?.materialId||catalog.id;
      }
      const previousSnapshot=toJson(previous), notes=string(p.notes??'','Notiz',500,0),
        origin=['manual','takeover','return','correction'].includes(p.origin)?p.origin:'manual';
      await writeMaterial(c, v.id, items);
      const snapshot=await getMaterial(c,v.id);
      await c.query(`INSERT INTO vehicle_inventory_events(vehicle,account,snapshot,previous_snapshot,notes,origin,account_name)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[v.id,u.id,toJson(snapshot),previousSnapshot,notes,origin,u.name]);
      return;
    }
    if (a === 'saveMaterial') {
      const byName = new Map(previous.map((m) => [m.name, m]));
      for (const m of items) {
        const catalog = await one(c, 'SELECT id,unit,precision,archived,active FROM material_catalog WHERE lower(name)=lower($1) FOR UPDATE', m.name);
        ensure(catalog,'Material muss zuerst im zentralen Materialstamm angelegt werden.',409);
        const current = byName.get(m.name);
        ensure((!catalog.archived && catalog.active) || current, 'Archiviertes oder deaktiviertes Material kann nicht neu zugeordnet werden.', 409);
        ensure(catalog.unit===m.unit, 'Bitte verwende die im Materialstamm hinterlegte Einheit.',409);
        if (m.target != null) m.target = exactQuantity(m.target, 'Soll-Menge', catalog.precision);
        if (m.suggestedTarget != null) m.suggestedTarget = exactQuantity(m.suggestedTarget, 'Soll-Vorschlag', catalog.precision);
        m.qty = current?.qty ?? null;
        m.state = current?.state || '';
        if (m.target != null) m.suggestedTarget = null;
      }
    }
    await writeMaterial(c, v.id, items);
    if(a==='saveMaterial')await audit(c,u,'material-plan',v.id,previous,items,'Material-Soll-Liste aktualisiert');
    return;
  }
  if (a === 'saveVehicle') {
    const existing=p.id?await getVehicle(c,u,p.id):null;
    const name = string(p.name, 'Fahrzeugname'),
      plate = string(p.plate, 'Kennzeichen', 20).toUpperCase(),
      model = string(p.model ?? existing?.model ?? '', 'Modell', 120, 0),
      manufacturer = string(p.manufacturer ?? existing?.manufacturer ?? '', 'Hersteller', 120, 0),
      internalNumber = string(p.internalNumber ?? existing?.internal_number ?? '', 'Interne Fahrzeugnummer', 40, 0) || null,
      vin = string(p.vin ?? existing?.vin ?? '', 'Fahrzeugidentifikationsnummer', 32, 0).toUpperCase() || null,
      fuelType = string(p.fuelType ?? existing?.fuel_type ?? '', 'Kraftstoffart', 60, 0),
      vehicleType = string(p.vehicleType ?? existing?.vehicle_type ?? '', 'Fahrzeugtyp', 80, 0),
      notes = string(p.notes ?? existing?.notes ?? '', 'Bemerkungen', 2000, 0),
      adminState = p.adminState ?? existing?.admin_state ?? 'ready';
    ensure(['ready','maintenance_required','in_maintenance','blocked','archived'].includes(adminState),'Fahrzeugzustand prüfen.');
    ensure(!vin || /^[A-Z0-9-]{5,32}$/.test(vin),'Fahrzeugidentifikationsnummer prüfen.');
    const rawRegistration=p.firstRegistration??(existing?.first_registration?.toISOString?.().slice(0,10)||existing?.first_registration||null);
    const registration = rawRegistration ? string(rawRegistration,'Erstzulassung',10) : null;
    if(registration) ensure(/^\d{4}-\d{2}-\d{2}$/.test(registration) && Number.isFinite(Date.parse(registration+'T00:00:00Z')) && new Date(registration+'T00:00:00Z').toISOString().slice(0,10)===registration,'Erstzulassung prüfen.');
    const imageId = p.image ? await uploadFor(c,u,p.image,'vehicle_image') : null;
    const required = bounded(p.requirements??existing?.requirements??[], 3);
    ensure(
      new Set(required).size === required.length &&
        required.every((x) => standard.includes(x)),
      'Pflichtaufnahmen prüfen.',
    );
    if (p.id) {
      const v = existing;
      if(adminState==='archived') ensure(!(await one(c,'SELECT 1 FROM uses WHERE vehicle=$1 AND end_at IS NULL',v.id)),
        'Während einer laufenden Nutzung kann das Fahrzeug nicht archiviert werden.',409);
      const next = {name,plate,model,manufacturer,internalNumber,vin,firstRegistration:registration,fuelType,vehicleType,notes,adminState,imageUpload:imageId||v.image_upload,requirements:required};
      const firstRegistrationOld = v.first_registration instanceof Date
        ? Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(v.first_registration).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]))
        : null;
      const old = {name:v.name,plate:v.plate,model:v.model,manufacturer:v.manufacturer,internalNumber:v.internal_number,vin:v.vin,
        firstRegistration:firstRegistrationOld?`${firstRegistrationOld.year}-${firstRegistrationOld.month}-${firstRegistrationOld.day}`:v.first_registration,fuelType:v.fuel_type,vehicleType:v.vehicle_type,
        notes:v.notes,adminState:v.admin_state,imageUpload:v.image_upload,requirements:v.requirements};
      await c.query(
        'UPDATE vehicles SET name=$1,plate=$2,model=$3,requirements=$4,manufacturer=$5,internal_number=$6,vin=$7,first_registration=$8,fuel_type=$9,vehicle_type=$10,notes=$11,admin_state=$12,image_upload=coalesce($13,image_upload),updated_at=clock_timestamp() WHERE id=$14',
        [name,plate,model,required,manufacturer,internalNumber,vin,registration,fuelType,vehicleType,notes,adminState,imageId,v.id],
      );
      if(JSON.stringify(old)!==JSON.stringify(next)) await audit(c,u,'vehicle-master',v.id,old,next,'Fahrzeugstammdaten aktualisiert');
    } else
      await c.query(
        'INSERT INTO vehicles(id,name,plate,model,requirements,qr,manufacturer,internal_number,vin,first_registration,fuel_type,vehicle_type,notes,admin_state,image_upload) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
        [uuid(),name,plate,model,required,uuid(),manufacturer,internalNumber,vin,registration,fuelType,vehicleType,notes,adminState,imageId],
      );
    return;
  }
  if(a==='archiveVehicle'){
    const v=await getVehicle(c,u,p.vehicle),reason=string(p.reason,'Archivierungsgrund',500);
    ensure(!(await one(c,'SELECT 1 FROM uses WHERE vehicle=$1 AND end_at IS NULL',v.id)),
      'Während einer laufenden Nutzung kann das Fahrzeug nicht archiviert werden.',409);
    if(v.admin_state!=='archived'){
      await c.query("UPDATE vehicles SET admin_state='archived',updated_at=clock_timestamp() WHERE id=$1",[v.id]);
      await audit(c,u,'vehicle-state',v.id,v.admin_state,'archived',reason);
    }
    return;
  }
  if(a==='vehicleState'){
    const v=await getVehicle(c,u,p.vehicle),next=string(p.state,'Fahrzeugzustand',30),reason=string(p.reason,'Begründung',500);
    ensure(['ready','maintenance_required','in_maintenance','blocked','archived'].includes(next),'Fahrzeugzustand prüfen.');
    if(next==='archived')ensure(!(await one(c,'SELECT 1 FROM uses WHERE vehicle=$1 AND end_at IS NULL',v.id)),
      'Während einer laufenden Nutzung kann das Fahrzeug nicht archiviert werden.',409);
    if(next!==v.admin_state){await c.query('UPDATE vehicles SET admin_state=$1,updated_at=clock_timestamp() WHERE id=$2',[next,v.id]);
      await audit(c,u,'vehicle-state',v.id,v.admin_state,next,reason);}
    return;
  }
  if(a==='correctVehicleOdometer'){
    const v=await getVehicle(c,u,p.vehicle),corrected=numeric(p.km,'Kilometerstand'),reason=string(p.reason,'Begründung',500),tach=p.tachometerReplaced===true;
    ensure(!(await one(c,'SELECT 1 FROM uses WHERE vehicle=$1 AND end_at IS NULL',v.id)),
      'Kilometerstände können erst nach der laufenden Nutzung korrigiert werden.',409);
    const previous=await latestOdometer(c,v.id),prior=previous?.km??v.baseline??null;
    ensure(prior==null||corrected>=prior||tach,'Ein niedrigerer Kilometerstand muss als Tachometerwechsel dokumentiert werden.');
    if(tach)ensure(/tachometer|tacho|kilometerzähler/i.test(reason),'Bei Tachometerwechsel bitte den Wechsel ausdrücklich begründen.');
    const id=uuid();
    await c.query('INSERT INTO vehicle_km_corrections(id,vehicle,previous_km,corrected_km,tachometer_replaced,reason,editor) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id,v.id,prior,corrected,tach,reason,u.id]);
    await audit(c,u,'vehicle-odometer',v.id,prior,corrected,reason);
    return;
  }
  if(a==='saveMaintenance'){
    const v=await getVehicle(c,u,p.vehicle),id=p.id?ident(p.id):uuid();
    const category=string(p.category,'Wartungstyp',30),description=string(p.description,'Beschreibung',1000);
    ensure(['inspection','service','oil','tires','brakes','repair','other'].includes(category),'Wartungstyp prüfen.');
    const status=p.status||'planned'; ensure(['planned','in_progress','completed','cancelled'].includes(status),'Wartungsstatus prüfen.');
    const day=(value,label)=>{if(value==null||value==='')return null;const x=string(value,label,10);ensure(/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x,label+' prüfen.');return x;};
    const dueDate=day(p.dueDate,'Fälligkeitsdatum'),completedOn=status==='completed'?day(p.completedOn,'Abschlussdatum'):null;
    ensure(status!=='completed'||completedOn,'Für abgeschlossene Wartungen ist ein Abschlussdatum erforderlich.');
    const dueKm=p.dueKm==null||p.dueKm===''?null:numeric(p.dueKm,'Fälligkeitskilometerstand');
    const completedKm=p.completedKm==null||p.completedKm===''?null:numeric(p.completedKm,'Kilometerstand bei Durchführung');
    ensure(!['planned','in_progress'].includes(status)||dueDate||dueKm,'Geplante Wartung benötigt ein Fälligkeitsdatum oder einen Kilometerstand.');
    const workshop=string(p.workshop??'','Werkstatt',160,0),cost=p.costEur==null||p.costEur===''?null:Number(p.costEur);
    ensure(cost==null||(Number.isFinite(cost)&&cost>=0&&cost<=99999999.99),'Kosten prüfen.');
    if(p.id){const old=await one(c,`SELECT id,vehicle,category,description,due_date::text AS due_date,due_km,status,
      completed_on::text AS completed_on,completed_km,workshop,cost_eur,created_by,updated_by,created_at,updated_at
      FROM vehicle_maintenance WHERE id=$1 AND vehicle=$2 FOR UPDATE`,id,v.id);ensure(old,'Wartungseintrag nicht gefunden.',404);
      await c.query('UPDATE vehicle_maintenance SET category=$1,description=$2,due_date=$3,due_km=$4,status=$5,completed_on=$6,completed_km=$7,workshop=$8,cost_eur=$9,updated_by=$10,updated_at=clock_timestamp() WHERE id=$11',
        [category,description,dueDate,dueKm,status,completedOn,completedKm,workshop,cost,u.id,id]);
      await audit(c,u,'vehicle-maintenance',id,old,{category,description,dueDate,dueKm,status,completedOn,completedKm,workshop,cost},'Wartungseintrag aktualisiert');
    }else{await c.query('INSERT INTO vehicle_maintenance(id,vehicle,category,description,due_date,due_km,status,completed_on,completed_km,workshop,cost_eur,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)',
      [id,v.id,category,description,dueDate,dueKm,status,completedOn,completedKm,workshop,cost,u.id]);
      await audit(c,u,'vehicle-maintenance',id,null,{vehicle:v.id,category,description,dueDate,dueKm,status,completedOn,completedKm,workshop,cost},'Wartungseintrag angelegt');}
    return;
  }
  if(a==='saveVehicleDocument'){
    const v=await getVehicle(c,u,p.vehicle),name=string(p.name,'Dokumentname',160),category=string(p.category,'Dokumentkategorie',30);
    ensure(['registration','insurance','inspection','maintenance','repair','instruction','other'].includes(category),'Dokumentkategorie prüfen.');
    const upload=await uploadFor(c,u,p.url,'vehicle_document');
    const validThrough=p.validThrough?string(p.validThrough,'Gültigkeitsdatum',10):null;
    if(validThrough)ensure(/^\d{4}-\d{2}-\d{2}$/.test(validThrough)&&Number.isFinite(Date.parse(validThrough+'T00:00:00Z')),'Gültigkeitsdatum prüfen.');
    const maintenance=p.maintenance?ident(p.maintenance):null;
    if(maintenance)ensure(await one(c,'SELECT 1 FROM vehicle_maintenance WHERE id=$1 AND vehicle=$2',maintenance,v.id),'Wartungseintrag passt nicht zum Fahrzeug.');
    let supersedes=null;
    if(p.supersedes){supersedes=ident(p.supersedes);const old=await one(c,'SELECT id FROM vehicle_documents WHERE id=$1 AND vehicle=$2 AND archived_at IS NULL AND superseded_by IS NULL FOR UPDATE',supersedes,v.id);ensure(old,'Zu ersetzendes Dokument nicht gefunden.',404);}
    const id=uuid();
    await c.query('INSERT INTO vehicle_documents(id,vehicle,upload,maintenance,document_name,category,valid_through,employee_visible,supersedes,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [id,v.id,upload,maintenance,name,category,validThrough,p.employeeVisible===true,supersedes,u.id]);
    if(supersedes)await c.query('UPDATE vehicle_documents SET superseded_by=$1 WHERE id=$2',[id,supersedes]);
    await audit(c,u,'vehicle-document',id,null,{vehicle:v.id,name,category,validThrough,employeeVisible:p.employeeVisible===true,supersedes},'Fahrzeugdokument hochgeladen');
    return;
  }
  if(a==='archiveVehicleDocument'){
    const id=ident(p.id),reason=string(p.reason,'Archivierungsgrund',500);
    const d=await one(c,'SELECT vehicle FROM vehicle_documents WHERE id=$1',id);ensure(d,'Dokument nicht gefunden.',404);
    const v=await getVehicle(c,u,d.vehicle);
    const locked=await one(c,'SELECT id FROM vehicle_documents WHERE id=$1 AND vehicle=$2 FOR UPDATE',id,v.id);ensure(locked,'Dokument nicht gefunden.',404);
    await c.query('UPDATE vehicle_documents SET archived_at=clock_timestamp(),archived_by=$1,archive_reason=$2 WHERE id=$3 AND archived_at IS NULL',[u.id,reason,id]);
    await audit(c,u,'vehicle-document',id,null,{archived:true,reason},reason);
    return;
  }
  if(a==='fleetSettings'){
    const warningDays=numeric(p.warningDays,'Vorwarnung in Tagen',365),urgentDays=numeric(p.urgentDays,'Dringend ab Tagen',90),
      warningKm=numeric(p.warningKm,'Vorwarnung in Kilometern',100000),urgentKm=numeric(p.urgentKm,'Dringend ab Kilometern',100000);
    ensure(urgentDays<=warningDays&&urgentKm<=warningKm,'Dringende Vorwarnung muss innerhalb des Vorwarnzeitraums liegen.');
    const old=await one(c,'SELECT * FROM fleet_settings WHERE singleton=true FOR UPDATE');
    await c.query('UPDATE fleet_settings SET warning_days=$1,urgent_days=$2,warning_km=$3,urgent_km=$4,updated_by=$5,updated_at=clock_timestamp() WHERE singleton=true',[warningDays,urgentDays,warningKm,urgentKm,u.id]);
    await audit(c,u,'fleet-settings',null,old,{warningDays,urgentDays,warningKm,urgentKm},'Wartungserinnerungen angepasst');
    return;
  }
  if (a === 'saveJob') {
    const name = string(p.name, 'Auftragsname', 160),
      number = string(p.number, 'Auftragsnummer', 40);
    if (p.id)
      await c.query('UPDATE jobs SET name=$1,number=$2 WHERE id=$3', [
        name,
        number,
        ident(p.id),
      ]);
    else
      await c.query('INSERT INTO jobs(id,number,name) VALUES($1,$2,$3)', [
        uuid(),
        number,
        name,
      ]);
    return;
  }
  if (a === 'saveUser') {
    const name = string(p.name, 'Name'),
      email = validateEmail(p.email),
      role = p.role,
      disabled = p.disabled === true;
    ensure(['admin', 'employee'].includes(role), 'Rolle prüfen.');
    const access =
      p.access == null ? null : [...new Set(bounded(p.access, 250).map(ident))];
    if (access?.length) {
      const v = await one(
        c,
        'SELECT count(*)::int AS total FROM vehicles WHERE id=ANY($1::uuid[])',
        access,
      );
      ensure(v.total === access.length, 'Fahrzeugfreigaben prüfen.');
    }
    const password = p.password ? await passwordHash(p.password) : null;
    if (p.id) {
      const id = ident(p.id);
      ensure(
        id !== u.id || (!disabled && role === 'admin'),
        'Das eigene Admin-Konto muss aktiv bleiben.',
      );
      await c.query(
        'UPDATE accounts SET name=$1,email=$2,role=$3,disabled=$4,password_hash=coalesce($5,password_hash),vehicle_access=$6 WHERE id=$7',
        [name, email, role, disabled, password, access, id],
      );
      if (password || disabled)
        await c.query('DELETE FROM sessions WHERE account=$1', [id]);
    } else {
      ensure(password, 'Bitte ein Passwort vergeben.');
      await c.query(
        'INSERT INTO accounts(id,name,email,role,disabled,password_hash,vehicle_access) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [uuid(), name, email, role, disabled, password, access],
      );
    }
    return;
  }
  if (a === 'logo') {
    const previous = (await one(c, 'SELECT logo FROM appearance FOR UPDATE'))
      .logo;
    const id = p.url ? await uploadFor(c, u, p.url, 'logo') : null;
    await c.query('UPDATE appearance SET logo=$1', [id]);
    if (previous && previous !== id) {
      await c.query('DELETE FROM uploads WHERE id=$1', [previous]);
      return { retiredLogo: previous };
    }
    return;
  }
  if (a === 'resolve') {
    const id = ident(p.id),
      reason = string(p.reason, 'Grund', 500);
    const k = await one(
      c,
      'SELECT * FROM km_reviews WHERE id=$1 AND resolved_at IS NULL FOR UPDATE',
      id,
    );
    ensure(k, 'Diese Klärung wurde bereits bearbeitet.', 409);
    await c.query(
      'UPDATE km_reviews SET reviewer=$1,resolved_at=now(),resolution=$2 WHERE id=$3',
      [u.id, reason, id],
    );
    await audit(c, u, 'km-review', id, k.expected, k.proposed, reason);
    return;
  }
  if (a === 'correctKm') {
    const id = ident(p.id),
      start = numeric(p.startKm, 'Übernahmestand'),
      end = numeric(p.endKm, 'Rückgabestand'),
      reason = string(p.reason, 'Grund', 500);
    ensure(
      end >= start,
      'Der Rückgabestand darf nicht unter dem Übernahmestand liegen.',
    );
    const prev = await one(
      c,
      'SELECT vehicle FROM uses WHERE id=$1 AND end_at IS NOT NULL',
      id,
    );
    ensure(prev, 'Rückgabe nicht gefunden.', 404);
    await getVehicle(c, u, prev.vehicle);
    const x = await one(c, 'SELECT * FROM uses WHERE id=$1 FOR UPDATE', id);
    await c.query('UPDATE uses SET start_km=$1,end_km=$2 WHERE id=$3', [
      start,
      end,
      id,
    ]);
    await audit(
      c,
      u,
      'kilometers',
      id,
      [x.start_km, x.end_km],
      [start, end],
      reason,
    );
    return;
  }
  if (a === 'correctTrip') {
    const id = ident(p.id),
      start = timestamp(p.start),
      end = timestamp(p.end),
      reason = string(p.reason, 'Grund', 500);
    const x = await one(
      c,
      'SELECT * FROM trips WHERE id=$1 AND end_at IS NOT NULL FOR UPDATE',
      id,
    );
    ensure(x, 'Abgeschlossene Fahrt nicht gefunden.', 404);
    const window = await one(
      c,
      'SELECT start_at,end_at FROM uses WHERE id=$1 FOR UPDATE',
      x.usage,
    );
    ensure(
      end > start &&
        start >= window.start_at &&
        (!window.end_at || end <= window.end_at),
      'Fahrtzeiten müssen zwischen Übernahme und Rückgabe liegen.',
    );
    const overlap = await one(
      c,
      'SELECT 1 FROM trips WHERE usage=$1 AND id<>$2 AND start_at<$4 AND (end_at>$3 OR end_at IS NULL)',
      x.usage,
      id,
      start,
      end,
    );
    ensure(!overlap, 'Fahrtzeiten überschneiden sich mit einer anderen Fahrt.');
    await c.query('UPDATE trips SET start_at=$1,end_at=$2 WHERE id=$3', [
      start,
      end,
      id,
    ]);
    await audit(
      c,
      u,
      'trip-time',
      id,
      [x.start_at, x.end_at],
      [start, end],
      reason,
    );
  }
}
export async function mutate(u, name, p) {
  ensure(actionNames.has(name), 'Unbekannte Aktion.', 404);
  ensure(
    !adminActions.has(name) || u.role === 'admin',
    'Diese Aktion ist dem Büro vorbehalten.',
    403,
  );
  if (name === 'setPassword') return changePassword(u, p);
  if (name === 'workStamp' || name === 'workPausePreferences')
    await reconcileDuePause(u.id);
  const { password: _password, ...accountFields } = p;
  const key = ident(p.key),
    digest = hash(JSON.stringify(name === 'saveUser' ? accountFields : p));
  const result = await tx(async (c) => {
    const inserted = await c.query(
      'INSERT INTO requests VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [u.id, key, name, digest],
    );
    if (!inserted.rowCount) {
      const old = await one(
        c,
        'SELECT action,hash FROM requests WHERE account=$1 AND key=$2',
        u.id,
        key,
      );
      ensure(
        old.action === name && old.hash === digest,
        'Diese Aktion wurde bereits gespeichert. Bitte lade den aktuellen Stand.',
        409,
      );
      return { saved: true };
    }
    const outcome = await action(c, u, name, p);
    if (outcome?.blocked) {
      await c.query('DELETE FROM requests WHERE account=$1 AND key=$2', [
        u.id,
        key,
      ]);
      return outcome;
    }
    return { saved: true, retiredLogo: outcome?.retiredLogo };
  });
  if (result.blocked) fail(result.blocked, 409);
  if (result.retiredLogo)
    await unlink(resolve(storage, result.retiredLogo)).catch((err) => {
      if (err.code !== 'ENOENT')
        console.error(
          'Altes Logo konnte nicht aus dem Speicher entfernt werden.',
          err.code,
        );
    });
  return { saved: true };
}
