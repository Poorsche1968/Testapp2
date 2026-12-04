import { workLabels, workPlaces, workStatus, workTransition } from './clock.js';
import { activeShiftTotals, calculateWork, summarizeWork, workCSV, workDay, workDayLabels, workInstant, workPeriod, workReviewLabels, workYear } from './work-report.js';
import { offsetDay, weekRange } from './week.js';
import { dateInput } from './sample.js';

const demoWorkStampId = (record) => record.id || [record.account,record.event,record.at].join(':');
function demoWorkEvents(source, account) {
  const recent = (source.workCorrections || []).filter((entry) => entry.status === 'approved' && entry.account === account);
  return (source.workRecords || []).filter((record) => record.account === account).map((record) => {
    const id = demoWorkStampId(record);
    const change = recent.find((entry) => entry.stamp === id);
    return { ...record, id, at: change?.proposedAt || record.at, correctionId: change?.id || record.correctionId };
  }).sort((a,b) => Date.parse(a.at) - Date.parse(b.at));
}
export function demoWorkReport(source, from, to, ids, team) {
  const period = workPeriod(from,to), now = new Date().toISOString(), rules = source.workRules || {};
  const own = source.user.id;
  if (source.user.role !== 'admin' && (team || ids.some((id) => id !== own))) throw Error('Nur eigene Arbeitszeiten sind verfügbar.');
  const people = source.users.filter((person) => team && !ids.length || (ids.length ? ids.includes(person.id) : person.id === own));
  return { now, from, to, rules, people: people.map((person) => {
    const events = demoWorkEvents(source,person.id), last = events.at(-1);
    const live = { last, start: workStatus(last) === 'out' ? null : events.findLast((stamp) => stamp.event === 'arrive')?.at };
    if (live.start) live.shift = activeShiftTotals(events.filter((event) => event.at >= live.start),now);
    const models = (source.workModels || []).filter((model) => model.account === person.id);
    const corrections = (source.workCorrections || []).filter((item) => item.account === person.id && item.day >= from && item.day <= to);
    const data = { now, live, models, rules, before: events.findLast((stamp) => Date.parse(stamp.at) < period.limits[0]), stamps: events };
    return { id:person.id,name:person.name,disabled:person.disabled,live,models,corrections,...calculateWork(period,data) };
  }) };
}
export function demoWorkToday(source) {
  const key = workDay(Date.now()), report = demoWorkReport(source,key,key,[],false);
  const person = report.people[0];
  return { now:report.now,day:person.days[0],live:person.live,dayEnd:workPeriod(key,key).limits[1] };
}
export function demoWorkChange(source, action, payload) {
  const actor = source.user;
  if (action !== 'workCorrection' && actor.role !== 'admin') throw Error('Diese Funktion ist dem Büro vorbehalten.');
  let audit;
  const corrections = source.workCorrections ||= [];
  if (action === 'workCorrection') {
    const account = payload.account || actor.id;
    if (account !== actor.id && actor.role !== 'admin') throw Error('Nur eigene Zeiten dürfen bearbeitet werden.');
    const selected = demoWorkEvents(source,account).find((event) => event.id === payload.stamp);
    if (payload.stamp && (!selected || corrections.some((item) => item.stamp === payload.stamp && item.status === 'open')))
      throw Error('Für dieses Ereignis ist bereits ein Antrag offen oder das Ereignis fehlt.');
    if (workDay(payload.proposedAt) !== payload.day || Date.parse(payload.proposedAt) > Date.now() ||
        selected && Date.parse(selected.at) === Date.parse(payload.proposedAt)) throw Error('Bitte einen abweichenden Zeitpunkt am gewählten Tag in der Vergangenheit wählen.');
    corrections.unshift({ ...payload,id:crypto.randomUUID(),account,event:selected?.event || payload.event,
      location:selected?.location || payload.location,oldAt:selected?.at || null,status:'open',
      requester:actor.name,requestedAt:new Date().toISOString() });
  } else if (action === 'workReview') {
    const item = corrections.find((entry) => entry.id === payload.id);
    if (!item || item.status !== 'open') throw Error('Der Antrag wurde bereits bearbeitet.');
    let revised;
    if (payload.status === 'approved') {
      const events = demoWorkEvents(source,item.account);
      if (item.stamp && events.find((event) => event.id === item.stamp)?.at !== item.oldAt)
        throw Error('Das Ereignis wurde zwischenzeitlich geändert.');
      const changed = { event:item.event,location:item.location,at:item.proposedAt,account:item.account,
        name:source.users.find((person) => person.id === item.account)?.name,correctionId:item.id };
      revised = changed;
      const next = events.filter((event) => event.id !== item.stamp);
      if (next.some((event) => Date.parse(event.at) === Date.parse(changed.at))) throw Error('Für den Zeitpunkt gibt es bereits ein Ereignis.');
      next.push(changed);
      next.sort((a,b) => Date.parse(a.at) - Date.parse(b.at));
      let last;
      for (const event of next) {
        const place = workTransition(last,event.event,event.location);
        if (event === changed && !item.stamp) event.location = place;
        else if (place !== event.location) throw Error('Die Korrektur widerspricht einem Arbeitsort.');
        last = event;
      }
      if (!item.stamp) (source.workRecords ||= []).push(changed);
      if (last?.event === 'leave' && source.pausePlans) delete source.pausePlans[item.account];
    }
    Object.assign(item,{status:payload.status,decision:payload.decision,reviewer:actor.name,decidedAt:new Date().toISOString()});
    audit = { kind:'correction',correction:item.id,account:item.account,oldValue:item.oldAt,
      newValue:revised || {status:'rejected'},reason:payload.decision || item.reason };
  } else if (action === 'workModel') {
    const models = source.workModels ||= [];
    const old = models.filter((item) => item.account === payload.account && item.validFrom <= payload.validFrom)
      .sort((a,b) => b.validFrom.localeCompare(a.validFrom))[0];
    if (old?.validFrom === payload.validFrom) throw Error('Für das Datum besteht bereits ein Modell.');
    const { account,validFrom,name,minutes,reason } = payload;
    const model = { account,validFrom,name,minutes };
    models.push(model);
    audit = {kind:'model',account,oldValue:old,newValue:model,reason};
  } else if (action === 'workRules') {
    const { longMinutes,pauseAfterMinutes,minPauseMinutes,reason } = payload;
    if ((pauseAfterMinutes == null) !== (minPauseMinutes == null)) throw Error('Beide Werte für den Pausenhinweis eingeben.');
    const rules = { longMinutes,pauseAfterMinutes,minPauseMinutes };
    audit = {kind:'rules',oldValue:source.workRules,newValue:rules,reason};
    source.workRules = rules;
  } else if (action === 'workAdminPause') {
    const old = source.pauseSettings?.[payload.account];
    const next = {enabled:payload.enabled,afterMinutes:payload.afterMinutes,durationMinutes:payload.durationMinutes};
    (source.pauseSettings ||= {})[payload.account] = next;
    if (!next.enabled && source.pausePlans?.[payload.account]?.phase === 'waiting') delete source.pausePlans[payload.account];
    audit = {kind:'pause',account:payload.account,oldValue:old,newValue:next,reason:payload.reason};
  }
  if (audit) (source.workAudits ||= []).unshift({ ...audit,actor:actor.name,
    target:source.users.find((person) => person.id === audit.account)?.name,at:new Date().toISOString() });
  source.workRecords?.sort((a,b) => Date.parse(b.at) - Date.parse(a.at));
  localStorage.setItem('werkraum-demo-v1',JSON.stringify(source));
}
export const clockText = (value) => {
  const s = Math.floor(Math.max(0,value || 0) / 1000);
  return [Math.floor(s / 3600),Math.floor(s / 60) % 60,s % 60].map((part) => String(part).padStart(2,'0')).join(':');
};
export const workDuration = (value) => value == null ? '—' :
  (value < 0 ? '−' : '') + clockText(Math.abs(value)).slice(0,-3) + ' Std.';
