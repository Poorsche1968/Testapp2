import { db, ensure, fail, ident, numeric, one, rows, string, timestamp, tx, uuid } from './core.mjs';
import { activeShiftTotals, calculateWork, workDay, workPeriod } from '../public/work-report.js';
import { workLabels, workPlaces, workStatus, workTransition } from '../public/clock.js';
import { readPausePreferences, savePausePreferences } from './work-pause.mjs';

const fields = 'id::text,event,location,stamped_at AS at,automatic,correction_id AS "correctionId"';
const modelFields = 'account,to_char(valid_from,\'YYYY-MM-DD\') AS "validFrom",name,minutes';
export const workRules = (c) => one(c, `SELECT long_minutes AS "longMinutes",pause_after_minutes AS "pauseAfterMinutes",
  min_pause_minutes AS "minPauseMinutes",regular_minutes AS "regularMinutes",maximum_minutes AS "maximumMinutes",
  pause_over_six_minutes AS "pauseOverSixMinutes",pause_over_nine_minutes AS "pauseOverNineMinutes",
  pause_segment_minutes AS "pauseSegmentMinutes",continuous_work_minutes AS "continuousWorkMinutes",rest_minutes AS "restMinutes",
  automatic_pause_cutover AS "automaticPauseCutover"
  FROM work_rules`);
const requireDay = (value) => {
  try { return workPeriod(value, value); }
  catch { fail('Bitte einen gültigen Kalendertag angeben.'); }
};
const lastBefore = (c, account, end) => one(c,
  'SELECT ' + fields + ' FROM recorded_work_stamps WHERE account=$1 AND stamped_at<$2 ORDER BY stamped_at DESC,id DESC LIMIT 1',
  account, end);
async function workLive(c, account, now) {
  const last = await lastBefore(c, account, new Date(+now + 1));
  if (workStatus(last) === 'out') return { last: last || null, start: null };
  const start = await one(c, "SELECT stamped_at AS at FROM recorded_work_stamps WHERE account=$1 AND event='arrive' AND stamped_at<=$2 ORDER BY stamped_at DESC,id DESC LIMIT 1", account, now);
  return { last, start: start?.at || null };
}
const beforeAndEvents = async (c, account, period) => {
  const from = new Date(period.limits[0]), to = new Date(period.limits.at(-1));
  return {
    before: await lastBefore(c, account, from),
    stamps: await rows(c, 'SELECT ' + fields + ' FROM recorded_work_stamps WHERE account=$1 AND stamped_at >= $2 AND stamped_at < $3 ORDER BY stamped_at,id', account, from, to),
  };
};
export async function readWorkToday(c, account) {
  const { now } = await one(c, 'SELECT clock_timestamp() AS now');
  const day = workDay(now), period = workPeriod(day, day);
  const live = await workLive(c, account, now);
  if (live.start) live.shift = activeShiftTotals(await rows(c,
    'SELECT ' + fields + ' FROM recorded_work_stamps WHERE account=$1 AND stamped_at >= $2 AND stamped_at <= $3 ORDER BY stamped_at,recorded_work_stamps.id',
    account,live.start,now),now);
  const models = await rows(c, 'SELECT ' + modelFields + ' FROM work_models WHERE account=$1 AND valid_from <= $2 ORDER BY valid_from DESC LIMIT 1', account, day);
  const data = await beforeAndEvents(c, account, period);
  const rules = await workRules(c);
  return { now, live, day: calculateWork(period, { ...data, now, live, models, rules }).days[0], dayEnd: period.limits[1] };
}

