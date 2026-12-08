import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWork, projectWorkLive, summarizeWork, workActivityCSV, workCSV, workInstant, workPeriod, workTimeCSV, workYear } from '../public/work-report.js';
const hour = 3600000;
const stamp = (event,at,location='office',automatic=false) => ({event,at,location,automatic});
const data = (stamps,now,extra={}) => ({stamps,now,before:null,models:[],...extra});
test('Mehrere manuelle und geplante Pausen bleiben getrennt; Ortswechsel und laufende Pause', () => {
  const range = workPeriod('2026-06-01','2026-06-01');
  const events = [
    stamp('arrive','2026-06-01T06:00:00Z'),
    stamp('pause','2026-06-01T08:00:00Z'),
    stamp('resume','2026-06-01T08:15:00Z'),
    stamp('location','2026-06-01T09:00:00Z','field'),
    stamp('pause','2026-06-01T10:00:00Z','field',true),
  ];
  const [day] = calculateWork(range,data(events,'2026-06-01T10:30:00Z',{
    live:{last:events.at(-1),start:events[0].at},
  })).days;
  assert.equal(day.working,3.75*hour);
  assert.equal(day.gross,4.5*hour);
  assert.equal(day.manualPause,0.25*hour);
  assert.equal(day.automaticPause,0.5*hour);
  assert.equal(day.status,'running');
  assert.equal(day.balance,null);
  assert.equal(day.stamps[3].previousLocation,'office');
  assert.deepEqual(day.locations,['office','field']);
});
test('Berliner Mitternacht, Monatswechsel, Jahreswechsel, Schaltjahr und Zeitumstellung', () => {
  const times = [['2024-02-28','2024-03-01'],['2025-12-31','2026-01-01']];
  for (const [from,to] of times) {
    const period = workPeriod(from,to);
    const first = new Date(period.limits[1] - hour).toISOString(), last = new Date(period.limits[1] + hour).toISOString();
    const days = calculateWork(period,data([stamp('arrive',first),stamp('leave',last)],'2027-01-01T00:00:00Z')).days;
    assert.equal(days[0].working,hour);
    assert.equal(days[1].working,hour);
  }
  assert.equal(workPeriod('2024-02-28','2024-03-01').keys.length,4);
  assert.equal(workPeriod(...workYear('2024-08-20')).keys.length,367);
  assert.equal(workPeriod('2026-03-29','2026-03-29').limits[1] - workPeriod('2026-03-29','2026-03-29').limits[0],23*hour);
  assert.equal(workPeriod('2026-10-25','2026-10-25').limits[1] - workPeriod('2026-10-25','2026-10-25').limits[0],25*hour);
  assert.throws(() => workInstant('2026-03-29T02:30'));
  assert.equal(workInstant('2026-10-25T02:30'),'2026-10-25T00:30:00.000Z');
  assert.equal(workInstant('2026-10-25T02:30',true),'2026-10-25T01:30:00.000Z');
  assert.equal(workInstant('2026-06-01T08:00'),'2026-06-01T06:00:00.000Z');
});
test('Historische Teilzeit, positive und negative Salden, freie und fehlende Tage', () => {
  const events = [stamp('arrive','2026-06-01T06:00:00Z'),stamp('leave','2026-06-01T11:00:00Z'),
    stamp('arrive','2026-06-03T06:00:00Z'),stamp('leave','2026-06-03T09:00:00Z')];
  const values = calculateWork(workPeriod('2026-05-31','2026-06-07'), data(events,'2026-06-10T00:00:00Z',{
    models:[{validFrom:'2026-06-01',name:'Teilzeit',minutes:[240,240,240,240,240,0,0]},
      {validFrom:'2026-06-03',name:'Teilzeit neu',minutes:[180,180,240,180,180,0,0]}],
  }));
  assert.equal(values.days[0].target,null);
  assert.equal(values.days[1].balance,hour);
  assert.equal(values.days[2].status,'missing');
  assert.equal(values.days[2].balance,null);
  assert.equal(values.days[3].balance,-hour);
  assert.equal(values.days[4].target,3*hour);
  assert.equal(values.days[6].status,'free');
  assert.equal(values.total.balance,0);
  assert.equal(values.total.settledTarget,8*hour);
  assert.equal(summarizeWork([]).balance,null);
});
test('CSV enthält deutsche Werte und neutralisiert Formeln, auch nach Leerraum und Zeilenumbruch', () => {
  const report = { from:'2026-06-01',to:'2026-06-01',people:[{name:'  =HYPERLINK("Privat")',corrections:[],
    days:[{day:'2026-06-01',locations:['office'],status:'complete',gross:hour,
      working:hour,balance:-hour,manualPause:0,automaticPause:0,target:2*hour}]}] };
  const csv = workCSV(report);
  assert.match(csv,/"'  =HYPERLINK\(""Privat""\)"/);
  assert.match(csv,/"01.06.2026"/);
  assert.match(csv,/"'-1,00"/);
  report.people[0].name = '\r@SUM(1;2)';
  assert.match(workCSV(report),/"'\r@SUM/);
});
test('Live-Werte bleiben am Serverstand, geplante Pausen kappen den Timer nicht und Tagesgrenzen gelten', () => {
  const day = {working:hour,gross:hour,manualPause:0,automaticPause:0};
  const now = '2026-06-01T21:59:45.000Z';
  const snapshot = {now,day,dayEnd:Date.parse('2026-06-01T22:00:00Z'),
    live:{last:stamp('arrive','2026-06-01T20:59:45.000Z'),shift:day}};
  assert.equal(projectWorkLive(snapshot,60000).working,hour + 15000);
  assert.equal(projectWorkLive(snapshot,60000,'2026-06-01T21:59:50.000Z').working,hour + 15000);
  assert.equal(projectWorkLive(snapshot,300000,null,true).working,hour + 90000);
  snapshot.live.last = stamp('pause',now);
  const paused = projectWorkLive(snapshot,10000);
  assert.equal(paused.working,hour);
  assert.equal(paused.manualPause,10000);
  assert.equal(paused.pause,10000);
});

test('Geplante Pausen erzeugen keinen Abzug; fehlende tatsächliche Ruhepause bleibt sichtbar', () => {
  const rules={regularMinutes:480,maximumMinutes:600,pauseOverSixMinutes:30,pauseOverNineMinutes:45,
    pauseSegmentMinutes:15,continuousWorkMinutes:360,restMinutes:660};
  const period=workPeriod('2026-06-01','2026-06-01');
  const [day]=calculateWork(period,data([
    stamp('arrive','2026-06-01T06:00:00Z'),stamp('leave','2026-06-01T14:00:00Z'),
  ],'2026-06-02T00:00:00Z',{rules})).days;
  assert.equal(day.working,8*hour);
  assert.equal(day.gross,8*hour);
  assert.equal(day.manualPause,0);
  assert.equal(day.automaticPause,0);
  assert.ok(day.warnings.some((warning)=>warning.includes('Ruhepause')));
  assert.ok(day.warnings.some((warning)=>warning.includes('ununterbrochene Arbeit')));
});

test('Pausenabschnitte unter 15 Minuten werden nicht zusammengerechnet', () => {
  const period=workPeriod('2026-06-01','2026-06-01');
  const events=[stamp('arrive','2026-06-01T05:00:00Z'),stamp('pause','2026-06-01T08:00:00Z'),
    stamp('resume','2026-06-01T08:10:00Z'),stamp('pause','2026-06-01T11:10:00Z'),
    stamp('resume','2026-06-01T11:20:00Z'),stamp('leave','2026-06-01T13:20:00Z')];
  const [day]=calculateWork(period,data(events,'2026-06-02T00:00:00Z',{
    rules:{pauseOverSixMinutes:30,pauseSegmentMinutes:15,regularMinutes:480,maximumMinutes:600,
      pauseOverNineMinutes:45,continuousWorkMinutes:360,restMinutes:660},
  })).days;
  assert.equal(day.manualPause,20*60000);
  assert.deepEqual(day.pauseSegments,[10,10]);
  assert.equal(day.qualifyingPause,0);
  assert.ok(day.warnings.some((warning)=>warning.includes('Ruhepause')));
});

test('Arbeitszeit- und Tätigkeits-CSV verwenden BOM, Semikolon, Dezimalkomma und Formel-Schutz', () => {
  const report={from:'2026-06-01',to:'2026-06-01',people:[{id:'ma-001',name:'=HYPERLINK("x")',corrections:[],
    days:[{day:'2026-06-01',status:'complete',start:'2026-06-01T06:00:00Z',end:'2026-06-01T14:00:00Z',
      working:8*hour,manualPause:0,target:null,balance:null,assignedMinutes:195,unassignedMinutes:285}],
    activities:[{day:'2026-06-01',jobNumber:'AU-001',jobLabel:'Vermessung',description:'=cmd()',minutes:195,
      createdAt:'2026-06-01T14:00:00Z',updatedAt:'2026-06-01T14:00:00Z'}]}]};
  const time=workTimeCSV(report),activity=workActivityCSV(report);
  assert.ok(time.startsWith('\uFEFF'));
  assert.ok(activity.startsWith('\uFEFF'));
  assert.match(time,/"';?=HYPERLINK/);
  assert.match(time,/"8,00"/);
  assert.match(activity,/"3,25"/);
  assert.match(activity,/"'=cmd\(\)"/);
  assert.match(time,/"";""/);
  assert.ok(!time.includes('null'));
  const missing=workTimeCSV({from:'2026-06-02',to:'2026-06-02',people:[{id:'ma-001',name:'Demo',corrections:[],activities:[],days:[{
    day:'2026-06-02',status:'missing',hasRecords:false,working:0,gross:0,manualPause:0,target:8*hour,balance:null,
    assignedMinutes:0,unassignedMinutes:0,
  }]}]}).split('\r\n')[1].split(';');
  assert.equal(missing[6],'""');
  assert.equal(missing[7],'""');
  assert.equal(missing[8],'""');
  assert.equal(missing[12],'""');
});
