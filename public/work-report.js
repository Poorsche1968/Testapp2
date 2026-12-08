import { berlinInput, dateInput, berlin } from './sample.js';
import { workLabels, workPlaces, workStatus, workTransition } from './clock.js';
import { offsetDay } from './week.js';

const localDay = (value) => dateInput(value).slice(0, 10);
export const workDay = localDay;
export const workYear = (day) => [day.slice(0,4) + '-01-01',day.slice(0,4) + '-12-31'];
const utcDay = (key) => new Date(key + 'T12:00:00Z');
export function validWorkDay(key) {
  return typeof key === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(key) &&
    Number.isFinite(+utcDay(key)) && utcDay(key).toISOString().slice(0, 10) === key;
}
export function workPeriod(from, to) {
  if (!validWorkDay(from) || !validWorkDay(to)) throw Error('Bitte gültige Kalendertage wählen.');
  const count = (+utcDay(to) - +utcDay(from)) / 86400000 + 1;
  if (count < 1 || count > 366) throw Error('Bitte einen Zeitraum von 1 bis 366 Tagen wählen.');
  const keys = Array.from({ length: count + 1 }, (_, i) => offsetDay(from, i));
  return { from, to, keys, limits: keys.map((day) => Date.parse(berlinInput(day + 'T00:00'))) };
}
export function workInstant(input, second = false) {
  const chosen = Date.parse(berlinInput(input));
  const candidates = [chosen - 3600000, chosen, chosen + 3600000].filter((at) => dateInput(at) === input);
  if (second && candidates.length < 2) throw Error('Diese Ortszeit kommt nur einmal vor.');
  return new Date(candidates[second ? 1 : 0]).toISOString();
}
const workMetricKeys = ['working', 'manualPause', 'automaticPause', 'gross', 'settledTarget', 'closedWorking', 'qualifyingPause'];
export function summarizeWork(days) {
  const sum = Object.fromEntries(workMetricKeys.map((key) =>
    [key, days.reduce((total, day) => total + (day[key] || 0), 0)]));
  const planned = days.filter((day) => day.target !== null);
  const balances = days.filter((day) => day.balance !== null);
  return {
    ...sum,
    target: planned.length ? planned.reduce((total, day) => total + day.target, 0) : null,
    balance: balances.length ? balances.reduce((total, day) => total + day.balance, 0) : null,
    positive: balances.length ? balances.reduce((total, day) => total + Math.max(0,day.balance),0) : null,
    negative: balances.length ? balances.reduce((total, day) => total + Math.min(0,day.balance),0) : null,
    recorded: days.filter((day) => day.hasRecords).length,
    incomplete: days.filter((day) => ['missing', 'unclosed', 'running'].includes(day.status)).length,
    modelMissing: days.some((day) => day.target === null),
    partial: days.some((day) => day.status === 'future' ||
      ['missing', 'unclosed', 'running'].includes(day.status) || day.target === null),
  };
}
export function activeShiftTotals(stamps, now) {
  let last = null, cursor = Date.parse(now);
  const result = { working:0,gross:0,manualPause:0,automaticPause:0,locations:[] };
  function segment(stop) {
    const status = workStatus(last), elapsed = Math.max(0,stop - cursor);
    if (status !== 'out') {
      const key = status === 'working' ? 'working' : last.automatic ? 'automaticPause' : 'manualPause';
      result[key] += elapsed;
      result.gross += elapsed;
    }
    cursor = stop;
  }
  for (const event of stamps) {
    segment(Date.parse(event.at));
    if (!result.locations.includes(event.location)) result.locations.push(event.location);
    last = event;
  }
  segment(Date.parse(now));
  return result;
}
export function projectWorkLive(snapshot, elapsed, dueAt, wholeShift = false) {
  const duration = {working:0,gross:0,manualPause:0,automaticPause:0,pause:0};
  const confirmed = Date.parse(snapshot?.now);
  if (!snapshot || !Number.isFinite(confirmed)) return duration;
  const source = wholeShift && snapshot.live.shift ? snapshot.live.shift : snapshot.day;
  for (const key of ['working','gross','manualPause','automaticPause']) duration[key] = source[key];
  const last = snapshot.live.last, status = workStatus(last);
  // Planned pauses are reminders and never cap confirmed work-time display.
  const estimate = confirmed + Math.min(90000,Math.max(0,elapsed));
  const extension = Math.max(0,Math.min(estimate,wholeShift ? Infinity : snapshot.dayEnd) - confirmed);
  if (status !== 'out') duration.gross += extension;
  if (status === 'working') duration.working += extension;
  if (status === 'paused') {
    duration[last.automatic ? 'automaticPause' : 'manualPause'] += extension;
    duration.pause = Math.max(0,estimate - Date.parse(last.at));
  }
  return duration;
}