function authorizedAccounts(u, selected, all = false) {
  const ids = selected ? [...new Set(selected.split(',').map(ident))] : [];
  ensure(ids.length <= 100, 'Zu viele Konten ausgewählt.');
  ensure(u.role === 'admin' || (!all && ids.every((id) => id === u.id)), 'Diese Arbeitszeitdaten sind dem Büro vorbehalten.', 403);
  return all && !ids.length ? null : ids.length ? ids : [u.id];
}
export async function readWorkReport(u, from, to, selected, all) {
  const accounts = authorizedAccounts(u, selected, all);
  let period;
  try { period = workPeriod(from, to); }
  catch (error) { fail(error.message); }
  return tx(async (c) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { now } = await one(c, 'SELECT clock_timestamp() AS now');
    const rules = await workRules(c);
    const people = await rows(c, 'SELECT id,name,disabled FROM accounts WHERE $1::uuid[] IS NULL OR id=ANY($1) ORDER BY name,id LIMIT 100', accounts);
    if (accounts) ensure(people.length === accounts.length, 'Ein Konto wurde nicht gefunden.', 404);
    const ids = people.map((person) => person.id);
    const end = new Date(period.limits.at(-1)), start = new Date(period.limits[0]);
    const events = await rows(c,
      'SELECT account,' + fields + ' FROM recorded_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at >= $2 AND stamped_at < $3 ORDER BY account,stamped_at,id', ids, start, end);
    const starts = await rows(c,
      'SELECT DISTINCT ON (account) account,' + fields + ' FROM recorded_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at < $2 ORDER BY account,stamped_at DESC,id DESC', ids, start);
    const latest = await rows(c,
      'SELECT DISTINCT ON (account) account,' + fields + ' FROM recorded_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at <= $2 ORDER BY account,stamped_at DESC,id DESC', ids, now);
    const recentArrivals = await rows(c,
      "SELECT DISTINCT ON (account) account,stamped_at AS at FROM recorded_work_stamps WHERE account=ANY($1::uuid[]) AND event='arrive' AND stamped_at <= $2 ORDER BY account,stamped_at DESC,id DESC", ids, now);
    const models = await rows(c, 'SELECT ' + modelFields + ' FROM work_models WHERE account=ANY($1::uuid[]) AND valid_from <= $2 ORDER BY account,valid_from', ids, to);
    const corrections = await rows(c,
      `SELECT x.id,x.account,to_char(x.day,'YYYY-MM-DD') AS day,x.stamp::text,x.event,x.location,
        x.old_at AS "oldAt",x.proposed_at AS "proposedAt",x.reason,x.status,x.decision,
        x.requested_at AS "requestedAt",x.decided_at AS "decidedAt",rq.name AS requester,rv.name AS reviewer
        FROM work_corrections x JOIN accounts rq ON rq.id=x.requester LEFT JOIN accounts rv ON rv.id=x.reviewer
        WHERE x.account=ANY($1::uuid[]) AND x.day BETWEEN $2 AND $3 ORDER BY x.requested_at DESC,x.id`, ids, from, to);
    const activityRows = await rows(c, `SELECT x.id::text,x.account,x.job,to_char(x.day,'YYYY-MM-DD') AS day,
      x.description,x.minutes,x.created_at AS "createdAt",x.updated_at AS "updatedAt",
      j.number AS "jobNumber",j.name AS "jobName",coalesce(j.number||' · '||j.name,'Sonstige Tätigkeit') AS "jobLabel"
      FROM work_activities x LEFT JOIN jobs j ON j.id=x.job
      WHERE x.account=ANY($1::uuid[]) AND x.day BETWEEN $2 AND $3 AND x.deleted_at IS NULL
      ORDER BY x.day,x.created_at,x.id`,ids,from,to);
    const lockRows = await rows(c, `SELECT account,to_char(period_start,'YYYY-MM') AS period,locked,
      locked_at AS "lockedAt",lock_reason AS "lockReason",reopened_at AS "reopenedAt",reopen_reason AS "reopenReason"
      FROM work_period_locks WHERE account=ANY($1::uuid[]) AND period_start BETWEEN date_trunc('month',$2::date)::date AND date_trunc('month',$3::date)::date`,ids,from,to);
    const activityMap = Map.groupBy(activityRows,(x) => x.account);
    const lockMap = Map.groupBy(lockRows,(x) => x.account);
    const group = (list) => Map.groupBy(list, (x) => x.account);
    const stampMap = group(events), modelMap = group(models), correctionMap = group(corrections);
    const currentDay = workDay(now), current = workPeriod(currentDay,currentDay);
    const onlyCurrent = all && (currentDay < from || currentDay > to);
    const currentFrom = new Date(current.limits[0]);
    const recentEvents = onlyCurrent ? group(await rows(c,
      'SELECT account,' + fields + ' FROM recorded_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at >= $2 AND stamped_at <= $3 ORDER BY account,stamped_at,recorded_work_stamps.id',
      ids,currentFrom,now)) : null;
    const recentBefore = onlyCurrent ? await rows(c,
      'SELECT DISTINCT ON (account) account,' + fields + ' FROM recorded_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at < $2 ORDER BY account,stamped_at DESC,recorded_work_stamps.id DESC',
      ids,currentFrom) : [];
    return { now, from, to, rules, people: people.map((person) => {
      const last = latest.find((item) => item.account === person.id);
      const live = { last: last || null, start: workStatus(last) === 'out' ? null : recentArrivals.find((x) => x.account === person.id)?.at };
      const personModels = modelMap.get(person.id) || [];
      const result = calculateWork(period, { now, live, rules, models: personModels,
        before: starts.find((item) => item.account === person.id), stamps: stampMap.get(person.id) || [] });
      const today = onlyCurrent ? calculateWork(current,{now,live,rules,models:personModels,
        before:recentBefore.find((item) => item.account === person.id),stamps:recentEvents.get(person.id) || []}).days[0] :
        result.days.find((day) => day.day === currentDay);
      const activities = activityMap.get(person.id) || [];
      const activityByDay = Map.groupBy(activities,(x) => x.day);
      for (const item of result.days) {
        item.activities = activityByDay.get(item.day) || [];
        item.assignedMinutes = item.activities.reduce((sum,x) => sum + x.minutes,0);
        item.availableMinutes = Math.floor(item.working / 60000) - item.assignedMinutes;
        item.overAssignedMinutes = Math.max(0,-item.availableMinutes);
        item.unassignedMinutes = Math.max(0,item.availableMinutes);
        item.periodLocked = (lockMap.get(person.id) || []).some((lock) => lock.period === item.day.slice(0,7) && lock.locked);
      }
      const locks = lockMap.get(person.id) || [];
      return { ...person, ...result, live, today, activities, locks,
        total: { ...result.total,
          assignedMinutes: activities.reduce((sum,x) => sum + x.minutes,0),
          availableMinutes: result.days.reduce((sum,x) => sum + Math.max(0,x.availableMinutes),0),
          overAssignedMinutes: result.days.reduce((sum,x) => sum + x.overAssignedMinutes,0),
        }, models: personModels, corrections: correctionMap.get(person.id) || [] };
    }) };
  });
}
export async function readWorkAdmin(u) {
  ensure(u.role === 'admin', 'Diese Arbeitszeitdaten sind dem Büro vorbehalten.', 403);
  return tx(async (c) => ({
    rules: await workRules(c),
    jobs: await rows(c, `SELECT j.id::text,j.number,j.name,j.description,j.location,j.status,j.planned_minutes AS "plannedMinutes",
      j.general_visible AS "generalVisible",j.created_at AS "createdAt",j.created_by AS "createdBy",
      coalesce(array_agg(a.account::text) FILTER (WHERE a.account IS NOT NULL),'{}') AS accounts
      FROM jobs j LEFT JOIN job_assignments a ON a.job=j.id GROUP BY j.id ORDER BY j.created_at DESC,j.number`),
    otherActivities: (await one(c,'SELECT allow_other AS enabled FROM work_settings WHERE singleton=true'))?.enabled ?? false,
    periods: await rows(c, `SELECT l.account,to_char(l.period_start,'YYYY-MM') AS period,l.locked,l.locked_at AS "lockedAt",
      a.name AS "accountName",l.lock_reason AS "lockReason",l.reopened_at AS "reopenedAt",l.reopen_reason AS "reopenReason"
      FROM work_period_locks l JOIN accounts a ON a.id=l.account ORDER BY l.period_start DESC,a.name`),
    pauses: Object.fromEntries((await rows(c,`SELECT id,auto_pause_enabled AS enabled,
      auto_pause_after_minutes AS "afterMinutes",auto_pause_duration_minutes AS "durationMinutes" FROM accounts`))
      .map(({id,...settings}) => [id,settings])),
    models: await rows(c, 'SELECT ' + modelFields + ' FROM work_models ORDER BY valid_from DESC,account'),
    audits: await rows(c, `SELECT l.id,l.kind,l.account,l.correction,l.old_value AS "oldValue", l.new_value AS "newValue",l.reason,l.at,a.name AS actor,t.name AS target
      FROM work_audit l JOIN accounts a ON a.id=l.actor LEFT JOIN accounts t ON t.id=l.account ORDER BY l.id DESC LIMIT 500`),
  }));
}
const writeWorkAudit = (c, actor, account, kind, correction, old, next, reason) => c.query(
  'INSERT INTO work_audit(actor,account,kind,correction,old_value,new_value,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
  [actor, account, kind, correction, JSON.stringify(old), JSON.stringify(next), reason]);
