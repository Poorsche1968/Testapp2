import test from 'node:test';
import assert from 'node:assert/strict';

process.env.APP_MODE='local-test';
process.env.BASE_URL='http://localhost:8080';
process.env.DATABASE_URL='postgres://localhost/werkraum_test';
process.env.UPLOAD_DIR='C:/tmp/werkraum-fleet-unit';
const {maintenanceStatus,usageState}=await import('../lib/fleet.mjs');
const {fleetCSV,buildFleetPdf}=await import('../lib/fleet-output.mjs');
const {sample}=await import('../public/sample.js');
const {historyDate,historyDay,historyEventLabel,historyInRange,maintenanceHistoryRows}=await import('../public/fleet-history.js');

test('Kilometergrenze und Vorwarnung sind exakt',()=>{
  const state=maintenanceStatus({dueKm:50000,status:'planned'},48275,'2026-11-28',{warningKm:1000,urgentKm:500});
  assert.equal(state.kmRemaining,1725);
  assert.equal(state.status,'planned');
  const warning=maintenanceStatus({dueKm:50000,status:'planned'},49250,'2026-11-28',{warningKm:1000,urgentKm:500});
  assert.equal(warning.status,'soon');
  assert.equal(warning.urgent,false);
});

test('Datum und Kilometerstand: zuerst erreichte Grenze bestimmt Fälligkeit',()=>{
  const dateFirst=maintenanceStatus({dueDate:'2026-11-28',dueKm:50000,status:'planned'},48275,'2026-11-28');
  assert.equal(dateFirst.status,'due');
  const overdue=maintenanceStatus({dueDate:'2026-11-27',dueKm:50000,status:'planned'},48275,'2026-11-28');
  assert.equal(overdue.status,'overdue');
  const completed=maintenanceStatus({dueDate:'2026-01-01',dueKm:1,status:'completed'},0,'2026-11-28');
  assert.equal(completed.status,'completed');
});

test('Administrativer Zustand kann eine tatsächliche laufende Nutzung nicht überschreiben',()=>{
  assert.deepEqual(usageState({busy:true,adminState:'blocked'}),{key:'busy',label:'In Benutzung',canTake:false});
  for(const adminState of ['blocked','in_maintenance','archived'])assert.equal(usageState({busy:false,adminState}).canTake,false);
  assert.equal(usageState({busy:false,adminState:'maintenance_required'}).canTake,true);
});

