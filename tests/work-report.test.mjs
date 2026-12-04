import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWork, projectWorkLive, summarizeWork, workCSV, workInstant, workPeriod, workYear } from '../public/work-report.js';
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
test('Live-Werte bleiben an den Serverstand gebunden und stoppen an Pause, Tagesgrenze und Verbindungsgrenze', () => {
  const day = {working:hour,gross:hour,manualPause:0,automaticPause:0};
  const now = '2026-06-01T21:59:45.000Z';
  const snapshot = {now,day,dayEnd:Date.parse('2026-06-01T22:00:00Z'),
    live:{last:stamp('arrive','2026-06-01T20:59:45.000Z'),shift:day}};
  assert.equal(projectWorkLive(snapshot,60000).working,hour + 15000);
  assert.equal(projectWorkLive(snapshot,60000,'2026-06-01T21:59:50.000Z').working,hour + 5000);
  assert.equal(projectWorkLive(snapshot,300000,null,true).working,hour + 90000);
  snapshot.live.last = stamp('pause',now);
  const paused = projectWorkLive(snapshot,10000);
  assert.equal(paused.working,hour);
  assert.equal(paused.manualPause,10000);
  assert.equal(paused.pause,10000);
});
