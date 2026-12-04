import { db, ensure, fail, ident, numeric, one, rows, string, timestamp, tx, uuid } from './core.mjs';
import { activeShiftTotals, calculateWork, workDay, workPeriod } from '../public/work-report.js';
import { workLabels, workPlaces, workStatus, workTransition } from '../public/clock.js';
import { readPausePreferences, savePausePreferences } from './work-pause.mjs';

const fields = 'id::text,event,location,stamped_at AS at,automatic,correction_id AS "correctionId"';
const modelFields = 'account,to_char(valid_from,\'YYYY-MM-DD\') AS "validFrom",name,minutes';
export const workRules = (c) => one(c, 'SELECT long_minutes AS "longMinutes",pause_after_minutes AS "pauseAfterMinutes",min_pause_minutes AS "minPauseMinutes" FROM work_rules');
const requireDay = (value) => {
  try { return workPeriod(value, value); }
  catch { fail('Bitte einen gültigen Kalendertag angeben.'); }
};
const lastBefore = (c, account, end) => one(c,
  'SELECT ' + fields + ' FROM effective_work_stamps WHERE account=$1 AND stamped_at<$2 ORDER BY stamped_at DESC,id DESC LIMIT 1',
  account, end);
async function workLive(c, account, now) {
  const last = await lastBefore(c, account, new Date(+now + 1));
  if (workStatus(last) === 'out') return { last: last || null, start: null };
  const start = await one(c, "SELECT stamped_at AS at FROM effective_work_stamps WHERE account=$1 AND event='arrive' AND stamped_at<=$2 ORDER BY stamped_at DESC,id DESC LIMIT 1", account, now);
  return { last, start: start?.at || null };
}
const beforeAndEvents = async (c, account, period) => {
  const from = new Date(period.limits[0]), to = new Date(period.limits.at(-1));
  return {
    before: await lastBefore(c, account, from),
    stamps: await rows(c, 'SELECT ' + fields + ' FROM effective_work_stamps WHERE account=$1 AND stamped_at >= $2 AND stamped_at < $3 ORDER BY stamped_at,id', account, from, to),
  };
};
export async function readWorkToday(c, account) {
  const { now } = await one(c, 'SELECT clock_timestamp() AS now');
  const day = workDay(now), period = workPeriod(day, day);
  const live = await workLive(c, account, now);
  if (live.start) live.shift = activeShiftTotals(await rows(c,
    'SELECT ' + fields + ' FROM effective_work_stamps WHERE account=$1 AND stamped_at >= $2 AND stamped_at <= $3 ORDER BY stamped_at,effective_work_stamps.id',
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
      'SELECT account,' + fields + ' FROM effective_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at >= $2 AND stamped_at < $3 ORDER BY account,stamped_at,id', ids, start, end);
    const starts = await rows(c,
      'SELECT DISTINCT ON (account) account,' + fields + ' FROM effective_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at < $2 ORDER BY account,stamped_at DESC,id DESC', ids, start);
    const latest = await rows(c,
      'SELECT DISTINCT ON (account) account,' + fields + ' FROM effective_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at <= $2 ORDER BY account,stamped_at DESC,id DESC', ids, now);
    const recentArrivals = await rows(c,
      "SELECT DISTINCT ON (account) account,stamped_at AS at FROM effective_work_stamps WHERE account=ANY($1::uuid[]) AND event='arrive' AND stamped_at <= $2 ORDER BY account,stamped_at DESC,id DESC", ids, now);
    const models = await rows(c, 'SELECT ' + modelFields + ' FROM work_models WHERE account=ANY($1::uuid[]) AND valid_from <= $2 ORDER BY account,valid_from', ids, to);
    const corrections = await rows(c,
      `SELECT x.id,x.account,to_char(x.day,'YYYY-MM-DD') AS day,x.stamp::text,x.event,x.location,
        x.old_at AS "oldAt",x.proposed_at AS "proposedAt",x.reason,x.status,x.decision,
        x.requested_at AS "requestedAt",x.decided_at AS "decidedAt",rq.name AS requester,rv.name AS reviewer
        FROM work_corrections x JOIN accounts rq ON rq.id=x.requester LEFT JOIN accounts rv ON rv.id=x.reviewer
        WHERE x.account=ANY($1::uuid[]) AND x.day BETWEEN $2 AND $3 ORDER BY x.requested_at DESC,x.id`, ids, from, to);
    const group = (list) => Map.groupBy(list, (x) => x.account);
    const stampMap = group(events), modelMap = group(models), correctionMap = group(corrections);
    const currentDay = workDay(now), current = workPeriod(currentDay,currentDay);
    const onlyCurrent = all && (currentDay < from || currentDay > to);
    const currentFrom = new Date(current.limits[0]);
    const recentEvents = onlyCurrent ? group(await rows(c,
      'SELECT account,' + fields + ' FROM effective_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at >= $2 AND stamped_at <= $3 ORDER BY account,stamped_at,effective_work_stamps.id',
      ids,currentFrom,now)) : null;
    const recentBefore = onlyCurrent ? await rows(c,
      'SELECT DISTINCT ON (account) account,' + fields + ' FROM effective_work_stamps WHERE account=ANY($1::uuid[]) AND stamped_at < $2 ORDER BY account,stamped_at DESC,effective_work_stamps.id DESC',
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
      return { ...person, ...result, live, today,
        models: personModels, corrections: correctionMap.get(person.id) || [] };
    }) };
  });
}
export async function readWorkAdmin(u) {
  ensure(u.role === 'admin', 'Diese Arbeitszeitdaten sind dem Büro vorbehalten.', 403);
  return tx(async (c) => ({
    rules: await workRules(c),
    pauses: Object.fromEntries((await rows(c,`SELECT id,auto_pause_enabled AS enabled,
      auto_pause_after_minutes AS "afterMinutes",auto_pause_duration_minutes AS "durationMinutes" FROM accounts`))
      .map(({id,...settings}) => [id,settings])),
    models: await rows(c, 'SELECT ' + modelFields + ' FROM work_models ORDER BY valid_from DESC,account'),
    audits: await rows(c, `SELECT l.id,l.kind,l.account,l.correction,l.old_value AS "oldValue", l.new_value AS "newValue",l.reason,l.at,a.name AS actor,t.name AS target
      FROM work_audit l JOIN accounts a ON a.id=l.actor LEFT JOIN accounts t ON t.id=l.account ORDER BY l.id DESC LIMIT 250`),
  }));
}
const writeWorkAudit = (c, actor, account, kind, correction, old, next, reason) => c.query(
  'INSERT INTO work_audit(actor,account,kind,correction,old_value,new_value,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
  [actor, account, kind, correction, JSON.stringify(old), JSON.stringify(next), reason]);
async function lockAccount(c, account) {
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
  await c.query('UPDATE work_rules SET long_minutes=$1,pause_after_minutes=$2,min_pause_minutes=$3',values);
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
  return reviewCorrection(c,u,p);
}
async function configurePause(c,u,p) {
  const account = ident(p.account), reason = string(p.reason,'Begründung',500);
  await lockAccount(c,account);
  const old = await readPausePreferences(c,account);
  await savePausePreferences(c,account,p);
  await writeWorkAudit(c,u.id,account,'pause',null,old,await readPausePreferences(c,account),reason);
}