async function lockAccount(c, account) {
  // Per-employee transaction mutex shared by activity writes, clock stamps,
  // approved corrections, and month locks. Take it before activity/job row
  // locks so the available-time check and its write cannot race across orders.
  ensure(await one(c, 'SELECT id FROM accounts WHERE id=$1 FOR UPDATE', account), 'Konto nicht gefunden.', 404);
}
function normalizedMinutes(raw) {
  return raw == null ? null : (ensure(Number.isInteger(raw) && raw > 0 && raw <= 1440, 'Bitte gültige Minutenwerte angeben.'), raw);
}
async function saveModel(c, u, p) {
  const account = ident(p.account), validFrom = requireDay(p.validFrom).from;
  const name = string(p.name, 'Modellname'), reason = string(p.reason, 'Begründung', 500);
  ensure(Array.isArray(p.minutes) && p.minutes.length === 7, 'Bitte sieben Tageswerte angeben.');
  const minutes = p.minutes.map((value) => numeric(value, 'Soll-Minuten', 1440));
  await lockAccount(c, account);
  const old = await one(c, 'SELECT ' + modelFields + ' FROM work_models WHERE account=$1 AND valid_from <= $2 ORDER BY valid_from DESC LIMIT 1', account, validFrom);
  ensure(old?.validFrom !== validFrom, 'Für das Wirksamkeitsdatum besteht bereits ein Modell. Wähle ein anderes Datum.', 409);
  await c.query('INSERT INTO work_models(account,valid_from,name,minutes,editor) VALUES($1,$2,$3,$4,$5)', [account,validFrom,name,minutes,u.id]);
  await writeWorkAudit(c,u.id,account,'model',null,old || null,{ validFrom,name,minutes },reason);
}
async function saveRules(c, u, p) {
  const values = [p.longMinutes,p.pauseAfterMinutes,p.minPauseMinutes].map(normalizedMinutes);
  ensure((values[1] === null) === (values[2] === null), 'Bitte beide Werte der Pausenwarnung angeben.');
  const reason = string(p.reason,'Begründung',500);
  await c.query('SELECT singleton FROM work_rules FOR UPDATE');
  const previous = await workRules(c);
  const next = {
    regularMinutes: numeric(p.regularMinutes ?? previous.regularMinutes,'Regelarbeitszeit',1440),
    maximumMinutes: numeric(p.maximumMinutes ?? previous.maximumMinutes,'Maximale Arbeitszeit',1440),
    pauseOverSixMinutes: numeric(p.pauseOverSixMinutes ?? previous.pauseOverSixMinutes,'Ruhepause ab mehr als sechs Stunden',1440),
    pauseOverNineMinutes: numeric(p.pauseOverNineMinutes ?? previous.pauseOverNineMinutes,'Ruhepause ab mehr als neun Stunden',1440),
    pauseSegmentMinutes: numeric(p.pauseSegmentMinutes ?? previous.pauseSegmentMinutes,'Mindestdauer je Pausenabschnitt',240),
    continuousWorkMinutes: numeric(p.continuousWorkMinutes ?? previous.continuousWorkMinutes,'Maximale ununterbrochene Arbeit',1440),
    restMinutes: numeric(p.restMinutes ?? previous.restMinutes,'Ruhezeit zwischen Einsätzen',1440),
  };
  ensure(next.regularMinutes <= next.maximumMinutes,'Die reguläre Arbeitszeit darf die Höchstarbeitszeit nicht überschreiten.');
  await c.query(`UPDATE work_rules SET long_minutes=$1,pause_after_minutes=$2,min_pause_minutes=$3,
    regular_minutes=$4,maximum_minutes=$5,pause_over_six_minutes=$6,pause_over_nine_minutes=$7,
    pause_segment_minutes=$8,continuous_work_minutes=$9,rest_minutes=$10`,[...values,
      next.regularMinutes,next.maximumMinutes,next.pauseOverSixMinutes,next.pauseOverNineMinutes,
      next.pauseSegmentMinutes,next.continuousWorkMinutes,next.restMinutes]);
  await writeWorkAudit(c,u.id,null,'rules',null,previous,await workRules(c),reason);
}
async function requestCorrection(c, u, p) {
  const account = p.account ? ident(p.account) : u.id;
  ensure(account === u.id || u.role === 'admin', 'Nur eigene Zeiten dürfen gemeldet werden.', 403);
  const day = requireDay(p.day).from, proposedAt = timestamp(p.proposedAt);
  const reason = string(p.reason, 'Begründung', 500);
  await lockAccount(c, account);
  const { now } = await one(c,'SELECT clock_timestamp() AS now');
  ensure(workDay(proposedAt) === day && proposedAt <= now, 'Der Zeitpunkt muss am gewählten Berliner Kalendertag liegen und darf nicht in der Zukunft liegen.');
  const stamp = p.stamp == null || p.stamp === '' ? null : p.stamp;
  ensure(stamp === null || (typeof stamp === 'string' && /^[1-9]\d{0,17}$/.test(stamp)), 'Ungültiger Stempel.');
  const old = stamp ? await one(c, 'SELECT ' + fields + ' FROM effective_work_stamps WHERE id=$1 AND account=$2', stamp, account) : null;
  if (stamp) {
    ensure(old, 'Arbeitszeitereignis nicht gefunden.', 404);
    ensure(workDay(old.at) === day && +proposedAt !== +old.at, 'Bitte einen anderen Zeitpunkt am selben Berliner Kalendertag angeben.');
  }
  const event = old?.event || p.event;
  const location = old?.location || p.location;
  ensure(Object.hasOwn(workLabels, event) && Object.hasOwn(workPlaces, location), 'Arbeitszeitereignis und Arbeitsort prüfen.');
  await c.query(`INSERT INTO work_corrections(id,account,requester,day,stamp,event,location,old_at,proposed_at,reason)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [uuid(),account,u.id,day,stamp,event,location,old?.at || null,proposedAt,reason]);
}
async function reviewCorrection(c, u, p) {
  const id = ident(p.id);
  const initial = await one(c,'SELECT account FROM work_corrections WHERE id=$1',id);
  ensure(initial,'Antrag nicht gefunden.',404);
  await lockAccount(c,initial.account);
  const item = await one(c, "SELECT *,to_char(day,'YYYY-MM-DD') AS work_day FROM work_corrections WHERE id=$1 FOR UPDATE",id);
  ensure(item.status === 'open','Der Antrag wurde bereits bearbeitet.',409);
  ensure(['approved','rejected'].includes(p.status),'Bitte einen gültigen Status wählen.');
  const decision = string(p.decision || '', 'Entscheidungsbegründung', 500, p.status === 'rejected' ? 1 : 0);
  const previous = item.old_at ? { id:item.stamp, event:item.event, location:item.location, at:item.old_at } : null;
  let changed = null;
  if (p.status === 'approved') {
    if (item.stamp) {
      const effective = await one(c,'SELECT ' + fields + ' FROM effective_work_stamps WHERE id=$1 AND account=$2',item.stamp,item.account);
      ensure(effective && +effective.at === +item.old_at, 'Der Stempel wurde inzwischen korrigiert. Bitte einen neuen Antrag stellen.',409);
    }
    const period = requireDay(item.work_day);
    const { before, stamps } = await beforeAndEvents(c,item.account,period);
    const following = await one(c, 'SELECT ' + fields + ' FROM effective_work_stamps WHERE account=$1 AND stamped_at >= $2 ORDER BY stamped_at,id LIMIT 1',item.account,new Date(period.limits[1]));
    const candidates = stamps.filter((stamp) => stamp.id !== item.stamp);
    ensure(!candidates.some((stamp) => +stamp.at === +item.proposed_at), 'Zu diesem Zeitpunkt existiert bereits ein Ereignis.',409);
    changed = { event:item.event, location:item.location, at:item.proposed_at, correctionId:id };
    candidates.push(changed);
    candidates.sort((a,b) => a.at - b.at);
    if (following) candidates.push(following);
    let last = before;
    for (const stamp of candidates) {
      let place;
      try { place = workTransition(last,stamp.event,stamp.location); }
      catch { fail('Die Korrektur würde die Reihenfolge der Stempelvorgänge ungültig machen.',409); }
      if (stamp === changed && !item.stamp) stamp.location = place;
      else ensure(place === stamp.location, 'Die Korrektur widerspricht einem nachfolgenden Arbeitsort. Bitte die Ereignisse prüfen.',409);
      last = stamp;
    }
    const { now } = await one(c,'SELECT clock_timestamp() AS now');
    const live = await workLive(c,item.account,now);
    const touchesActive = live.start && Math.max(+item.proposed_at, +item.old_at) >= +live.start;
    ensure(!touchesActive || (!following && workStatus(last) === 'out'), 'Eine laufende Schicht darf nur über einen gültigen Abschluss korrigiert werden.',409);
    if (!item.stamp) {
      const inserted = await one(c,'INSERT INTO work_stamps(account,event,location,stamped_at,correction_id) VALUES($1,$2,$3,$4,$5) RETURNING id::text',
        item.account,changed.event,changed.location,changed.at,id);
      changed.id = inserted.id;
    } else changed.id = item.stamp;
    if (touchesActive) await c.query('DELETE FROM work_pause_plans WHERE account=$1',[item.account]);
  }
  await c.query('UPDATE work_corrections SET status=$2,decision=$3,reviewer=$4,decided_at=clock_timestamp() WHERE id=$1',[id,p.status,decision,u.id]);
  await writeWorkAudit(c,u.id,item.account,'correction',id,previous,changed || { status:'rejected' },decision || item.reason);
}
export function workAction(c,u,action,p) {
  if (action === 'workModel') return saveModel(c,u,p);
  if (action === 'workRules') return saveRules(c,u,p);
  if (action === 'workCorrection') return requestCorrection(c,u,p);
  if (action === 'workAdminPause') return configurePause(c,u,p);
  if (action === 'workOrder') return saveWorkOrder(c,u,p);
  if (action === 'workOtherSetting') return saveOtherSetting(c,u,p);
  if (action === 'workActivity') return saveActivity(c,u,p);
  if (action === 'workActivityDelete') return deleteActivity(c,u,p);
  if (action === 'workPeriod') return setWorkPeriod(c,u,p);
  return reviewCorrection(c,u,p);
}
async function configurePause(c,u,p) {
  const account = ident(p.account), reason = string(p.reason,'Begründung',500);
  await lockAccount(c,account);
  const old = await readPausePreferences(c,account);
  await savePausePreferences(c,account,p);
  await writeWorkAudit(c,u.id,account,'pause',null,old,await readPausePreferences(c,account),reason);
}

const jobFields = `id::text,number,name,description,location,status,planned_minutes AS "plannedMinutes",
  general_visible AS "generalVisible",created_at AS "createdAt",created_by AS "createdBy"`;

export async function readWorkOrders(u) {
  return tx(async (c) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const jobs = await rows(c, `SELECT ${jobFields},
      coalesce(array_agg(DISTINCT a.account::text) FILTER (WHERE a.account IS NOT NULL),'{}') AS accounts,
      (SELECT count(*)::integer FROM work_activities x WHERE x.job=j.id AND x.deleted_at IS NULL) AS "activityCount",
      (SELECT coalesce(sum(x.minutes),0)::integer FROM work_activities x WHERE x.job=j.id AND x.deleted_at IS NULL) AS "assignedMinutes"
      FROM jobs j LEFT JOIN job_assignments a ON a.job=j.id
      WHERE $1::boolean OR (j.status<>'archived' AND (j.general_visible OR EXISTS(
        SELECT 1 FROM job_assignments mine WHERE mine.job=j.id AND mine.account=$2)))
      GROUP BY j.id ORDER BY (j.status='archived'),j.number`,u.role === 'admin',u.id);
    const activities = await rows(c, `SELECT x.id::text,x.account,to_char(x.day,'YYYY-MM-DD') AS day,x.description,x.minutes,
      x.job,j.number AS "jobNumber",j.name AS "jobName",coalesce(j.number||' · '||j.name,'Sonstige Tätigkeit') AS "jobLabel",
      x.created_at AS "createdAt",x.updated_at AS "updatedAt",x.deleted_at AS "deletedAt"
      FROM work_activities x LEFT JOIN jobs j ON j.id=x.job
      WHERE x.account=$1 AND x.deleted_at IS NULL ORDER BY x.day DESC,x.created_at DESC,x.id`,u.id);
    return {
      jobs,
      activities,
      otherActivities: (await one(c,'SELECT allow_other AS enabled FROM work_settings WHERE singleton=true'))?.enabled ?? false,
      today: workDay((await one(c,'SELECT clock_timestamp() AS now')).now),
    };
  });
}

async function saveWorkOrder(c,u,p) {
  ensure(u.role==='admin','Arbeitsaufträge dürfen nur vom Büro verwaltet werden.',403);
  const number=string(p.number,'Auftragsnummer',40), name=string(p.name,'Auftragsname',160);
  const description=string(p.description??'','Beschreibung',1000,0), location=p.location==null||p.location===''?null:string(p.location,'Arbeitsort',200);
  const planned=p.plannedMinutes==null||p.plannedMinutes===''?null:numeric(p.plannedMinutes,'Planminuten',1000000);
  ensure(planned===null||planned>0,'Geplanter Zeitaufwand muss größer als null sein.');
  const status=p.status||'open';
  ensure(['open','in_progress','completed','archived'].includes(status),'Auftragsstatus prüfen.');
  const generalVisible=p.generalVisible===true;
  ensure(Array.isArray(p.accounts),'Bitte Mitarbeiterzuweisungen prüfen.');
  const accounts=[...new Set(p.accounts.map(ident))];
  ensure(accounts.length<=250,'Zu viele Mitarbeiter ausgewählt.');
  const old=p.id?await one(c,`SELECT ${jobFields} FROM jobs WHERE id=$1 FOR UPDATE`,ident(p.id)):null;
  if(p.id) ensure(old,'Arbeitsauftrag nicht gefunden.',404);
  if(accounts.length){
    const found=await rows(c,'SELECT id FROM accounts WHERE id=ANY($1::uuid[]) AND NOT disabled',accounts);
    ensure(found.length===accounts.length,'Ein Mitarbeiterkonto ist nicht verfügbar.',404);
  }
  const id=old?.id||uuid(), next={id,number,name,description,location,status,plannedMinutes:planned,generalVisible,accounts};
  if(old) await c.query(`UPDATE jobs SET number=$1,name=$2,description=$3,location=$4,status=$5,planned_minutes=$6,general_visible=$7 WHERE id=$8`,
    [number,name,description,location,status,planned,generalVisible,id]);
  else await c.query(`INSERT INTO jobs(id,number,name,description,location,status,planned_minutes,general_visible,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,number,name,description,location,status,planned,generalVisible,u.id]);
  await c.query('DELETE FROM job_assignments WHERE job=$1',[id]);
  for(const account of accounts) await c.query('INSERT INTO job_assignments(job,account,assigned_by) VALUES($1,$2,$3)',[id,account,u.id]);
  const reason=string(p.reason||'Arbeitsauftrag gespeichert','Begründung',500);
  await writeWorkAudit(c,u.id,null,old?'job':'job',null,old||null,next,reason);
}