export const workBalance = (value) => value == null ? '—' : (value > 0 ? '+' : '') + workDuration(value);
const workDate = (value) => value ? value.split('-').reverse().join('.') : '—';
const daysShort = ['Mo','Di','Mi','Do','Fr','Sa','So'];
const monthName = new Intl.DateTimeFormat('de-DE',{ month:'long',timeZone:'UTC' });
const workStatusLabel = (last) => ({ working:'Eingestempelt',paused:'In Pause',out:last ? 'Ausgestempelt' : 'Nicht eingestempelt' })[workStatus(last)];
function workMonth(key, change = 0) {
  const stamp = new Date(key.slice(0,7) + '-01T12:00:00Z');
  stamp.setUTCMonth(stamp.getUTCMonth() + change);
  const from = stamp.toISOString().slice(0,10);
  stamp.setUTCMonth(stamp.getUTCMonth() + 1);
  return [from,offsetDay(stamp.toISOString().slice(0,10),-1)];
}
const workViewLabels = {
  live:'Meine Arbeitszeit',calendar:'Kalender',account:'Stundenkonto',history:'Verlauf',corrections:'Korrekturen',
  team:'Mitarbeiter',reports:'Berichte',models:'Modelle & Regeln',audit:'Protokoll',day:'Tagesansicht',
};