export function calculateWork(period, data) {
  const now = Date.parse(data.now);
  const end = Math.min(now, period.limits.at(-1));
  const versions = [...(data.models || [])].sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  const rules = data.rules || {};
  let modelIndex = 0, activeModel, cursor = period.limits[0];
  const days = period.keys.slice(0, -1).map((day) => {
    while (versions[modelIndex]?.validFrom <= day) activeModel = versions[modelIndex++];
    const weekday = (utcDay(day).getUTCDay() + 6) % 7;
    return {
      day, working: 0, gross: 0, manualPause: 0, automaticPause: 0, closedWorking: 0,
      qualifyingPause:0,maxContinuousWork:0,pauseSegments:[],shortRest:false,
      stamps: [], locations: [], start: null, end: null,
      target: activeModel ? activeModel.minutes[weekday] * 60000 : null,
      model: activeModel?.name || null,
    };
  });
  let previous = data.before || null, index = 0, continuousWork = 0;
  const carry = workStatus(previous) !== 'out';
  if (carry && end > cursor) days[0].start = new Date(cursor).toISOString();
  const notePlace = (day, place) => {
    if (place && !day.locations.includes(place)) day.locations.push(place);
  };
  function integrate(until) {
    while (cursor < until) {
      const stop = Math.min(until, period.limits[index + 1]);
      const day = days[index], span = stop - cursor, status = workStatus(previous);
      if (status !== 'out') {
        const kind = status === 'working' ? 'working' : previous.automatic ? 'automaticPause' : 'manualPause';
        day[kind] += span;
        day.gross += span;
        notePlace(day, previous.location);
        day.start ||= new Date(cursor).toISOString();
        day.end = new Date(stop).toISOString();
      }
      if(status==='working'){
        continuousWork+=span;
        day.maxContinuousWork=Math.max(day.maxContinuousWork,continuousWork);
      }else continuousWork=0;
      cursor = stop;
      if (cursor === period.limits[index + 1]) index++;
    }
  }
  for (const stamp of data.stamps) {
    const at = Date.parse(stamp.at);
    if (at < period.limits[0] || at > end || at >= period.limits.at(-1)) continue;
    integrate(at);
    const day = days[index];
    day.stamps.push({ ...stamp, previousLocation: stamp.event === 'location' ? previous?.location : null });
    if(stamp.event==='arrive'&&previous?.event==='leave'&&at-Date.parse(previous.at)<(rules.restMinutes||660)*60000)
      day.shortRest=true;
    if(stamp.event==='resume'&&previous?.event==='pause'&&!previous.automatic){
      const pauseDay=days[period.keys.indexOf(localDay(previous.at))];
      const minutes=Math.max(0,(at-Date.parse(previous.at))/60000);
      if(pauseDay){pauseDay.pauseSegments.push(minutes);if(minutes>=(rules.pauseSegmentMinutes||15))pauseDay.qualifyingPause+=minutes*60000;}
    }
    try {
      if (workTransition(previous,stamp.event,stamp.location) !== stamp.location) throw Error('Arbeitsort');
    } catch {
      day.invalid = true;
      continue;
    }
    notePlace(day, stamp.location);
    if (stamp.event === 'arrive') day.start ||= stamp.at;
    if (stamp.event === 'leave') day.end = stamp.at;
    previous = stamp;
  }
  integrate(end);
  if(workStatus(previous)==='paused'&&previous?.event==='pause'&&!previous.automatic){
    const pauseDay=days[period.keys.indexOf(localDay(previous.at))];
    const minutes=Math.max(0,(end-Date.parse(previous.at))/60000);
    if(pauseDay){pauseDay.pauseSegments.push(minutes);if(minutes>=(rules.pauseSegmentMinutes||15))pauseDay.qualifyingPause+=minutes*60000;}
  }
  const open = data.live?.start ? Date.parse(data.live.start) : null;
  for (const [i, day] of days.entries()) {
    const hasData = day.stamps.length > 0 || day.gross > 0;
    const ongoing = open !== null && open < period.limits[i + 1] &&
      now >= period.limits[i] && workStatus(data.live?.last) !== 'out';
    const future = now < period.limits[i];
    const past = now >= period.limits[i + 1];
    day.hasRecords = hasData;
    day.status = future ? 'future' : day.invalid ? 'unclosed' : ongoing ? (past ? 'unclosed' : 'running') : hasData ? 'complete' :
      day.target === 0 ? 'free' : day.target !== null && past ? 'missing' : 'empty';
    day.end = ongoing ? null : day.end;
    day.balance = day.status === 'complete' && day.target !== null ? day.working - day.target : null;
    day.settledTarget = day.balance === null ? 0 : day.target;
    day.closedWorking = day.status === 'complete' ? day.working : 0;
    day.warnings = [];
    if (day.invalid) day.warnings.push('Die Ereignisfolge ist unvollständig oder widersprüchlich. Bitte prüfen.');
    const regular=(rules.regularMinutes||480)*60000, maximum=(rules.maximumMinutes||600)*60000;
    if(day.working>regular) day.warnings.push('Mehr als acht Stunden Arbeitszeit: Der gesetzliche Ausgleichszeitraum muss geprüft werden.');
    if(day.working>maximum) day.warnings.push('Die konfigurierte tägliche Höchstarbeitszeit wurde überschritten.');
    const requiredPause=day.working>9*3600000?(rules.pauseOverNineMinutes??45)*60000:
      day.working>6*3600000?(rules.pauseOverSixMinutes??30)*60000:0;
    if(requiredPause&&day.qualifyingPause<requiredPause)
      day.warnings.push(`Erforderliche Ruhepause noch nicht vollständig als tatsächlich genommene Pausen von mindestens ${rules.pauseSegmentMinutes||15} Minuten erfasst.`);
    if(day.maxContinuousWork>(rules.continuousWorkMinutes||360)*60000)
      day.warnings.push('Mehr als sechs Stunden ununterbrochene Arbeit ohne erfasste Ruhepause.');
    if(day.shortRest)day.warnings.push('Zwischen zwei Arbeitseinsätzen liegen weniger als elf Stunden Ruhezeit.');
    if (rules.longMinutes && day.working >= rules.longMinutes * 60000)
      day.warnings.push('Konfigurierte Arbeitszeitgrenze erreicht.');
    if (day.status === 'complete' && rules.pauseAfterMinutes && day.gross >= rules.pauseAfterMinutes * 60000 &&
        day.manualPause < rules.minPauseMinutes * 60000)
      day.warnings.push('Weniger manuell erfasste Pause als in der Hinweisregel vorgesehen.');
  }
  return { days, total: summarizeWork(days) };
}

