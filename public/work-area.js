import { workLabels, workPlaces, workStatus, workTransition } from './clock.js';
import { activeShiftTotals, calculateWork, summarizeWork, workActivityCSV, workDay, workDayLabels, workInstant, workPeriod, workReviewLabels, workTimeCSV, workYear } from './work-report.js';
import { offsetDay, weekRange } from './week.js';
import { dateInput } from './sample.js';
import { browserWorkPdf } from './work-pdf.js';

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
  return { now, from, to, rules, companyName:source.companyName||'Musterunternehmen GmbH', people: people.map((person) => {
    const events = demoWorkEvents(source,person.id), last = events.at(-1);
    const live = { last, start: workStatus(last) === 'out' ? null : events.findLast((stamp) => stamp.event === 'arrive')?.at };
    if (live.start) live.shift = activeShiftTotals(events.filter((event) => event.at >= live.start),now);
    const models = (source.workModels || []).filter((model) => model.account === person.id);
    const corrections = (source.workCorrections || []).filter((item) => item.account === person.id && item.day >= from && item.day <= to);
    const data = { now, live, models, rules, before: events.findLast((stamp) => Date.parse(stamp.at) < period.limits[0]), stamps: events };
    const result=calculateWork(period,data), activities=(source.workActivities||[]).filter((item)=>item.account===person.id&&item.day>=from&&item.day<=to&&!item.deletedAt)
      .map((item)=>{const job=(source.workOrders||[]).find((candidate)=>candidate.id===item.job);
        return {...item,jobNumber:job?.number||'',jobLabel:job?job.number+' · '+job.name:'Sonstige Tätigkeit'};});
    const dayMap=Map.groupBy(activities,(item)=>item.day);
    for(const item of result.days){
      item.activities=dayMap.get(item.day)||[];item.assignedMinutes=item.activities.reduce((sum,x)=>sum+x.minutes,0);
      item.availableMinutes=Math.floor(item.working/60000)-item.assignedMinutes;item.overAssignedMinutes=Math.max(0,-item.availableMinutes);
      item.unassignedMinutes=Math.max(0,item.availableMinutes);
      item.periodLocked=(source.workPeriods||[]).some((lock)=>lock.account===person.id&&lock.period===item.day.slice(0,7)&&lock.locked);
    }
    return { id:person.id,name:person.name,disabled:person.disabled,live,models,corrections,activities,
      locks:(source.workPeriods||[]).filter((lock)=>lock.account===person.id),...result,
      total:{...result.total,assignedMinutes:activities.reduce((sum,x)=>sum+x.minutes,0),
        availableMinutes:result.days.reduce((sum,x)=>sum+Math.max(0,x.availableMinutes),0),
        overAssignedMinutes:result.days.reduce((sum,x)=>sum+x.overAssignedMinutes,0)}};
  }) };
}
export function demoWorkToday(source) {
  const key = workDay(Date.now()), report = demoWorkReport(source,key,key,[],false);
  const person = report.people[0];
  return { now:report.now,day:person.days[0],live:person.live,dayEnd:workPeriod(key,key).limits[1] };
}
export function demoWorkChange(source, action, payload) {
  const actor = source.user;
  if (!['workCorrection','workActivity','workActivityDelete'].includes(action) && actor.role !== 'admin') throw Error('Diese Funktion ist dem Büro vorbehalten.');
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
    const rules = { ...source.workRules,longMinutes,pauseAfterMinutes,minPauseMinutes,
      regularMinutes:payload.regularMinutes??source.workRules?.regularMinutes??480,
      maximumMinutes:payload.maximumMinutes??source.workRules?.maximumMinutes??600,
      pauseOverSixMinutes:payload.pauseOverSixMinutes??source.workRules?.pauseOverSixMinutes??30,
      pauseOverNineMinutes:payload.pauseOverNineMinutes??source.workRules?.pauseOverNineMinutes??45,
      pauseSegmentMinutes:payload.pauseSegmentMinutes??source.workRules?.pauseSegmentMinutes??15,
      continuousWorkMinutes:payload.continuousWorkMinutes??source.workRules?.continuousWorkMinutes??360,
      restMinutes:payload.restMinutes??source.workRules?.restMinutes??660 };
    audit = {kind:'rules',oldValue:source.workRules,newValue:rules,reason};
    source.workRules = rules;
  } else if (action === 'workAdminPause') {
    const old = source.pauseSettings?.[payload.account];
    const next = {enabled:payload.enabled,afterMinutes:payload.afterMinutes,durationMinutes:payload.durationMinutes};
    (source.pauseSettings ||= {})[payload.account] = next;
    if (!next.enabled && source.pausePlans?.[payload.account]?.phase === 'waiting') delete source.pausePlans[payload.account];
    audit = {kind:'pause',account:payload.account,oldValue:old,newValue:next,reason:payload.reason};
  } else if(action==='workActivity'){
    const account=payload.account||actor.id;
    if(account!==actor.id&&actor.role!=='admin')throw Error('Nur eigene Tätigkeiten dürfen bearbeitet werden.');
    const day=payload.day,period=workPeriod(day,day),now=new Date();
    if(day>workDay(now))throw Error('Zukünftige Arbeitszeit kann nicht dokumentiert werden.');
    const activities=source.workActivities||[],old=payload.id?activities.find((x)=>x.id===payload.id&&!x.deletedAt):null,oldSnapshot=old?{...old}:null;
    if(payload.id&&(!old||old.account!==account))throw Error('Tätigkeit nicht gefunden oder nicht berechtigt.');
    const locked=(source.workPeriods||[]).some((x)=>x.account===account&&x.period===day.slice(0,7)&&x.locked)||
      old&&(source.workPeriods||[]).some((x)=>x.account===account&&x.period===old.day.slice(0,7)&&x.locked);
    if(locked)throw Error('Der Berichtszeitraum ist abgeschlossen und gesperrt.');
    const job=payload.job==='__other__'||!payload.job?null:payload.job;
    if(!job&&!source.workSettings?.allowOther)throw Error('Die Kategorie „Sonstige Tätigkeit“ ist nicht freigegeben.');
    if(job){
      const order=(source.workOrders||[]).find((x)=>x.id===job);
      if(!order)throw Error('Arbeitsauftrag nicht gefunden.');
      if(!old||old.job!==job){
        if(!['open','in_progress'].includes(order.status))throw Error('Der Arbeitsauftrag ist geschlossen.');
        if(actor.role!=='admin'&&!order.generalVisible&&!(order.accounts||[]).includes(account))throw Error('Dieser Arbeitsauftrag ist deinem Konto nicht zugewiesen.');
      }
    }
    const minutes=payload.minutes;
    if(!Number.isInteger(minutes)||minutes<1||minutes>1440)throw Error('Zeitaufwand muss eine ganze Minutenzahl größer als null sein.');
    const actual=demoWorkReport(source,day,day,[account],false).people[0]?.days[0]?.working||0;
    const other=activities.filter((x)=>x.account===account&&x.day===day&&!x.deletedAt&&x.id!==old?.id).reduce((n,x)=>n+x.minutes,0);
    if(other>Math.floor(actual/60000))throw Error('Bestehende Tätigkeiten überschreiten die bestätigte Arbeitszeit.');
    if(minutes>Math.floor(actual/60000)-other)throw Error(`Für diesen Tag sind noch ${Math.max(0,Math.floor(actual/60000)-other)} Minuten tatsächlich erfasste Arbeitszeit verfügbar.`);
    const next={id:old?.id||crypto.randomUUID(),account,day,job,description:String(payload.description||'').trim(),minutes,
      createdAt:old?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
    if(!next.description||next.description.length>1000)throw Error('Tätigkeitsbeschreibung prüfen.');
    if(old)Object.assign(old,next);else activities.push(next);
    source.workActivities=activities;
    audit={kind:'activity',account,oldValue:oldSnapshot,newValue:next,reason:old?'Tätigkeit bearbeitet':'Tätigkeit erstellt'};
  } else if(action==='workActivityDelete'){
    const item=(source.workActivities||[]).find((x)=>x.id===payload.id&&!x.deletedAt);
    if(!item||item.account!==actor.id&&actor.role!=='admin')throw Error('Tätigkeit nicht gefunden oder nicht berechtigt.');
    if((source.workPeriods||[]).some((x)=>x.account===item.account&&x.period===item.day.slice(0,7)&&x.locked))throw Error('Der Berichtszeitraum ist abgeschlossen und gesperrt.');
    item.deletedAt=new Date().toISOString();item.updatedAt=item.deletedAt;
    audit={kind:'activity',account:item.account,oldValue:{...item,deletedAt:null},newValue:{deleted:true},reason:payload.reason||'Tätigkeit entfernt'};
  } else if(action==='workOrder'){
    const orders=source.workOrders||(source.workOrders=[]),old=payload.id?orders.find((x)=>x.id===payload.id):null;
    if(payload.id&&!old)throw Error('Arbeitsauftrag nicht gefunden.');
    const next={id:old?.id||crypto.randomUUID(),number:String(payload.number||'').trim(),name:String(payload.name||'').trim(),
      description:String(payload.description||'').trim(),location:String(payload.location||'').trim()||null,
      status:payload.status||'open',plannedMinutes:payload.plannedMinutes??null,generalVisible:payload.generalVisible===true,
      accounts:[...new Set(payload.accounts||[])],createdAt:old?.createdAt||new Date().toISOString(),createdBy:old?.createdBy||actor.id};
    if(!next.number||!next.name||!['open','in_progress','completed','archived'].includes(next.status))throw Error('Auftragsdaten prüfen.');
    if(old)Object.assign(old,next);else orders.push(next);
    const tripJob=source.jobs?.find((x)=>x.id===next.id);if(tripJob)Object.assign(tripJob,{number:next.number,name:next.name});
    audit={kind:'job',oldValue:old?{...old}:null,newValue:next,reason:payload.reason||'Arbeitsauftrag gespeichert'};
  } else if(action==='workOtherSetting'){
    const old=source.workSettings||{allowOther:false};source.workSettings={allowOther:payload.enabled===true};
    audit={kind:'other_activity',oldValue:old,newValue:source.workSettings,reason:payload.reason};
  } else if(action==='workPeriod'){
    const locks=source.workPeriods||(source.workPeriods=[]),period=payload.period;
    let item=locks.find((x)=>x.account===payload.account&&x.period===period);
    if(item?.locked===payload.locked)throw Error(payload.locked?'Der Zeitraum ist bereits gesperrt.':'Der Zeitraum ist bereits geöffnet.');
    const old=item?{...item}:{locked:false};
    if(!item){item={account:payload.account,period,locked:false};locks.push(item);}
    Object.assign(item,{locked:payload.locked===true,reason:payload.reason,updatedAt:new Date().toISOString()});
    audit={kind:'period',account:payload.account,oldValue:old,newValue:{...item},reason:payload.reason};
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
  live:'Meine Arbeitszeit',calendar:'Kalender',orders:'Arbeitsaufträge',account:'Stundenkonto',history:'Verlauf',corrections:'Korrekturen',
  team:'Mitarbeiter',reports:'Berichte',models:'Modelle & Regeln',audit:'Protokoll',day:'Tagesansicht',
};

export function createWorkArea(ui) {
  const { root,shell,panel,p,row,btn,field,input,table,esc,when,badge } = ui;
  let active = 'live', mode = 'week', day, account = '', owner, windowRange, selected = [], serial = 0, lastExport, editStamp, activityEdit, orderEdit;
  let teamFilter = { query:'',status:'',sort:'name' }, orderFilter={query:'',status:''};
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
  const ordersData = () => {
    if(!ui.demo())return ui.api('work/orders');
    const current=state(),totals=new Map();
    for(const item of current.workActivities||[])
      if(!item.deletedAt&&item.job)totals.set(item.job,(totals.get(item.job)||0)+item.minutes);
    return {jobs:(current.workOrders||[]).map((job)=>({...job,assignedMinutes:totals.get(job.id)||0})),
      activities:current.workActivities||[],otherActivities:current.workSettings?.allowOther||false,today:today()};
  };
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
    const month=workMonth(s.from),fullMonth=month[0]===s.from&&month[1]===s.to;
    const reports=result.people.map((person)=>{
      const tableRows=person.days.map((d)=>[
        esc(workDate(d.day)),esc(new Intl.DateTimeFormat('de-DE',{weekday:'short',timeZone:'UTC'}).format(new Date(d.day+'T12:00:00Z'))),
        esc(when(d.start)),esc(when(d.end)),esc(workDuration(d.manualPause)),esc(workDuration(d.working)),
        esc(workDuration(d.target)),esc(workBalance(d.balance)),esc(workDuration(d.assignedMinutes*60000)),
        esc(workDuration(d.unassignedMinutes*60000)),esc(d.overAssignedMinutes?'Überzuordnung '+d.overAssignedMinutes+' Min.':workDayLabels[d.status]),
      ]);
      const mobile=person.days.map((d)=>'<article class="work-item"><header><strong>'+esc(workDate(d.day)+' · '+
        new Intl.DateTimeFormat('de-DE',{weekday:'long',timeZone:'UTC'}).format(new Date(d.day+'T12:00:00Z')))+
        '</strong>'+badge(d.overAssignedMinutes?'Überzugeordnet':workDayLabels[d.status],d.overAssignedMinutes?'alert':'')+'</header>'+facts(
          ['Beginn',when(d.start)],['Ende',when(d.end)],['Tatsächliche Pause',workDuration(d.manualPause)],['Nettoarbeitszeit',workDuration(d.working)],
          ['Soll',workDuration(d.target)],['Vorläufiger Saldo',workBalance(d.balance)],['Zugeordnet',activityMinutes(d.assignedMinutes||0)],
          ['Noch verfügbar',activityMinutes(Math.max(0,d.unassignedMinutes||0))])+ (d.automaticPause?p('Historisch automatisch geplante Pause (unverändert bis zur Umstellung): '+workDuration(d.automaticPause)):'')+
          (d.activities?.length?'<ul>'+d.activities.map((a)=>'<li>'+esc((a.jobLabel||'Sonstige Tätigkeit')+' · '+activityMinutes(a.minutes))+'</li>').join('')+'</ul>':'')+
          d.warnings.map((warning)=>'<p class="notice">'+esc(warning)+'</p>').join('')+'</article>').join('');
      const activityCards=person.activities?.length?'<div class="work-corrections">'+person.activities.map((item)=>'<article class="work-item"><header><strong>'+esc(workDate(item.day)+' · '+(item.jobLabel||'Sonstige Tätigkeit'))+'</strong><strong>'+esc(activityMinutes(item.minutes))+'</strong></header><p>'+esc(item.description)+'</p></article>').join('')+'</div>':empty('Für diesen Zeitraum sind keine Tätigkeiten dokumentiert.');
      const lock=person.locks?.find((x)=>x.period===s.from.slice(0,7)&&x.locked),open=person.corrections.filter((x)=>x.status==='open').length;
      const lockForm=form('period',lock?'Berichtsmonat erneut öffnen':'Berichtsmonat abschließen',hidden('account',person.id)+hidden('period',s.from.slice(0,7))+hidden('locked',String(!lock))+
        field('Begründung',input('reason','','maxlength="500" required')));
      const closure=admin()&&fullMonth?panel('Monatsabschluss · '+person.name,
        facts(['Unvollständige Arbeitstage',person.total.incomplete],['Offene Korrekturanträge',open],
          ['Überzugeordnete Minuten',person.total.overAssignedMinutes||0],
          ['Nicht zugeordnete Arbeitszeit',activityMinutes(person.total.availableMinutes||0)],
          ['Vorläufiger Stundensaldo',workBalance(person.total.balance)])+
        p('Nicht zugeordnete Arbeitszeit ist für sich kein Fehler. Der Abschluss sperrt Änderungen, bestätigt aber keine fehlende Arbeit.')+lockForm,
        lock?'Gesperrt: '+(lock.lockReason||''):'Vorläufige Übersicht vor dem Abschluss.') : '';      return '<section class="work-report-person"><h2>'+esc(person.name)+'</h2>'+panel('Arbeitszeitnachweis · automatisch erfasst',
        '<div class="work-report-desktop">'+table(['Datum','Tag','Beginn','Ende','Pause','Netto','Soll','Saldo','Zugeordnet','Verfügbar','Status'],tableRows,true)+'</div>'+ 
        '<div class="work-report-mobile">'+mobile+'</div>'+facts(['Nettoarbeitszeit gesamt',workDuration(person.total.working)],['Tatsächlich erfasste Pausen',workDuration(person.total.manualPause)],
          ['Zugeordnete Tätigkeiten',activityMinutes(person.total.assignedMinutes||0)],['Nicht zugeordnete Arbeitszeit',activityMinutes(person.total.availableMinutes||0)],
          ['Überzuordnung',activityMinutes(person.total.overAssignedMinutes||0)],['Vorläufiger Stundensaldo',workBalance(person.total.balance)])+
          '<p>Arbeitszeit wird ausschließlich aus den bestätigten Arbeitszeitereignissen berechnet. Der Stundensaldo ist vorläufig; Feiertage, Abwesenheiten und Überträge fehlen.</p>')+
        panel('Tätigkeitsnachweis · manuell dokumentiert',activityCards)+correctionCards({people:[person]})+
        (closure?'<div class="work-print-hide">'+closure+'</div>':'')+'</section>';
    }).join('');
    const historicalNotice=result.rules.automaticPauseCutover?p('Automatische Pausenplanung ist seit '+when(result.rules.automaticPauseCutover)+' eine Erinnerung. Historische automatische Pauseinträge bleiben in alten Berichten unverändert erhalten und sind als geplante Alt-Einträge gekennzeichnet.'):
      p('Automatische Pausenplanung erzeugt keine tatsächliche Pause. Nur bestätigte Pausenereignisse werden als Pause gewertet.');
    return '<div class="work-print-hide">'+panel('Monatsauswahl und Berichte',row(
      btn('‹ Vormonat','workReportRange','previous')+btn('Aktueller Monat','workReportRange','month')+btn('Nächster Monat ›','workReportRange','next'))+
      form('report','Bericht anzeigen',rangeFields(s)+options))+panel('Export und Druck',row(
        btn('Arbeitszeit als PDF','workPdf','time','primary')+btn('Tätigkeiten als PDF','workPdf','activity')+btn('Kombinierten PDF-Bericht','workPdf','combined')+
        btn('Arbeitszeit als CSV','workExport','time')+btn('Tätigkeiten als CSV','workExport','activity')+btn('Drucken','print')))+historicalNotice+'</div>'+
      '<div class="work-print-report">'+reports+'</div>';
  }
  const orderStatusNames={open:'Offen',in_progress:'In Bearbeitung',completed:'Abgeschlossen',archived:'Archiviert'};
  const activityMinutes=(minutes)=>Math.floor(minutes/60)+' Std. '+String(minutes%60).padStart(2,'0')+' Min.';
  function activityEntry(data,selectedDay,item=null){
    const choices=(data.jobs||[]).filter((job)=>['open','in_progress'].includes(job.status)||job.id===item?.job)
      .map((job)=>[job.id,job.number+' · '+job.name]);
    if(data.otherActivities)choices.push(['__other__','Sonstige Tätigkeit']);
    const duration=item?.minutes||0,hours=Math.floor(duration/60),minutes=duration%60;
    return panel(item?'Tätigkeit bearbeiten':'Tätigkeit hinzufügen',form('activity',item?'Änderung speichern':'Tätigkeit speichern',
      hidden('id',item?.id||'')+field('Arbeitstag',date('day',item?.day||selectedDay))+
      field('Arbeitsauftrag',pick('job',choices,item?.job||choices[0]?.[0]||''))+
      field('Tätigkeit','<textarea name="description" rows="3" maxlength="1000" required>'+esc(item?.description||'')+'</textarea>')+
      '<div class="work-duration-input">'+field('Stunden',number('hours',hours,0,24,true))+field('Minuten',number('minutes',minutes,0,59,true))+'</div>'+
      '<p class="muted">Es wird ausschließlich bereits bestätigte Nettoarbeitszeit zugeordnet. Zeitstempel und Pausen bleiben unverändert.</p>'+
      (item?'<button type="button" data-act="workCancelEdit">Abbrechen</button>':'')),
      'Zeiterfassung und Tätigkeitszuordnung werden getrennt gespeichert.');
  }
  function orderCard(job,people=[],isAdmin=false){
    const assignment=job.accounts?.map((id)=>people.find((x)=>x.id===id)?.name).filter(Boolean).join(', ')||'Keine Einzelzuweisung';
    return '<article class="work-item"><header><strong>'+esc(job.number+' · '+job.name)+'</strong>'+badge(orderStatusNames[job.status]||job.status,job.status==='in_progress'?'good':'')+'</header>'+
      (job.description?p(job.description):'')+facts(['Arbeitsort',job.location||'—'],['Zuweisung',isAdmin?assignment:job.generalVisible?'Allgemein freigegeben':'Dir zugewiesen'],
        ['Planwert',job.plannedMinutes?activityMinutes(job.plannedMinutes):'Nicht festgelegt'],['Dokumentiert',activityMinutes(job.assignedMinutes||0)])+
      (isAdmin?row(btn('Bearbeiten','workOrderEdit',job.id,'small')+(job.status!=='archived'?btn('Archivieren','workOrderArchive',job.id,'small'):'')):'')+'</article>';
  }
  function orderManager(data){
    const people=(state().users||[]).filter((person)=>person.role==='employee');
    const job=orderEdit?data.jobs.find((item)=>item.id===orderEdit):null;
    const jobForm=panel(job?'Arbeitsauftrag bearbeiten':'Arbeitsauftrag erstellen',form('order',job?'Änderungen speichern':'Arbeitsauftrag erstellen',
      hidden('id',job?.id||'')+field('Auftragsnummer',input('number',job?.number||'','maxlength="40" required'))+
      field('Name',input('name',job?.name||'','maxlength="160" required'))+
      field('Beschreibung','<textarea name="description" rows="2" maxlength="1000">'+esc(job?.description||'')+'</textarea>')+
      field('Arbeitsort',input('location',job?.location||'','maxlength="200"'))+
      field('Status',pick('status',Object.entries(orderStatusNames),job?.status||'open'))+
      field('Geplanter Zeitaufwand in Minuten',number('plannedMinutes',job?.plannedMinutes??'',1,1000000))+
      '<fieldset class="work-people"><legend>Zugewiesene Mitarbeitende</legend>'+people.map((person)=>'<label class="row"><input type="checkbox" name="account" value="'+esc(person.id)+'"'+(job?.accounts?.includes(person.id)?' checked':'')+'> '+esc(person.name)+'</label>').join('')+'</fieldset>'+
      '<label class="row"><input type="checkbox" name="generalVisible"'+(job?.generalVisible?' checked':'')+'> Für alle Mitarbeitenden freigeben</label>'+
      (job?'<button type="button" data-act="workCancelEdit">Bearbeitung abbrechen</button>':'')),
      'Der geplante Zeitaufwand ist ein Planwert und verändert keine erfassten Arbeitszeiten.');
    const visible=data.jobs.filter((item)=>(!orderFilter.status||item.status===orderFilter.status)&&
      (item.number+' '+item.name+' '+(item.location||'')).toLocaleLowerCase('de').includes(orderFilter.query.toLocaleLowerCase('de')));
    const filter=panel('Arbeitsaufträge filtern',form('orderFilter','Filter anwenden',
      field('Auftragsnummer, Name oder Arbeitsort',input('query',orderFilter.query,'maxlength="120"'))+
      field('Status',pick('status',[['','Alle Status'],...Object.entries(orderStatusNames)],orderFilter.status))));
    const settings=panel('Freigabe für sonstige Tätigkeiten',form('otherSetting','Einstellung speichern',
      '<label class="row"><input type="checkbox" name="enabled"'+(data.otherActivities?' checked':'')+'> Kategorie „Sonstige Tätigkeit“ freigeben</label>'+field('Begründung',input('reason','','maxlength="500" required'))),
      'Die Freigabe ermöglicht allgemeine Tätigkeiten ohne Einzelauftrag.');
    return jobForm+filter+panel('Arbeitsaufträge',visible.length?'<div class="work-corrections">'+visible.map((item)=>orderCard(item,people,true)).join('')+'</div>':empty('Keine Arbeitsaufträge entsprechen dem Filter.'))+settings;
  }
  function ordersView(data,person,selectedDay){
    const d=person?.days.find((entry)=>entry.day===selectedDay),actual=d?.working||0,assigned=d?.assignedMinutes||0,available=d?.availableMinutes||0;
    const locked=d?.periodLocked===true,percentage=actual?Math.min(100,Math.max(0,assigned/Math.floor(actual/60000)*100)):0;
    const conflict=d?.overAssignedMinutes>0;
    const summary=panel('Zeitzuordnung · '+workDate(selectedDay),facts(
      ['🔒 Tatsächlich erfasste Nettoarbeitszeit',workDuration(actual)],['Zugeordnet',activityMinutes(assigned)],
      [conflict?'Überzuordnung':'Noch verfügbar',activityMinutes(Math.abs(available))],['Dokumentierte Tätigkeiten',d?.activities?.length||0])+
      '<div class="work-progress"><progress max="100" value="'+percentage+'" aria-label="Zeitzuordnung '+Math.round(percentage)+' Prozent"></progress><span>'+Math.round(percentage)+' % zugeordnet</span></div>'+
      (locked?p('Der Berichtszeitraum ist abgeschlossen und gesperrt. Tätigkeiten sind schreibgeschützt.'):'')+
      (conflict?'<p class="error" role="alert">Tätigkeitszeiten überschreiten die tatsächliche Arbeitszeit um '+esc(activityMinutes(d.overAssignedMinutes))+'. Weitere Zuordnungen sind gesperrt. Bitte eine Tätigkeit korrigieren.</p>':'')+
      (d?.warnings||[]).map((warning)=>'<p class="notice">'+esc(warning)+'</p>').join(''));
    const activities=d?.activities||[];
    const list=panel('Dokumentierte Tätigkeiten',activities.length?'<div class="work-corrections">'+activities.map((item)=>
      '<article class="work-item"><header><strong>'+esc(item.jobLabel||'Sonstige Tätigkeit')+'</strong><strong>'+esc(activityMinutes(item.minutes))+'</strong></header><p>'+esc(item.description)+'</p>'+
      (!locked?row(btn('Bearbeiten','workActivityEdit',item.id,'small')+btn('Entfernen','workActivityDelete',item.id,'small')):'')+'</article>').join('')+'</div>':empty('Für diesen Arbeitstag ist noch keine Tätigkeit dokumentiert.'),
      locked?'Abgeschlossene Zeiträume können nur nach administrativem erneuten Öffnen geändert werden.':'Die Summe bleibt auf die serverseitig bestätigte Nettoarbeitszeit begrenzt.');
    const assignedJobs=data.jobs.filter((job)=>['open','in_progress'].includes(job.status));
    const personalOrders=panel('Meine Arbeitsaufträge',assignedJobs.length?'<div class="work-corrections">'+assignedJobs.map((job)=>orderCard(job,state().users||[],false)).join('')+'</div>':empty('Dir sind aktuell keine offenen Arbeitsaufträge zugewiesen.'));
    return '<div class="work-order-layout">'+(admin()?orderManager(data):'')+
      panel('Arbeitstag auswählen',form('orderDay','Arbeitstag anzeigen',field('Arbeitstag',date('day',selectedDay))))+personalOrders+summary+
      (!locked?activityEntry(data,selectedDay,activityEdit?activities.find((item)=>item.id===activityEdit):null):'')+list+'</div>';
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
        field('Reguläre werktägliche Arbeitszeit in Minuten',number('regularMinutes',data.rules.regularMinutes??480,1,1440,true))+
        field('Tägliche Höchstarbeitszeit in Minuten',number('maximumMinutes',data.rules.maximumMinutes??600,1,1440,true))+
        field('Ruhepause bei mehr als sechs Stunden (Minuten)',number('pauseOverSixMinutes',data.rules.pauseOverSixMinutes??30,0,1440,true))+
        field('Ruhepause bei mehr als neun Stunden (Minuten)',number('pauseOverNineMinutes',data.rules.pauseOverNineMinutes??45,0,1440,true))+
        field('Mindestdauer eines anrechenbaren Abschnitts',number('pauseSegmentMinutes',data.rules.pauseSegmentMinutes??15,1,240,true))+
        field('Maximale ununterbrochene Arbeit (Minuten)',number('continuousWorkMinutes',data.rules.continuousWorkMinutes??360,1,1440,true))+
        field('Ruhezeit zwischen Einsätzen (Minuten)',number('restMinutes',data.rules.restMinutes??660,1,1440,true))+
        field('Begründung',text('reason'))),
        'Standardhinweise für volljährige Beschäftigte nach ArbZG §§ 3–5. Betriebliche Abweichungen und Ausgleichszeiträume rechtlich prüfen. Hinweise verändern keine erfasste Zeit.') +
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
    const kinds = {model:'Modell',rules:'Hinweisregel',correction:'Korrektur',pause:'Pausenplanung',job:'Arbeitsauftrag',assignment:'Zuweisung',
      activity:'Tätigkeit',period:'Berichtszeitraum',other_activity:'Sonstige Tätigkeit'};
    return panel('Änderungsprotokoll',data.audits.length ? '<div class="work-corrections">' + data.audits.map((entry) =>
      '<article class="work-item"><header><strong>' + esc(kinds[entry.kind]) +
      '</strong><time>' + esc(when(entry.at)) + '</time></header>' + p([entry.target,entry.actor,entry.reason].filter(Boolean).join(' · ')) +
      (entry.correction ? p('Antrag ' + entry.correction) : '') +
      '<details><summary>Vorher und nachher</summary><pre>' + esc(JSON.stringify(entry.oldValue ?? null,null,2) +
      '\n→\n' + JSON.stringify(entry.newValue ?? null,null,2)) + '</pre></details></article>').join('') + '</div>' :
      empty('Es sind noch keine Änderungen protokolliert.'),'Die letzten 250 Änderungen.');
  }
  function workNav() {
    const personal = ['live','calendar','orders','account','history','corrections'];
    const team = admin() ? ['team','reports','models','audit'] : ['reports'];
    return '<nav class="work-navigation" aria-label="Arbeitszeitansichten">' +
      tabs(personal.map((key) => [key,workViewLabels[key]]),'workView',active,'Persönliche Ansichten') +
      tabs(team.map((key) => [key,workViewLabels[key]]),'workView',active,'Weitere Ansichten') + '</nav>';
  }
  function resetOwner() {
    const id = state().user.id;
    if (owner !== id) {
      owner = id; active = 'live'; mode = 'week'; day = undefined; account = '';
      windowRange = undefined; selected = []; editStamp = undefined; lastExport = undefined;activityEdit=undefined;orderEdit=undefined;
      teamFilter = {query:'',status:'',sort:'name'};orderFilter={query:'',status:''};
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
      const s = scope();
      if(active==='orders'){
        const selectedDay=day||today();
        const [data,dayReport]=await Promise.all([ordersData(),report({from:selectedDay,to:selectedDay,team:false,ids:[]})]);
        if(!target.isConnected||token!==serial)return;
        target.innerHTML=ordersView(data,dayReport.people?.[0],selectedDay);
        return;
      }
      const result = ['models','audit'].includes(active) ? await adminData() : await report(s);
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
      const key = today(), week = weekRange(key),current=windowRange?.[0]||day||key;
      windowRange = value === 'day' ? [key,key] : value === 'week' ? [week.days[0],week.days[6]] :
        value==='previous'?workMonth(current,-1):value==='next'?workMonth(current,1):workMonth(key);
    }
    else if (action === 'workOffset') {
      const d = day || today(), step = Number(value);
      day = !step ? today() : mode === 'week' ? offsetDay(d,step * 7) : mode === 'month' ? workMonth(d,step)[0] :
        String(Number(d.slice(0,4)) + step).padStart(4,'0') + '-01-01';
    } else if(action==='workActivityEdit')activityEdit=value;
    else if(action==='workCancelEdit'){activityEdit=undefined;orderEdit=undefined;}
    else if(action==='workOrderEdit')orderEdit=value;
    else if(action==='workOrderArchive'){
      const order=(await ordersData()).jobs.find((item)=>item.id===value);
      if(!order)return;
      await ui.save('workOrder',{...order,status:'archived',accounts:order.accounts||[],reason:'Arbeitsauftrag archiviert'},crypto.randomUUID());
      orderEdit=undefined;
    } else if(action==='workActivityDelete'){
      if(!confirm('Diese Tätigkeit entfernen? Die Änderung wird protokolliert.'))return;
      await ui.save('workActivityDelete',{id:value,reason:'Tätigkeit entfernt'},crypto.randomUUID());
      activityEdit=undefined;
    } else if (action === 'workExport') {
      if (!lastExport) return;
      const link = document.createElement('a');
      const kind=value||'time';
      if (!ui.demo()) link.href = (kind==='activity'?'/api/work/activities.csv?':'/api/work/time.csv?') + params(lastExport.s);
      else {
        const content=kind==='activity'?workActivityCSV(lastExport.result):workTimeCSV(lastExport.result);
        link.href = URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
      }
      link.download = kind==='activity'?'Taetigkeitsnachweis.csv':'Arbeitszeitnachweis.csv';link.click();
      if(ui.demo())setTimeout(()=>URL.revokeObjectURL(link.href),900);return;
    } else if(action==='workPdf'){
      if(!lastExport)return;
      const kind=['time','activity','combined'].includes(value)?value:'combined',link=document.createElement('a');
      if(ui.demo()){
        const blob=await browserWorkPdf(lastExport.result,kind);link.href=URL.createObjectURL(blob);link.download='Beispielbericht_'+kind+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);return;
      }
      link.href='/api/work/report.pdf?'+params(lastExport.s)+'&kind='+encodeURIComponent(kind);
      link.download='Arbeitszeitbericht.pdf';link.click();return;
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
      } else if(type==='orderDay'){
        workPeriod(data.day,data.day);day=data.day;
      } else if(type==='orderFilter'){
        orderFilter={query:data.query||'',status:data.status||''};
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
          rules: () => ({longMinutes:n('longMinutes'),pauseAfterMinutes:n('pauseAfterMinutes'),minPauseMinutes:n('minPauseMinutes'),
            regularMinutes:n('regularMinutes'),maximumMinutes:n('maximumMinutes'),pauseOverSixMinutes:n('pauseOverSixMinutes'),
            pauseOverNineMinutes:n('pauseOverNineMinutes'),pauseSegmentMinutes:n('pauseSegmentMinutes'),
            continuousWorkMinutes:n('continuousWorkMinutes'),restMinutes:n('restMinutes'),reason:data.reason}),
          autoPause: () => ({account:data.account,enabled:values.has('enabled'),afterMinutes:n('afterMinutes'),durationMinutes:n('durationMinutes'),reason:data.reason}),
          activity: () => ({id:data.id||undefined,day:data.day,job:data.job==='__other__'?null:data.job,
            description:data.description,minutes:n('hours')*60+n('minutes')}),
          order: () => ({id:data.id||undefined,number:data.number,name:data.name,description:data.description,
            location:data.location,status:data.status,plannedMinutes:n('plannedMinutes'),generalVisible:values.has('generalVisible'),
            accounts:values.getAll('account'),reason:data.reason||'Arbeitsauftrag gespeichert'}),
          otherSetting: () => ({enabled:values.has('enabled'),reason:data.reason}),
          period: () => ({account:data.account,period:data.period,locked:data.locked==='true',reason:data.reason}),
        };
        const names = {correction:'workCorrection',review:'workReview',model:'workModel',rules:'workRules',autoPause:'workAdminPause',
          activity:'workActivity',order:'workOrder',otherSetting:'workOtherSetting',period:'workPeriod'};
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
        if(type==='activity'){day=data.day;activityEdit=undefined;}
        if(type==='order')orderEdit=undefined;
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
    open(view = 'live',initialDay,initialState={}) {
      resetOwner(); active = view; account = ''; windowRange = undefined; editStamp = undefined;
      if(initialDay)day=workPeriod(initialDay,initialDay).from;
      orderEdit=initialState.order||undefined;activityEdit=initialState.activity||undefined;
    },
  };
}