export function createWorkArea(ui) {
  const { root,shell,panel,p,row,btn,field,input,table,esc,when,badge } = ui;
  let active = 'live', mode = 'week', day, account = '', owner, windowRange, selected = [], serial = 0, lastExport, editStamp;
  let teamFilter = { query:'',status:'',sort:'name' };
  const state = ui.state;
  const admin = () => state().user.role === 'admin';
  const today = () => state().workToday?.day?.day || workDay(Date.now());
  const pick = (name,items,value = '') => '<select name="' + name + '">' + items.map(([id,label]) =>
    '<option value="' + esc(id) + '"' + (id === value ? ' selected' : '') + '>' + esc(label) + '</option>').join('') + '</select>';
  const peopleList = () => (state().users || []).map((user) => [user.id,user.name]);
  const hidden = (name,value) => input(name,value,'type="hidden"');
  const date = (name,value) => input(name,value,'required type="date"');
  const text = (name) => input(name,'','required maxlength="500"');
  const number = (name,value = '',min = 0,max = 1440,required = false) =>
    input(name,value,'type="number" inputmode="numeric" step="1" min="' + min + '" max="' + max + '"' + (required ? ' required' : ''));
  const empty = (message) => '<p class="work-empty muted">' + esc(message) + '</p>';
  const form = (type,label,body) => '<form class="formgrid work-form" data-work-form="' + type + '">' + body +
    '<div class="work-form-actions"><button class="primary" type="submit">' + esc(label) +
    '</button></div><p class="error" role="alert"></p></form>';
  const facts = (...items) => '<dl class="work-facts">' + items.map(([title,value]) =>
    '<div><dt>' + esc(title) + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl>';
  const tabs = (items,action,value,name) => '<div class="work-switch" role="group" aria-label="' + esc(name) + '">' +
    items.map(([id,label]) => btn(label,action,id,id === value ? 'on' : '').replace('<button ','<button aria-pressed="' + (id === value) + '" ')).join('') + '</div>';
  const dayBadge = (value) => badge(workDayLabels[value.status],value.status === 'complete' ? 'good' :
    ['missing','unclosed'].includes(value.status) ? 'alert' : '');
  const params = (s) => new URLSearchParams({from:s.from,to:s.to,...(s.ids.length ? {accounts:s.ids.join(',')} : {}),...(s.team ? {team:'1'} : {})}).toString();
  function scope() {
    const date = day || today();
    let dates = workMonth(date);
    if (active === 'day') dates = [date,date];
    if (active === 'calendar' && mode === 'week') dates = [weekRange(date).days[0],weekRange(date).days[6]];
    if (active === 'calendar' && mode === 'year') dates = workYear(date);
    if (['reports','team','corrections','history','account'].includes(active) && windowRange) dates = windowRange;
    const team = admin() && ['team','reports','corrections'].includes(active);
    return {from:dates[0],to:dates[1],team,ids:team ? active === 'reports' ? selected : [] : account ? [account] : []};
  }
  const report = (s) => ui.demo() ? demoWorkReport(state(),s.from,s.to,s.ids,s.team) : ui.api('work/report?' + params(s));
  const adminData = () => ui.demo() ? {models:state().workModels || [],rules:state().workRules || {},audits:state().workAudits || [],pauses:state().pauseSettings || {}} : ui.api('work/admin');
  function metrics(summary,title = 'Zeitraum') {
    return panel(title,facts(['Ist · netto',workDuration(summary.working)],
      ['Soll',summary.target == null ? 'Nicht konfiguriert' : workDuration(summary.target)],
      ['Verrechnetes Soll',summary.balance == null ? '—' : workDuration(summary.settledTarget)],
      ['Vorläufiger Saldo',workBalance(summary.balance)],['Manuell erfasste Pause',workDuration(summary.manualPause)],
      ['Positive Tagessalden',workBalance(summary.positive)],['Negative Tagessalden',workBalance(summary.negative)],
      ['Automatisch geplante Pause',workDuration(summary.automaticPause)],['Erfasste Tage',summary.recorded],['Offene / fehlende Tage',summary.incomplete]) +
      p('Der Saldo umfasst erfasste, abgeschlossene Tage mit Sollmodell. Abwesenheiten, Feiertagsgutschriften und Überträge sind nicht berücksichtigt.'));
  }
  function timeline(entries) {
    return entries.length ? '<ol class="work-timeline">' + entries.map((event) =>
      '<li><time datetime="' + esc(event.at) + '">' + esc(when(event.at)) + '</time><div><strong>' +
      esc(workLabels[event.event]) + '</strong>' + p((event.previousLocation ? workPlaces[event.previousLocation] + ' → ' : '') +
      (workPlaces[event.location] || '—')) + (event.automatic ? badge('Automatisch geplant') : '') +
      (event.correctionId ? badge('Korrigiert','alert') : '') + '</div></li>').join('') + '</ol>' :
      empty('Für den Zeitraum sind keine Ereignisse vorhanden.');
  }
  function chart(items,label) {
    if (!items.some((item) => item.working > 0 || item.target != null)) return empty('Keine Werte für das Diagramm vorhanden.');
    const max = Math.max(3600000,...items.flatMap((item) => [item.working,item.target || 0]));
    const bar = (value,style,title) => '<progress class="' + style + '" value="' + value + '" max="' + max +
      '" aria-label="' + esc(title + ' ' + workDuration(value)) + '"></progress>';
    return '<div class="work-chart"><div class="work-chart-legend"><span>Ist · netto</span><span>Soll</span></div>' +
      '<ol aria-label="' + esc(label) + '">' + items.map((item) => '<li><span>' + esc(item.label) + '</span><div>' +
        bar(item.working,'actual',item.label + ' Ist') + (item.target == null ? '' : bar(item.target,'plan',item.label + ' Soll')) +
        '</div><small>' + esc(workDuration(item.working) + ' · ' + (item.target == null ? 'kein Soll' : workDuration(item.target)) +
          (item.balance == null ? '' : ' · ' + workBalance(item.balance))) + '</small></li>').join('') +
      '</ol>' + p('Skala 0 bis ' + workDuration(max)) + '</div>';
  }
  function calendar(s,person) {
    const dateNav = panel('Zeitraum wählen',tabs([['week','Woche'],['month','Monat'],['year','Jahr']], 'workMode',mode,'Kalenderansicht') +
      '<div class="row work-date-switch">' + btn('Zurück','workOffset','-1') + btn('Heute','workOffset','0') + btn('Weiter','workOffset','1') + '</div>' +
      form('anchor','Öffnen',field(mode === 'year' ? 'Jahr' : 'Kalendertag',mode === 'year'
        ? input('year',(day || today()).slice(0,4),'type="number" min="1900" max="9998" required') : date('anchor',day || today()))));
    let content;
    if (mode === 'month') {
      const skip = (new Date(s.from + 'T12:00:00Z').getUTCDay() + 6) % 7;
      content = '<div class="work-calendar" aria-label="Monatskalender">' + daysShort.map((day) => '<span class="weekday">' + day + '</span>').join('') +
        (skip ? '<span aria-hidden="true" style="grid-column:span ' + skip + '"></span>' : '') +
        person.days.map((day) => '<button type="button" data-act="workDay" data-val="' + day.day + '" aria-label="' +
          esc(workDate(day.day) + ' · ' + workDayLabels[day.status] + (day.stamps.some((s) => s.correctionId) ? ' · korrigiert' : '')) +
          '"><strong>' + Number(day.day.slice(8)) + '</strong><small>' + (day.hasRecords ? esc(workDuration(day.working).replace(' Std.','')) : '—') +
          '</small><small>' + esc(workDayLabels[day.status]) + (day.stamps.some((s) => s.correctionId) ? ' · korr.' : '') + '</small>' +
          (day.balance == null ? '' : '<small>' + esc(workBalance(day.balance).replace(' Std.','')) + '</small>') + '</button>').join('') + '</div>';
    } else if (mode === 'week') {
      content = table(['Datum','Beginn','Ende','Pausen','Netto','Soll','Saldo','Status',''],person.days.map((d,i) => [
        esc(daysShort[i] + ' · ' + workDate(d.day)),esc(when(d.start)),esc(when(d.end)),esc(workDuration(d.manualPause + d.automaticPause)),
        esc(workDuration(d.working)),esc(workDuration(d.target)),esc(workBalance(d.balance)),dayBadge(d),btn('Tag öffnen','workDay',d.day,'small'),
      ]),true) + chart(person.days.map((d,i) => ({...d,label:daysShort[i]})),'Arbeitszeit je Tag');
    } else {
      const months = Array.from({length:12},(_,i) => ({label:monthName.format(new Date(Date.UTC(2026,i,1))),
        ...summarizeWork(person.days.filter((d) => Number(d.day.slice(5,7)) === i + 1))}));
      content = chart(months,'Arbeitszeit je Monat') + table(['Monat','Ist','Soll','Saldo','Status'],
        months.map((m) => [esc(m.label),esc(workDuration(m.working)),esc(workDuration(m.target)),
          esc(workBalance(m.balance)),esc(m.partial ? 'Vorläufig' : 'Erfasst')]),true);
    }
    return dateNav + metrics(person.total,mode === 'month' ? monthName.format(new Date(s.from + 'T12:00:00Z')) + ' ' + s.from.slice(0,4) :
      mode === 'year' ? 'Jahr ' + s.from.slice(0,4) : workDate(s.from) + ' – ' + workDate(s.to)) + panel('Kalender',content);
  }
  function correctionCards(result,decisions = false) {
    const items = result.people.flatMap((person) => person.corrections.map((item) => ({...item,name:person.name})));
    return items.length ? '<div class="work-corrections">' + items.map((item) =>
      '<article class="work-item"><header><strong>' + esc(item.name + ' · ' + workDate(item.day)) + '</strong>' +
      badge(workReviewLabels[item.status],item.status === 'approved' ? 'good' : item.status === 'open' ? 'alert' : '') + '</header>' +
      p(workLabels[item.event] + ' · ' + (item.oldAt ? when(item.oldAt) : 'Fehlendes Ereignis') + ' → ' + when(item.proposedAt)) +
      p(item.reason) + p('Beantragt von ' + item.requester + ' · ' + when(item.requestedAt)) +
      (item.decidedAt ? p('Entschieden durch ' + item.reviewer + ' · ' + when(item.decidedAt) + (item.decision ? ' · ' + item.decision : '')) : '') +
      (decisions && item.status === 'open' ? '<details><summary>Antrag bearbeiten</summary>' +
        form('review','Entscheidung speichern',hidden('id',item.id) +
          field('Entscheidung',pick('status',[['approved','Genehmigen'],['rejected','Ablehnen']],'approved')) +
          field('Begründung (bei Ablehnung erforderlich)',input('decision','','maxlength="500"'))) + '</details>' : '') + '</article>').join('') +
      '</div>' : empty('Im Zeitraum sind keine Korrekturanträge vorhanden.');
  }
  function correctionForm(person,d) {
    const event = d.stamps.find((item) => item.id === editStamp);
    return panel('Korrekturantrag',form('correction','Antrag senden',hidden('account',person.id) + hidden('day',d.day) + hidden('stamp',event?.id || '') +
      (event ? p('Bisher: ' + workLabels[event.event] + ' · ' + when(event.at)) :
        field('Fehlendes Ereignis',pick('event',Object.entries(workLabels),'arrive')) + field('Arbeitsort',pick('location',Object.entries(workPlaces),'office'))) +
      field('Beantragter Zeitpunkt (Berlin)',input('proposed',event ? dateInput(event.at) : d.day + 'T08:00','type="datetime-local" required')) +
      '<label class="row"><input type="checkbox" name="second"> Zweites Vorkommen bei der Zeitumstellung</label>' +
      field('Begründung',text('reason'))),'Der bisherige Eintrag bleibt nachvollziehbar.');
  }
  function daily(person) {
    const d = person.days[0], canRequest = d.status !== 'future';
    return panel(workDate(d.day) + ' · ' + person.name,facts(['Beginn',when(d.start)],['Ende',when(d.end)],['Anwesenheit',workDuration(d.gross)],
      ['Netto',workDuration(d.working)],['Manuelle Pause',workDuration(d.manualPause)],['Automatische Pause',workDuration(d.automaticPause)],
      ['Soll',d.target == null ? 'Nicht konfiguriert' : workDuration(d.target)],['Vorläufiger Saldo',workBalance(d.balance)],
      ['Arbeitsorte',d.locations.map((place) => workPlaces[place]).join(', ') || '—']) +
      d.warnings.map((warning) => '<p class="notice">' + esc(warning) + '</p>').join('') +
      row(btn('Zum Kalender','workView','calendar') + (canRequest ? btn('Korrektur beantragen','workRequest','') : '')),'',dayBadge(d)) +
      panel('Arbeitszeitereignisse',timeline(d.stamps) + (canRequest ? '<div class="row">' +
        d.stamps.map((event) => btn(workLabels[event.event] + ' · ' + when(event.at) + ' korrigieren','workRequest',event.id,'small')).join('') + '</div>' : '')) +
      (editStamp !== undefined && canRequest ? correctionForm(person,d) : '') + panel('Korrekturen',correctionCards({people:[person]}));
  }
  function rangeFields(s) {
    return field('Von',date('from',s.from)) + field('Bis',date('to',s.to));
  }
  function team(s,result) {
    const all = result.people, total = summarizeWork(all.flatMap((person) => person.days));
    const open = all.flatMap((person) => person.corrections).filter((item) => item.status === 'open').length;
    const matches = all.filter((person) =>
      person.name.toLocaleLowerCase('de').includes(teamFilter.query.toLocaleLowerCase('de')) &&
      (!teamFilter.status || workStatus(person.live?.last) === teamFilter.status))
      .toSorted((a,b) => teamFilter.sort === 'time' ? b.total.working - a.total.working : a.name.localeCompare(b.name,'de'));
    return panel('Mitarbeitende filtern',form('team','Filter anwenden',
      field('Name',input('query',teamFilter.query,'maxlength="120"')) +
      field('Status',pick('status',[['','Alle'],['working','Eingestempelt'],['paused','In Pause'],['out','Nicht aktiv']],teamFilter.status)) +
      field('Sortierung',pick('sort',[['name','Name'],['time','Nettoarbeitszeit']],teamFilter.sort)) + rangeFields(s))) +
      panel('Team im gewählten Zeitraum',facts(['Netto gesamt',workDuration(total.working)],['Offene / fehlende Tage',total.incomplete],
        ['Offene Anträge',open],['Treffer',matches.length]) + (matches.length
      ? table(['Name','Aktueller Status','Arbeitsbeginn','Arbeitsort','Netto heute','Netto Zeitraum','Soll','Saldo','Tage offen',''],
        matches.map((person) => [esc(person.name),badge(workStatusLabel(person.live?.last)),esc(when(person.live?.start)),
          esc(person.live?.start ? workPlaces[person.live.last.location] : '—'),esc(workDuration(person.today?.working ?? person.days.find((day) => day.day === today())?.working)),esc(workDuration(person.total.working)),
          esc(workDuration(person.total.target)),esc(workBalance(person.total.balance)),String(person.total.incomplete),
          btn('Tagesansicht','workPerson',person.id,'small')]),true)
      : empty('Keine Mitarbeitenden entsprechen dem Filter.'))) +
      (matches.length ? panel('Soll-Ist-Vergleich im Team',chart(matches.map((person) =>
        ({ ...person.total,label:person.name })), 'Arbeitszeit nach Mitarbeitenden')) : '');
  }
  function reports(s,result) {
    lastExport = { s,result };
    const options = admin() ? '<fieldset class="work-people"><legend>Mitarbeitende (leer = alle)</legend>' +
      peopleList().map(([id,name]) => '<label class="row"><input type="checkbox" name="account" value="' +
        esc(id) + '"' + (selected.includes(id) ? ' checked' : '') + '> ' + esc(name) + '</label>').join('') + '</fieldset>' : '';
    const lines = result.people.flatMap((person) => person.days.map((d) => [
      esc(person.name),esc(workDate(d.day)),esc(when(d.start)),esc(when(d.end)),esc(workDuration(d.manualPause)),
      esc(workDuration(d.automaticPause)),esc(workDuration(d.working)),esc(workDuration(d.target)),esc(workBalance(d.balance)),esc(workDayLabels[d.status]),
    ]));
    return '<div class="work-print-hide">' + panel('Zeitraum und Auswahl',row(
      btn('Heute','workReportRange','day') + btn('Diese Woche','workReportRange','week') +
      btn('Dieser Monat','workReportRange','month')) + form('report','Bericht anzeigen',rangeFields(s) + options)) + '</div>' +
      '<div class="work-print-report">' + panel('Arbeitszeitbericht',p(workDate(s.from) + ' – ' + workDate(s.to)) +
        table(['Mitarbeiter/in','Datum','Beginn','Ende','Manuelle Pause','Autom. Pause','Netto','Soll','Saldo','Status'],lines,true) +
        correctionCards(result),'','<div class="work-print-hide">' + row(btn('CSV herunterladen','workExport','','primary') +
          btn('Drucken / PDF','print')) + '</div>') + '</div>';
  }
  function models(data) {
    return panel('Arbeitszeitmodell hinterlegen',form('model','Modell speichern',
      field('Mitarbeiter/in',pick('account',peopleList(),state().user.id)) + field('Wirksam ab',date('validFrom',today())) +
      field('Modellname',input('name','','required maxlength="120"')) + daysShort.map((day,i) =>
        field(day + ' · Soll-Minuten',number('d' + i,'',0,1440,true))).join('') + field('Begründung',text('reason'))),
      'Trage 0 für einen sollfreien Tag ein. Jede Änderung erhält ein neues Wirksamkeitsdatum.') +
      panel('Historische Modelle',table(['Konto','Wirksam ab','Modell','Wochenstunden'],data.models.map((model) => [
        esc(peopleList().find(([id]) => id === model.account)?.[1] || 'Konto'),esc(workDate(model.validFrom)),esc(model.name),
        esc(workDuration(model.minutes.reduce((a,b) => a+b,0) * 60000)),
      ]),true)) +
      panel('Arbeitszeithinweise',form('rules','Hinweise speichern',
        field('Lange Nettoarbeitszeit ab Minuten',number('longMinutes',data.rules.longMinutes ?? '',1)) +
        field('Pausenhinweis ab Anwesenheit in Minuten',number('pauseAfterMinutes',data.rules.pauseAfterMinutes ?? '',1)) +
        field('Minimum manuell erfasste Pause in Minuten',number('minPauseMinutes',data.rules.minPauseMinutes ?? '',1)) +
        field('Begründung',text('reason'))),
        'Leere Grenzen schalten einen Hinweis aus. Hinweise verändern keine erfasste Zeit.') +
      panel('Automatische Pause je Konto',form('autoPause','Pausenplanung speichern',
        field('Mitarbeiter/in',pick('account',peopleList(),state().user.id)) +
        '<label class="row"><input type="checkbox" name="enabled"> Automatische Planung aktivieren</label>' +
        field('Beginn nach Minuten',number('afterMinutes','',1,1440,true)) +
        field('Dauer in Minuten',number('durationMinutes','',1,240,true)) + field('Begründung',text('reason'))),
        'Geplante automatische Pausen werden als solche ausgewiesen.') +
      panel('Aktuelle Pausenplanung',table(['Konto','Automatik','Beginn nach','Dauer'],peopleList().map(([id,name]) => {
        const plan = data.pauses?.[id];
        return [esc(name),plan?.enabled ? 'Aktiv' : 'Aus',plan?.enabled ? String(plan.afterMinutes) + ' Min.' : '—',
          plan?.enabled ? String(plan.durationMinutes) + ' Min.' : '—'];
      }),true));
  }
  function audit(data) {
    const kinds = {model:'Modell',rules:'Hinweisregel',correction:'Korrektur',pause:'Automatische Pause'};
    return panel('Änderungsprotokoll',data.audits.length ? '<div class="work-corrections">' + data.audits.map((entry) =>
      '<article class="work-item"><header><strong>' + esc(kinds[entry.kind]) +
      '</strong><time>' + esc(when(entry.at)) + '</time></header>' + p([entry.target,entry.actor,entry.reason].filter(Boolean).join(' · ')) +
      (entry.correction ? p('Antrag ' + entry.correction) : '') +
      '<details><summary>Vorher und nachher</summary><pre>' + esc(JSON.stringify(entry.oldValue ?? null,null,2) +
      '\n→\n' + JSON.stringify(entry.newValue ?? null,null,2)) + '</pre></details></article>').join('') + '</div>' :
      empty('Es sind noch keine Änderungen protokolliert.'),'Die letzten 250 Änderungen.');
  }
  function workNav() {
    const personal = ['live','calendar','account','history','corrections'];
    const team = admin() ? ['team','reports','models','audit'] : ['reports'];
    return '<nav class="work-navigation" aria-label="Arbeitszeitansichten">' +
      tabs(personal.map((key) => [key,workViewLabels[key]]),'workView',active,'Persönliche Ansichten') +
      tabs(team.map((key) => [key,workViewLabels[key]]),'workView',active,'Weitere Ansichten') + '</nav>';
  }
  function resetOwner() {
    const id = state().user.id;
    if (owner !== id) {
      owner = id; active = 'live'; mode = 'week'; day = undefined; account = '';
      windowRange = undefined; selected = []; editStamp = undefined; lastExport = undefined;
      teamFilter = {query:'',status:'',sort:'name'};
    }
  }
  async function render() {
    resetOwner();
    const token = ++serial, live = active === 'live';
    shell('Arbeitszeit','Stempelzeiten, Kalender und Stundenkonto.',
      '<div class="work-area">' + workNav() + (live ? '<div class="work-live-layout">' + ui.clock() +
      panel('Heute','<div id="work-live-timeline">' + timeline(state().workToday?.day?.stamps || []) + '</div>','',
        btn('Tagesansicht','workDay',today(),'small')) + '</div>' : '') + '<div id="work-area-result" class="work-area-result">' +
      (live ? '' : '<p class="muted" role="status">Arbeitszeiten werden geladen …</p>') + '</div></div>');
    if (live) { ui.startClock(); return; }
    const target = root.querySelector('#work-area-result');
    try {
      const s = scope(), result = ['models','audit'].includes(active) ? await adminData() : await report(s);
      if (!target.isConnected || token !== serial) return;
      const person = result.people?.[0];
      if (active === 'calendar') target.innerHTML = calendar(s,person);
      if (active === 'day') target.innerHTML = daily(person);
      if (active === 'account') target.innerHTML = panel('Abrechnungszeitraum',form('range','Zeitraum anzeigen',rangeFields(s))) +
        metrics(person.total,'Stundenkonto · ' + person.name) + panel('Soll, Ist und Saldo im Zeitverlauf',chart(
          person.days.map((d) => ({...d,label:workDate(d.day).slice(0,5)})),'Tägliche Stunden und Salden'));
      if (active === 'history') target.innerHTML = panel('Zeitraum',form('range','Zeitraum anzeigen',rangeFields(s))) +
        panel('Arbeitszeitverlauf',timeline(person.days.flatMap((d) => d.stamps)));
      if (active === 'corrections') target.innerHTML = panel('Zeitraum',form('range','Zeitraum anzeigen',rangeFields(s)) +
        form('requestDay','Tag öffnen',field('Tag für einen neuen Antrag',date('anchor',day || today())))) +
        panel('Korrekturanträge',correctionCards(result,admin()));
      if (active === 'team') target.innerHTML = team(s,result);
      if (active === 'reports') target.innerHTML = reports(s,result);
      if (active === 'models') target.innerHTML = models(result);
      if (active === 'audit') target.innerHTML = audit(result);
      if (editStamp !== undefined && active === 'day')
        target.querySelector('[data-work-form=correction]')?.scrollIntoView?.({block:'start'});
    } catch (error) {
      if (target.isConnected && token === serial) target.innerHTML = '<p class="error" role="alert">' +
        esc(error.message) + '</p>' + btn('Erneut laden','workReload');
    }
  }
  async function interact(action,value) {
    if (action === 'workView') {
      if (active !== 'day' || value !== 'calendar') account = '';
      active = value; windowRange = undefined; editStamp = undefined;
    } else if (action === 'workMode') mode = value;
    else if (action === 'workDay') { day = value; active = 'day'; editStamp = undefined; }
    else if (action === 'workPerson') { account = value; day = windowRange?.[1] || today(); active = 'day'; editStamp = undefined; }
    else if (action === 'workRequest') editStamp = value;
    else if (action === 'workReportRange') {
      const key = today(), week = weekRange(key);
      windowRange = value === 'day' ? [key,key] : value === 'week' ? [week.days[0],week.days[6]] : workMonth(key);
    }
    else if (action === 'workOffset') {
      const d = day || today(), step = Number(value);
      day = !step ? today() : mode === 'week' ? offsetDay(d,step * 7) : mode === 'month' ? workMonth(d,step)[0] :
        String(Number(d.slice(0,4)) + step).padStart(4,'0') + '-01-01';
    } else if (action === 'workExport') {
      if (!lastExport) return;
      const link = document.createElement('a');
      if (!ui.demo()) link.href = '/api/work/export.csv?' + params(lastExport.s);
      else {
        link.href = URL.createObjectURL(new Blob([workCSV(lastExport.result)],{type:'text/csv;charset=utf-8'}));
        setTimeout(() => URL.revokeObjectURL(link.href),900);
      }
      link.download = 'arbeitszeiten.csv'; link.click(); return;
    }
    return render();
  }
  async function submit(event) {
    const node = event.target, type = node.dataset.workForm;
    if (!type) return;
    event.preventDefault();
    const error = node.querySelector('.error'), button = node.querySelector('[type=submit]');
    if (button.disabled) return;
    const values = new FormData(node), data = Object.fromEntries(values);
    const n = (key) => data[key] === '' ? null : Number(data[key]);
    button.disabled = true; error.textContent = '';
    try {
      if (['anchor','requestDay'].includes(type)) {
        const candidate = data.anchor || data.year + '-01-01';
        workPeriod(candidate,candidate); day = candidate;
        if (type === 'requestDay') { active = 'day'; account = ''; editStamp = ''; }
      } else if (['range','team','report'].includes(type)) {
        workPeriod(data.from,data.to); windowRange = [data.from,data.to];
        if (type === 'team') teamFilter = {query:data.query,status:data.status,sort:data.sort};
        if (type === 'report') selected = values.getAll('account');
      } else {
        if (node.pending) {
          const fresh = ui.demo() ? state() : await ui.api('state');
          if (fresh.user?.id !== owner) throw Error('Bitte wieder mit demselben Konto anmelden.');
        }
        const payloads = {
          correction: () => ({account:data.account,day:data.day,stamp:data.stamp || null,event:data.event,location:data.location,
            proposedAt:workInstant(data.proposed,values.has('second')),reason:data.reason}),
          review: () => {
            if (data.status === 'rejected' && !data.decision.trim()) throw Error('Bitte die Ablehnung begründen.');
            return {id:data.id,status:data.status,decision:data.decision};
          },
          model: () => ({account:data.account,validFrom:data.validFrom,name:data.name,reason:data.reason,minutes:daysShort.map((_,i) => n('d'+i))}),
          rules: () => ({longMinutes:n('longMinutes'),pauseAfterMinutes:n('pauseAfterMinutes'),minPauseMinutes:n('minPauseMinutes'),reason:data.reason}),
          autoPause: () => ({account:data.account,enabled:values.has('enabled'),afterMinutes:n('afterMinutes'),durationMinutes:n('durationMinutes'),reason:data.reason}),
        };
        const names = {correction:'workCorrection',review:'workReview',model:'workModel',rules:'workRules',autoPause:'workAdminPause'};
        const payload = node.pending?.payload || payloads[type]();
        const key = node.pending?.key || crypto.randomUUID();
        try { await ui.save(names[type],payload,key); }
        catch (failure) {
          if (failure.uncertain) {
            node.pending = {payload,key};
            for (const control of node.elements) if (control !== button) control.disabled = true;
            button.textContent = 'Speicherstatus prüfen';
          } else if (node.pending && ![401,403].includes(failure.status)) {
            node.pending = undefined;
            for (const control of node.elements) control.disabled = false;
            button.textContent = 'Erneut speichern';
          }
          throw failure;
        }
        editStamp = undefined;
      }
      await render();
    } catch (failure) { error.textContent = failure.message; }
    finally { button.disabled = false; }
  }
  return { render,interact,submit,
    updateTimeline() {
      const node = root.querySelector('#work-live-timeline');
      if (node) node.innerHTML = timeline(state().workToday?.day?.stamps || []);
    },
    open(view = 'live') { resetOwner(); active = view; account = ''; windowRange = undefined; editStamp = undefined; },
  };
}