async function saveOtherSetting(c,u,p) {
  ensure(u.role==='admin','Diese Einstellung ist dem Büro vorbehalten.',403);
  ensure(typeof p.enabled==='boolean','Einstellung prüfen.');
  const reason=string(p.reason,'Begründung',500);
  await c.query('SELECT singleton FROM work_settings WHERE singleton=true FOR UPDATE');
  const old=await one(c,'SELECT allow_other AS enabled FROM work_settings WHERE singleton=true');
  await c.query('UPDATE work_settings SET allow_other=$1 WHERE singleton=true',[p.enabled]);
  await writeWorkAudit(c,u.id,null,'other_activity',null,old,{enabled:p.enabled},reason);
}

async function actualDayMinutes(c,account,day) {
  const period=requireDay(day), start=new Date(period.limits[0]), end=new Date(period.limits[1]);
  const {now}=await one(c,'SELECT clock_timestamp() AS now');
  const before=await lastBefore(c,account,start);
  const stamps=await rows(c,'SELECT '+fields+' FROM recorded_work_stamps WHERE account=$1 AND stamped_at >= $2 AND stamped_at < $3 ORDER BY stamped_at,id',account,start,end);
  const last=await lastBefore(c,account,new Date(+now+1));
  const arrival=workStatus(last)==='out'?null:await one(c,"SELECT stamped_at AS at FROM recorded_work_stamps WHERE account=$1 AND event='arrive' AND stamped_at<=$2 ORDER BY stamped_at DESC,id DESC LIMIT 1",account,now);
  const rules=await workRules(c), models=await rows(c,'SELECT '+modelFields+' FROM work_models WHERE account=$1 AND valid_from <= $2 ORDER BY valid_from',account,day);
  const result=calculateWork(period,{now,live:{last:last||null,start:arrival?.at||null},before,stamps,models,rules});
  return Math.floor(result.days[0].working/60000);
}
async function activityContext(c,u,p,editing=false) {
  const account=p.account?ident(p.account):u.id;
  ensure(account===u.id||u.role==='admin','Nur eigene Tätigkeiten dürfen bearbeitet werden.',403);
  const day=requireDay(p.day).from;
  await lockAccount(c,account);
  const {now}=await one(c,'SELECT clock_timestamp() AS now');
  ensure(day<=workDay(now),'Zukünftige Arbeitszeit kann nicht dokumentiert werden.');
  let previous=null;
  if(editing){
    previous=await one(c,'SELECT id::text,account,job,to_char(day,\'YYYY-MM-DD\') AS day,description,minutes FROM work_activities WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',ident(p.id));
    ensure(previous,'Tätigkeit nicht gefunden.',404);
    ensure(previous.account===account,'Diese Tätigkeit gehört einem anderen Konto.',403);
  }
  const lockDays=[...new Set([day,...(previous?[previous.day]:[])])];
  for(const lockDay of lockDays){
    const period=await one(c,'SELECT locked FROM work_period_locks WHERE account=$1 AND period_start=$2',account,lockDay.slice(0,7)+'-01');
    ensure(!period?.locked,'Der Berichtszeitraum ist abgeschlossen und gesperrt.',409);
  }
  const job=p.job==null||p.job===''||p.job==='__other__'?null:ident(p.job);
  const {enabled}=await one(c,'SELECT allow_other AS enabled FROM work_settings WHERE singleton=true');
  if(!job) ensure(enabled,'Die Kategorie „Sonstige Tätigkeit“ ist nicht freigegeben.',403);
  else {
    const order=await one(c,'SELECT status,general_visible FROM jobs WHERE id=$1 FOR SHARE',job);
    ensure(order,'Arbeitsauftrag nicht gefunden.',404);
    if(!editing||previous?.job!==job) ensure(order.status==='open'||order.status==='in_progress','Der Arbeitsauftrag ist geschlossen.',409);
    if(u.role!=='admin'){
      const assignment=await one(c,'SELECT 1 FROM job_assignments WHERE job=$1 AND account=$2',job,account);
      ensure(order.general_visible||assignment,'Dieser Arbeitsauftrag ist deinem Konto nicht zugewiesen.',403);
    }
  }
  const description=string(p.description,'Tätigkeitsbeschreibung',1000);
  const minutes=numeric(p.minutes,'Zeitaufwand',1440);
  ensure(minutes>0,'Der Zeitaufwand muss mindestens eine Minute betragen.');
  const actual=await actualDayMinutes(c,account,day);
  const sums=await one(c,'SELECT coalesce(sum(minutes),0)::integer AS minutes FROM work_activities WHERE account=$1 AND day=$2 AND deleted_at IS NULL AND id IS DISTINCT FROM $3',account,day,previous?.id||null);
  const otherMinutes=sums.minutes;
  ensure(otherMinutes<=actual,'Die bestehenden Tätigkeiten überschreiten die bestätigte Arbeitszeit. Bitte korrigiere zuerst die Zuordnung.',409);
  ensure(minutes<=actual-otherMinutes,`Für diesen Tag sind noch ${actual-otherMinutes} Minuten tatsächlich erfasste Arbeitszeit verfügbar.`,409);
  return {account,day,job,description,minutes,actual,previous};
}