export function workCSV(report) {
  const csvCell = (value) => {
    let text = String(value ?? '');
    if (/^[\s\uFEFF]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const decimal = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
  const hours = (value) => value == null ? '' : decimal.format(value / 3600000);
  const when = (value) => value ? berlin.format(new Date(value)) : '';
  const date = (day) => day.split('-').reverse().join('.');
  return '\uFEFF' + [
    ['Mitarbeiter/in','Zeitraum von','Zeitraum bis','Datum','Beginn','Ende','Brutto (Std.)','Manuelle Pause (Std.)',
      'Automatische Pause (Std.)','Netto (Std.)','Soll (Std.)','Vorläufiger Saldo (Std.)','Status','Orte','Korrekturen'],
    ...report.people.flatMap((person) => person.days.map((day) => [
      person.name, date(report.from), date(report.to), date(day.day), when(day.start), when(day.end),
      hours(day.gross), hours(day.manualPause), hours(day.automaticPause), hours(day.working), hours(day.target),
      hours(day.balance), workDayLabels[day.status], day.locations.map((place) => workPlaces[place]).join(', '),
      person.corrections.filter((item) => item.day === day.day).map((item) =>
        workReviewLabels[item.status] + ' · ' + workLabels[item.event] + ' · ' + item.reason).join(' | '),
    ])),
  ].map((line) => line.map(csvCell).join(';')).join('\r\n');
}
export const workDayLabels = {
  complete: 'Erfasst', running: 'Läuft', unclosed: 'Unvollständig',
  missing: 'Eintrag fehlt', future: 'Zukünftig', free: 'Sollfrei', empty: 'Keine Einträge',
};
export const workReviewLabels = { open: 'Offen', approved: 'Genehmigt', rejected: 'Abgelehnt' };

const csvField=(value)=>{
  let text=String(value??'');
  if(/^[\s\uFEFF]*[=+@-]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
};
const decimalHours=new Intl.NumberFormat('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false});
const csvDate=(day)=>day?day.split('-').reverse().join('.') : '';
const csvTime=(value)=>value?new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}).format(new Date(value)):'';

export function workTimeCSV(report){
  const rows=[['Mitarbeiter-ID','Mitarbeitername','Datum','Wochentag','Arbeitsbeginn','Arbeitsende','Pausenzeit (Minuten)',
    'Nettoarbeitszeit (Minuten)','Nettoarbeitszeit (Dezimalstunden)','Soll-Arbeitszeit (Minuten)','Stundensaldo (Minuten)',
    'Zugeordnete Tätigkeitszeit (Minuten)','Nicht zugeordnete Arbeitszeit (Minuten)','Status','Korrekturhinweis'],
    ...report.people.flatMap((person)=>person.days.map((day)=>{
      const hasRecords=day.hasRecords??(day.working>0||day.gross>0||day.start||day.end||day.status==='complete');
      return [
      person.id,person.name,csvDate(day.day),new Intl.DateTimeFormat('de-DE',{weekday:'long',timeZone:'UTC'}).format(utcDay(day.day)),
      csvTime(day.start),csvTime(day.end),hasRecords?Math.floor((day.manualPause||0)/60000):'',
      hasRecords?Math.floor((day.working||0)/60000):'',hasRecords?decimalHours.format((day.working||0)/3600000):'',
      day.target==null?'':Math.floor(day.target/60000),day.balance==null?'':Math.trunc(day.balance/60000),
      day.assignedMinutes??0,hasRecords?day.unassignedMinutes??'':'',
      day.overAssignedMinutes?'Überzuordnung: '+day.overAssignedMinutes+' Min.':workDayLabels[day.status],
      person.corrections.filter((item)=>item.day===day.day).map((item)=>workReviewLabels[item.status]+' · '+item.reason).join(' | '),
      ];
    }))];
  return '\uFEFF'+rows.map((row)=>row.map(csvField).join(';')).join('\r\n');
}

export function workActivityCSV(report){
  const rows=[['Mitarbeiter-ID','Mitarbeitername','Datum','Auftragsnummer','Arbeitsauftrag','Tätigkeitsbeschreibung',
    'Zeitaufwand (Minuten)','Zeitaufwand (Dezimalstunden)','Erstellungszeitpunkt','Letzte Änderung'],
    ...report.people.flatMap((person)=>(person.activities||[]).map((item)=>[
      person.id,person.name,csvDate(item.day),item.jobNumber||'',item.jobLabel,item.description,item.minutes,
      decimalHours.format(item.minutes/60),item.createdAt?new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(item.createdAt)):'',
      item.updatedAt?new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(item.updatedAt)):'',
    ]))];
  return '\uFEFF'+rows.map((row)=>row.map(csvField).join(';')).join('\r\n');
}