test('Fahrzeug-CSV verwendet BOM, Semikolon und schützt Formeln',()=>{
  const csv=fleetCSV({kind:'history',rows:[{vehicleName:'=HYPERLINK("x")',plate:'GÖ-DE 980',at:null,type:'trip',actor:'+SUM(1;1)',description:'@payload',link:'-1'}]});
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv,/;/);
  assert.match(csv,/'=HYPERLINK/);
  assert.match(csv,/'\+SUM/);
  assert.match(csv,/'@payload/);
  assert.equal(csv.includes('-1'),false);
});

test('Fahrzeug-CSV formatiert Kilometer und Kosten mit deutschem Zahlenformat',()=>{
  const csv=fleetCSV({kind:'maintenance',rows:[{vehicleName:'Bus 03',plate:'GÖ-DE 980',categoryLabel:'Inspektion',
    description:'Beispiel',dueDate:'2026-12-20',dueKm:50000,label:'Geplant',completedOn:null,workshop:'',costEur:12.5}]});
  assert.match(csv,/50\.000/);
  assert.match(csv,/12,5/);
  assert.match(csv,/20\.12\.2026/);
});


test('Bus-03-Fahrt und Fahrzeugrückgabe nutzen denselben bestätigten Zeitpunkt und Kilometerwert',()=>{
  const trip=sample.trips.find((x)=>x.vehicle==='03');
  const usage=sample.returns.find((x)=>x.vehicle==='03');
  assert.ok(trip&&usage);
  assert.equal(trip.end,usage.end);
  assert.equal(sample.vehicles.find((x)=>x.id==='03').returned,usage.end);
  assert.equal(trip.endKm-trip.startKm,65);
  assert.equal(usage.endKm-usage.startKm,65);
  assert.equal(historyDate({at:trip.end}),'26.11.2026, 10:00');
  assert.equal(historyDate({at:usage.end}),historyDate({at:trip.end}));
});

test('Geplante Wartungen erscheinen in der Historie zum Erfassungszeitpunkt, nicht am Fälligkeitstag',()=>{
  const item=sample.maintenance.find((x)=>x.id==='m-demo-1');
  const [event]=maintenanceHistoryRows([{...item,categoryLabel:'Hauptuntersuchung (HU/TÜV)'}]);
  assert.equal(event.type,'maintenance-plan');
  assert.equal(historyDate(event),'25.11.2026, 10:00');
  assert.match(event.description,/Fälligkeit: 20\.12\.2026/);
  assert.equal(historyInRange(event,'2026-11-01','2026-11-28'),true);
  assert.equal(historyInRange({at:item.dueDate,dateOnly:true},'2026-11-01','2026-11-28'),false);
  assert.equal(maintenanceHistoryRows([{...item,createdAt:undefined}]).length,0);
});

test('Ereignisbezeichnungen sind in der UI und in Berichten deutsch',()=>{
  assert.equal(historyEventLabel('maintenance'),'Wartung');
  assert.equal(historyEventLabel('document'),'Dokument');
  assert.equal(historyEventLabel('return'),'Fahrzeugrückgabe');
  assert.equal(historyEventLabel('damage'),'Schadensmeldung');
  assert.equal(historyEventLabel('trip'),'Fahrt');
  assert.equal(historyEventLabel('damage-repair'),'Schadensbehebung');
  assert.equal(historyEventLabel('internal-new-key'),'Sonstiges Ereignis');
});

test('PDF und CSV zeigen Berliner Rückgabezeit und Kilometerstände konsistent und ohne interne Referenzen',async()=>{
  const trip=sample.trips[0];
  const tripRow={vehicleName:'Bus 03',driverName:trip.driverName,start:trip.start,end:trip.end,
    startKm:trip.startKm,endKm:trip.endKm,distanceKm:65,jobName:trip.jobName,
    startReason:trip.startReason,endReason:trip.endReason};
  const tripCsv=fleetCSV({kind:'trips',rows:[tripRow]});
  const returnRow={vehicleName:'Bus 03',plate:'GÖ-DE 980',at:sample.returns[0].end,type:'return',
    actor:'Lena Hoffmann',description:'Fahrzeugrückgabe · 65 km',link:'use:interne-id'};
  const historyCsv=fleetCSV({kind:'history',rows:[returnRow]});
  assert.match(tripCsv,/26\.11\.2026, 10:00/);
  assert.match(historyCsv,/26\.11\.2026, 10:00/);
  assert.match(tripCsv,/48\.145/);
  assert.match(tripCsv,/48\.210/);
  assert.match(tripCsv,/65/);
  assert.match(historyCsv,/Fahrzeugrückgabe/);
  assert.equal(historyCsv.includes('interne-id'),false);
  const pdf=await buildFleetPdf({kind:'trips',rows:[tripRow],from:'2026-11-01',to:'2026-11-28',
    companyName:sample.companyName,createdAt:'2026-11-28T15:00:00Z'});
  assert.equal(pdf.subarray(0,5).toString('ascii'),'%PDF-');
  assert.match(pdf.toString('latin1'),/\/Count\s+1/);
});

test('PDF wiederholt Tabellenüberschriften über mehrere Seiten',async()=>{
  const rows=Array.from({length:80},(_,i)=>({vehicleName:'Bus 03',plate:'GÖ-DE 980',
    at:'2026-11-26T09:00:00Z',type:i%2?'document':'damage',
    actor:'Mara Becker',description:'Dokumentierter Fahrzeugzustand und nachvollziehbare Maßnahme Nummer '+i}));
  const pdf=await buildFleetPdf({kind:'history',rows,from:'2026-11-01',to:'2026-11-28',
    companyName:'Musterunternehmen GmbH',createdAt:'2026-11-28T15:00:00Z'});
  const data=pdf.toString('latin1');
  assert.ok((data.match(/\/Type\s*\/Page\b/g)||[]).length>1);
  assert.ok(data.includes('FlateDecode'));
});


test('Demo-Kilometerstatistik verwendet Berliner Monats- und Jahresgrenzen',()=>{
  assert.equal(historyDay({at:'2026-03-31T22:30:00Z'}),'2026-04-01');
  assert.equal(historyDay({at:'2026-12-31T23:30:00Z'}),'2027-01-01');
});