async function saveActivity(c,u,p) {
  const updating=!!p.id, value=await activityContext(c,u,p,updating), id=updating?ident(p.id):uuid();
  if(updating) await c.query('UPDATE work_activities SET job=$2,description=$3,minutes=$4,updated_at=clock_timestamp() WHERE id=$1',[id,value.job,value.description,value.minutes]);
  else await c.query('INSERT INTO work_activities(id,account,job,day,description,minutes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [id,value.account,value.job,value.day,value.description,value.minutes,u.id]);
  const next={id,account:value.account,day:value.day,job:value.job,description:value.description,minutes:value.minutes};
  await writeWorkAudit(c,u.id,value.account,'activity',null,value.previous||null,next,updating?'Tätigkeit bearbeitet':'Tätigkeit erstellt');
}

async function deleteActivity(c,u,p) {
  const id=ident(p.id), initial=await one(c,'SELECT account FROM work_activities WHERE id=$1 AND deleted_at IS NULL',id);
  ensure(initial,'Tätigkeit nicht gefunden.',404);
  ensure(initial.account===u.id||u.role==='admin','Diese Tätigkeit gehört einem anderen Konto.',403);
  await lockAccount(c,initial.account);
  const item=await one(c,'SELECT account,to_char(day,\'YYYY-MM-DD\') AS day,job,description,minutes FROM work_activities WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',id);
  ensure(item,'Tätigkeit nicht gefunden.',404);
  ensure(item.account===u.id||u.role==='admin','Diese Tätigkeit gehört einem anderen Konto.',403);
  await lockAccount(c,item.account);
  const locked=await one(c,"SELECT locked FROM work_period_locks WHERE account=$1 AND period_start=$2",item.account,item.day.slice(0,7)+'-01');
  ensure(!locked?.locked,'Der Berichtszeitraum ist abgeschlossen und gesperrt.',409);
  await c.query('UPDATE work_activities SET deleted_at=clock_timestamp(),deleted_by=$2,updated_at=clock_timestamp() WHERE id=$1',[id,u.id]);
  await writeWorkAudit(c,u.id,item.account,'activity',null,item,{deleted:true},string(p.reason||'Tätigkeit entfernt','Begründung',500));
}

async function setWorkPeriod(c,u,p) {
  ensure(u.role==='admin','Berichtszeiträume dürfen nur vom Büro gesperrt werden.',403);
  const account=ident(p.account), month=string(p.period,'Monat',7);
  ensure(/^\d{4}-(0[1-9]|1[0-2])$/.test(month),'Bitte einen gültigen Berichtsmonat wählen.');
  const locked=p.locked===true, reason=string(p.reason,'Begründung',500);
  await lockAccount(c,account);
  const first=month+'-01', old=await one(c,'SELECT locked,locked_at AS "lockedAt",lock_reason AS "lockReason" FROM work_period_locks WHERE account=$1 AND period_start=$2 FOR UPDATE',account,first);
  ensure(!old||old.locked!==locked,locked?'Der Zeitraum ist bereits gesperrt.':'Der Zeitraum ist bereits geöffnet.',409);
  if(locked) await c.query(`INSERT INTO work_period_locks(account,period_start,locked,locked_at,locked_by,lock_reason)
    VALUES($1,$2,true,clock_timestamp(),$3,$4) ON CONFLICT(account,period_start) DO UPDATE SET locked=true,locked_at=excluded.locked_at,locked_by=excluded.locked_by,lock_reason=excluded.lock_reason`,[account,first,u.id,reason]);
  else await c.query(`UPDATE work_period_locks SET locked=false,reopened_at=clock_timestamp(),reopened_by=$3,reopen_reason=$4 WHERE account=$1 AND period_start=$2`,[account,first,u.id,reason]);
  await writeWorkAudit(c,u.id,account,'period',null,old||{locked:false},{period:month,locked,reason},reason);
}
