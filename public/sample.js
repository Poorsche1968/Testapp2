import {
  defaultPause,
  duePause,
  newPausePlan,
  pausePreferences,
  workTransition,
} from './clock.js';

export const images = ['/example.png'];
const bus03UseStartAt = '2026-11-26T04:00:00Z';
const bus03UseEndAt = '2026-11-26T09:00:00Z';
export const sample = {
  companyName:'Musterunternehmen GmbH',
  vehicles: [
    {
      id: '03',
      name: 'Bus 03',
      plate: 'GÖ-DE 980',
      manufacturer: 'Volkswagen',
      model: 'Crafter',
      internalNumber: 'BUS-03',
      vehicleType: 'Kastenwagen',
      fuelType: 'Diesel',
      adminState: 'maintenance_required',
      last: 48210,
      returned: bus03UseEndAt,
      photos: images,
      requirements: ['Außen', 'Laderaum', 'Materialschubladen'],
      qr: 'bus-03',
      material: [
        { name: 'Fluchtstäbe', materialId:'mat-demo-1', unit: 'Stk.', target: 5, qty: 2 },
        { name: 'Stative', materialId:'mat-demo-2', unit: 'Stk.', target: 3, qty: 3 },
        { name: 'Prismen', materialId:'mat-demo-3', unit: 'Stk.', target: 4, qty: 4 },
        { name: 'Prismenstäbe', materialId:'mat-demo-4', unit: 'Stk.', target: 4, qty: 4 },
        { name: 'Markierspray', materialId:'mat-demo-5', unit: 'Dosen', target: 4, qty: 4 },
        { name: 'Vermessungsnägel', materialId:'mat-demo-6', unit: 'Stk.', target: 100, qty: 100 },
      ],
    },
    {
      id: '07',
      name: 'Bus 07',
      plate: 'GÖ-DE 1980',
      manufacturer: 'Volkswagen',
      model: 'Crafter',
      internalNumber: 'BUS-07',
      vehicleType: 'Kastenwagen',
      fuelType: 'Diesel',
      adminState: 'ready',
      last: 37110,
      requirements: ['Außen'],
      qr: 'bus-07',
      material: [
        { name: 'Fluchtstäbe', materialId:'mat-demo-1', unit:'Stk.', target:8, qty:6 },
        { name: 'Stative', materialId:'mat-demo-2', unit:'Stk.', target:3, qty:0 },
        { name: 'Prismen', materialId:'mat-demo-3', unit:'Stk.', target:4, qty:2 },
        { name: 'Prismenstäbe', materialId:'mat-demo-4', unit:'Stk.', target:4, qty:4 },
        { name: 'Markierspray', materialId:'mat-demo-5', unit:'Dosen', target:4, qty:5 },
        { name: 'Vermessungsnägel', materialId:'mat-demo-6', unit:'Stk.', target:100, qty:null },
      ],
      busy: true,
    },
  ],
  materialCatalog: [
    {id:'mat-demo-1',name:'Fluchtstäbe',category:'Vermessungsgeräte',categoryId:'cat-demo-1',unit:'Stk.',precision:0,archived:false,active:true},
    {id:'mat-demo-2',name:'Stative',category:'Vermessungsgeräte',categoryId:'cat-demo-1',unit:'Stk.',precision:0,archived:false,active:true},
    {id:'mat-demo-3',name:'Prismen',category:'Vermessungszubehör',categoryId:'cat-demo-2',unit:'Stk.',precision:0,archived:false,active:true},
    {id:'mat-demo-4',name:'Prismenstäbe',category:'Vermessungszubehör',categoryId:'cat-demo-2',unit:'Stk.',precision:0,archived:false,active:true},
    {id:'mat-demo-5',name:'Markierspray',category:'Verbrauchsmaterial',categoryId:'cat-demo-3',unit:'Dosen',precision:0,archived:false,active:true},
    {id:'mat-demo-6',name:'Vermessungsnägel',category:'Verbrauchsmaterial',categoryId:'cat-demo-3',unit:'Stk.',precision:0,archived:false,active:true},
  ],
  materialCategories:[
    {id:'cat-demo-1',name:'Vermessungsgeräte',sortOrder:10,archived:false},
    {id:'cat-demo-2',name:'Vermessungszubehör',sortOrder:20,archived:false},
    {id:'cat-demo-3',name:'Verbrauchsmaterial',sortOrder:30,archived:false},
    {id:'cat-demo-4',name:'Sonstiges',sortOrder:40,archived:false},
  ],
  materialMovements: [
    {id:'demo-move-1',materialId:'mat-demo-1',materialName:'Fluchtstäbe',category:'Vermessungsgeräte',unit:'Stk.',kind:'withdrawal',purpose:'consumption',vehicle:'03',vehicleName:'Bus 03',amount:1,beforeQty:3,afterQty:2,reason:'Für den Außeneinsatz entnommen.',actor:'Lena Hoffmann',at:'2026-11-26T08:30:00Z'},
    {id:'demo-move-2',materialId:'mat-demo-1',materialName:'Fluchtstäbe',category:'Vermessungsgeräte',unit:'Stk.',kind:'refill',purpose:'other',vehicle:'07',vehicleName:'Bus 07',amount:2,beforeQty:4,afterQty:6,reason:'Rücklagerung nach der Kontrolle.',actor:'Mara Becker',at:'2026-11-27T13:15:00Z'},
  ],
  jobs: [
    { id: 'j1', number: 'AU-001', name: 'Vermessung Göttingen' },
    { id: 'j2', number: 'AU-002', name: 'Büroarbeiten' },
    { id: 'j3', number: 'AU-003', name: 'Materialvorbereitung' },
    { id: 'j4', number: 'AU-004', name: 'Fahrzeugpflege' },
    { id: 'j5', number: 'AU-005', name: 'Baustellendokumentation' },
  ],
  workOrders: [
    { id:'j1',number:'AU-001',name:'Vermessung Göttingen',description:'Geländeaufnahme und Messpunkte dokumentieren.',location:'Göttingen',status:'in_progress',plannedMinutes:360,generalVisible:false,accounts:['employee'] },
    { id:'j2',number:'AU-002',name:'Büroarbeiten',description:'Büroorganisation und Dokumentenablage.',location:'Büro',status:'open',plannedMinutes:null,generalVisible:true,accounts:[] },
    { id:'j3',number:'AU-003',name:'Materialvorbereitung',description:'Material für den nächsten Außendienst zusammenstellen.',location:'Lager',status:'open',plannedMinutes:90,generalVisible:false,accounts:['employee'] },
    { id:'j4',number:'AU-004',name:'Fahrzeugpflege',description:'Fahrzeug innen und außen prüfen und reinigen.',location:null,status:'open',plannedMinutes:60,generalVisible:false,accounts:['employee'] },
    { id:'j5',number:'AU-005',name:'Baustellendokumentation',description:'Fotos und Messnotizen geordnet ablegen.',location:null,status:'open',plannedMinutes:null,generalVisible:false,accounts:['employee'] },
  ],
  workSettings:{allowOther:true},
  workModels:[{account:'employee',validFrom:'2026-01-01',name:'Demo-Vollzeit',minutes:[480,480,480,480,480,0,0]}],
  workPeriods:[],
  workAudits:[
    {id:'audit-demo-1',kind:'activity',account:'employee',actor:'Mara Becker',target:'Lena Hoffmann',
      oldValue:{minutes:90,description:'Material geprüft'},newValue:{minutes:75,description:'Stative, Prismen und Fluchtstäbe vorbereitet.'},
      reason:'Zeitaufwand mit Tätigkeitsnachweis abgeglichen.',at:'2026-11-27T15:05:00.000Z'},
    {id:'audit-demo-2',kind:'job',account:null,actor:'Mara Becker',target:null,
      oldValue:{status:'open'},newValue:{status:'in_progress'},reason:'Auftrag an Außendienst übergeben.',at:'2026-11-26T07:05:00.000Z'},
  ],
  workActivities:[
    {id:'activity-demo-1',account:'employee',day:'2026-11-26',job:'j1',description:'Grundstück vermessen und Messpunkte aufgenommen.',minutes:195,createdAt:'2026-11-26T09:15:00.000Z',updatedAt:'2026-11-26T09:15:00.000Z'},
    {id:'activity-demo-2',account:'employee',day:'2026-11-26',job:'j3',description:'Stative, Prismen und Fluchtstäbe vorbereitet.',minutes:75,createdAt:'2026-11-26T13:10:00.000Z',updatedAt:'2026-11-26T13:10:00.000Z'},
    {id:'activity-demo-3',account:'employee',day:'2026-11-27',job:'j1',description:'Flächenaufnahme und Absteckung dokumentiert.',minutes:360,createdAt:'2026-11-27T13:00:00.000Z',updatedAt:'2026-11-27T13:00:00.000Z'},
    {id:'activity-demo-4',account:'employee',day:'2026-11-27',job:'j5',description:'Messprotokoll geprüft und Baustellenfotos abgelegt.',minutes:120,createdAt:'2026-11-27T14:30:00.000Z',updatedAt:'2026-11-27T14:30:00.000Z'},
    {id:'activity-demo-5',account:'employee',day:'2026-11-25',job:'j1',description:'Tätigkeitsnachweise nach späterer Zeitkorrektur prüfen.',minutes:360,createdAt:'2026-11-25T13:00:00.000Z',updatedAt:'2026-11-25T13:00:00.000Z'},
    {id:'activity-demo-6',account:'employee',day:'2026-11-25',job:'j3',description:'Materialaufwand vollständig zugeordnet.',minutes:120,createdAt:'2026-11-25T13:30:00.000Z',updatedAt:'2026-11-25T13:30:00.000Z'},
  ],
  workRecords:[
    {id:'stamp-demo-8',account:'employee',name:'Lena Hoffmann',event:'leave',location:'field',at:'2026-11-27T14:30:00.000Z'},
    {id:'stamp-demo-7',account:'employee',name:'Lena Hoffmann',event:'resume',location:'field',at:'2026-11-27T11:30:00.000Z'},
    {id:'stamp-demo-6',account:'employee',name:'Lena Hoffmann',event:'pause',location:'field',at:'2026-11-27T11:00:00.000Z'},
    {id:'stamp-demo-5',account:'employee',name:'Lena Hoffmann',event:'arrive',location:'field',at:'2026-11-27T06:00:00.000Z'},
    {id:'stamp-demo-4',account:'employee',name:'Lena Hoffmann',event:'leave',location:'field',at:'2026-11-26T14:30:00.000Z'},
    {id:'stamp-demo-3',account:'employee',name:'Lena Hoffmann',event:'resume',location:'field',at:'2026-11-26T12:30:00.000Z'},
    {id:'stamp-demo-2',account:'employee',name:'Lena Hoffmann',event:'pause',location:'field',at:'2026-11-26T12:00:00.000Z'},
    {id:'stamp-demo-1',account:'employee',name:'Lena Hoffmann',event:'arrive',location:'field',at:'2026-11-26T06:00:00.000Z'},
    {id:'stamp-demo-10',account:'employee',name:'Lena Hoffmann',event:'leave',location:'office',at:'2026-11-25T13:00:00.000Z'},
    {id:'stamp-demo-9',account:'employee',name:'Lena Hoffmann',event:'arrive',location:'office',at:'2026-11-25T06:00:00.000Z'},
  ],
  damages: [
    {
      id: 'd1',
      vehicle: '03',
      place: 'Hinten rechts',
      description: 'Kratzer hinten rechts',
      photos: images,
      created: '2026-11-26T15:00:00Z',
    },
    {
      id: 'd2',
      vehicle: '03',
      place: 'Laderaum links',
      description: 'Abdeckung geprüft und nach dokumentierter Reparatur wieder freigegeben.',
      photos: images,
      created: '2026-11-24T11:30:00Z',
      closed: true,
      closedAt: '2026-11-25T14:00:00Z',
      repairInformation: 'Fiktiver Reparaturvermerk · 25.11.2026',
    },
  ],
  users: [
    {
      id: 'admin',
      name: 'Mara Becker',
      email: 'admin@example.test',
      role: 'admin',
    },
    {
      id: 'employee',
      name: 'Lena Hoffmann',
      email: 'team@example.test',
      role: 'employee',
    },
  ],
  trips: [
    {
      id: 't0',
      vehicle: '03',
      driver: 'employee',
      driverName: 'Lena Hoffmann',
      vehicleName: 'Bus 03',
      job: 'j1',
      jobName: '2026-0148 · Vermessung Industriehalle',
      startKm: 48145,
      endKm: 48210,
      startReason: 'Startstand am Tacho bestätigt',
      endReason: 'Rückgabe bestätigt',
      start: bus03UseStartAt,
      end: bus03UseEndAt,
    },
  ],
  fleetSettings:{warningDays:30,urgentDays:7,warningKm:1000,urgentKm:500},
  maintenance:[
    {id:'m-demo-1',vehicle:'03',category:'inspection',description:'HU-Termin laut Prüfbericht hinterlegt.',dueDate:'2026-12-20',dueKm:null,status:'planned',createdAt:'2026-11-25T09:00:00Z',workshop:'',costEur:null},
    {id:'m-demo-2',vehicle:'07',category:'service',description:'Inspektion nach Kilometerstand.',dueDate:null,dueKm:40000,status:'planned',createdAt:'2026-11-20T09:00:00Z',workshop:'',costEur:null},
    {id:'m-demo-3',vehicle:'03',category:'repair',description:'Beispiel: dokumentierte Nachkontrolle überfällig.',dueDate:'2026-11-20',dueKm:null,status:'planned',createdAt:'2026-11-01T09:00:00Z',workshop:'',costEur:null},
  ],
  vehicleDocuments:[
    {id:'doc-demo-1',vehicle:'03',name:'Betriebsanweisung Bus 03',category:'instruction',validThrough:null,employeeVisible:true,url:'/example.png',uploadedAt:'2026-11-26T15:05:00Z'},
    {id:'doc-demo-2',vehicle:'03',name:'Reparaturbeleg · Beispiel',category:'repair',validThrough:null,employeeVisible:false,url:'/example.png',uploadedAt:'2026-11-26T15:06:00Z'},
  ],
  odometerCorrections:[],inventoryEvents:[
    {vehicle:'03',at:'2026-11-26T15:00:00Z',actor:'Jan Weber',origin:'manual',notes:'Kontrolle nach Fahrzeugrückgabe',snapshot:[]},
    {vehicle:'07',at:'2026-11-27T13:00:00Z',actor:'Mara Becker',origin:'manual',notes:'Monatliche Bestandskontrolle',snapshot:[]},
  ],
  returns: [{id:'use-demo-1',vehicle:'03',driver:'employee',driverName:'Lena Hoffmann',startKm:48145,endKm:48210,
    start:bus03UseStartAt,end:bus03UseEndAt,startReason:'Startstand am Tacho bestätigt',endReason:'Rückgabe bestätigt'}],
  pending: [],
  audits: [],
  active: null,
  logo: null,
};
export function demoState(role) {
  const data =
    JSON.parse(localStorage.getItem('werkraum-demo-v1') || 'null') ||
    structuredClone(sample);
  let changed = false;
  for(const key of ['workOrders','workActivities','workPeriods','workRecords'])
    if(!Array.isArray(data[key])){data[key]=structuredClone(sample[key]||[]);changed=true;}
  for(const key of ['maintenance','vehicleDocuments','odometerCorrections','inventoryEvents'])
    if(!Array.isArray(data[key])){data[key]=structuredClone(sample[key]||[]);changed=true;}
  for(const key of ['materialCatalog','materialMovements','materialCategories'])
    if(!Array.isArray(data[key])){data[key]=structuredClone(sample[key]||[]);changed=true;}
  if(!data.fleetSettings){data.fleetSettings=structuredClone(sample.fleetSettings);changed=true;}
  for(const vehicle of data.vehicles||[]){
    const master=sample.vehicles.find((item)=>item.id===vehicle.id);
    if(master)for(const key of ['name','plate','manufacturer','model'])if(vehicle[key]!==master[key]){vehicle[key]=master[key];changed=true;}
    for(const item of vehicle.material||[]){
      const catalog=data.materialCatalog.find(m=>m.name.toLocaleLowerCase('de')===item.name.toLocaleLowerCase('de'));
      if(catalog&&!item.materialId){item.materialId=catalog.id;changed=true;}
      if(catalog&&!item.category){item.category=catalog.category;changed=true;}
      if(catalog&&!Number.isInteger(item.precision)){item.precision=catalog.precision;changed=true;}
    }
  }
  for(const event of data.inventoryEvents||[]){
    const v=data.vehicles.find(x=>x.id===event.vehicle);
    if(v&&!event.snapshot?.length){event.snapshot=structuredClone(v.material||[]);changed=true;}
    if(!Array.isArray(event.previousSnapshot)){event.previousSnapshot=[];changed=true;}
    if(!event.actor){event.actor=event.vehicle==='03'?'Jan Weber':'Mara Becker';changed=true;}
    if(!event.origin){event.origin='manual';changed=true;}
  }
  for(const vehicle of data.vehicles||[])for(const item of vehicle.material||[]){
    const matching=(data.inventoryEvents||[]).filter(event=>event.vehicle===vehicle.id&&Array.isArray(event.snapshot)&&event.snapshot.some(snapshot=>
      (snapshot.materialId&&snapshot.materialId===item.materialId)||(!snapshot.materialId&&snapshot.name===item.name))&&
      event.snapshot.some(snapshot=>((snapshot.materialId&&snapshot.materialId===item.materialId)||(!snapshot.materialId&&snapshot.name===item.name))&&snapshot.qty!=null))
      .sort((a,b)=>Date.parse(b.at||0)-Date.parse(a.at||0));
    const lastConfirmedAt=matching[0]?.at||null;
    if(item.lastConfirmedAt!==lastConfirmedAt){item.lastConfirmedAt=lastConfirmedAt;changed=true;}
  }
  if(!data.workSettings){data.workSettings=structuredClone(sample.workSettings);changed=true;}
  if(!data.companyName){data.companyName=sample.companyName;changed=true;}
  if(!Array.isArray(data.workAudits))data.workAudits=[];
  for (const [account, pending] of Object.entries(data.pausePlans || {})) {
    let plan = pending;
    let last = data.workRecords?.find((stamp) => stamp.account === account);
    while (plan && new Date(plan.dueAt) <= Date.now()) {
      changed = true;
      const next = duePause(plan, last, new Date());
      plan = next?.plan;
      if (next) {
        last = {
          ...next.stamp,
          account,
          name: data.users.find((user) => user.id === account)?.name || '',
        };
        (data.workRecords ||= []).unshift(last);
      }
    }
    if (plan) data.pausePlans[account] = plan;
    else delete data.pausePlans[account];
  }
  if (changed) {
    data.workRecords?.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    localStorage.setItem('werkraum-demo-v1', JSON.stringify(data));
  }
  return {
    ...data,
    materials:{catalog:data.materialCatalog,movements:data.materialMovements,
      categories:data.materialCategories,
      inventoryEvents:data.inventoryEvents||[],
      assigned:data.vehicles.reduce((n,v)=>n+(v.material||[]).length,0),
      known:data.vehicles.reduce((n,v)=>n+(v.material||[]).filter(m=>m.qty!=null).length,0),
      shortages:data.vehicles.reduce((n,v)=>n+(v.material||[]).filter(m=>m.qty!=null&&m.target!=null&&m.qty<m.target).length,0)},
    workPause: data.pauseSettings?.[role] || defaultPause,
    workPausePlan: data.pausePlans?.[role] || null,
    workStamps:
      data.workRecords?.filter((stamp) => stamp.account === role) || [],
    teamWorkStamps: role === 'admin' ? data.workRecords || [] : [],
    user: data.users.find((u) => u.id === role),
    appearance: data.users.find((u) => u.id === role)?.appearance,
    demo: true,
  };
}
export function demoMutation(action, p, role) {
  const d = demoState(role),
    v = d.vehicles.find((x) => x.id === p.vehicle),
    a = d.active;
  const demoMaterialId=(m)=>{
    let c=d.materialCatalog.find(x=>x.name.toLowerCase()===String(m.name).toLowerCase());
    if(!c)throw Error('Material muss zuerst im zentralen Materialstamm angelegt werden.');
    if(c.archived||!c.active)throw Error('Archiviertes oder deaktiviertes Material ist nicht verfügbar.');
    if(c.unit!==m.unit)throw Error('Bitte verwende die im Materialstamm hinterlegte Einheit.');
    return c.id;
  };
  if (action === 'workStamp') {
    const location = workTransition(d.workStamps[0], p.event, p.location);
    const at = new Date().toISOString();
    d.workRecords = [
      {
        account: role,
        name: d.user.name,
        event: p.event,
        location,
        at,
      },
      ...(d.workRecords || []),
    ];
    const plans = (d.pausePlans ||= {});
    if (p.event === 'arrive') {
      const plan = newPausePlan(d.workPause, at);
      if (plan) plans[role] = plan;
    } else if (p.event !== 'location') delete plans[role];
  }
  if (action === 'workPausePreferences') {
    const settings = pausePreferences(p);
    if (!settings)
      throw Error(
        'Bitte gib gültige Minutenwerte für Pausenbeginn und Pausendauer ein.',
      );
    (d.pauseSettings ||= {})[role] = settings;
    if (!settings.enabled && d.pausePlans?.[role]?.phase === 'waiting')
      delete d.pausePlans[role];
  }
  if (action === 'take') {
    if (v.busy || a) throw new Error('Das Fahrzeug ist bereits übernommen.');
    if(['in_maintenance','blocked','archived'].includes(v.adminState))throw new Error(v.adminState==='archived'?'Archivierte Fahrzeuge können nicht übernommen werden.':'Dieses Fahrzeug ist administrativ gesperrt.');
    if (p.km < v.last)
      throw new Error(
        'Ein niedrigerer Kilometerstand muss durch das Büro geklärt werden.',
      );
    if (p.km > v.last && !p.reason)
      throw new Error('Bitte begründe den höheren Kilometerstand.');
    v.busy = true;
    d.active = {
      id: crypto.randomUUID(),
      vehicle: v.id,
      km: p.km,
      start: p.time,
      trip: null,
    };
  }
  if (action === 'start') {
    if (a.trip) throw new Error('Eine Fahrt läuft bereits.');
    const last = d.trips.find((t) => t.usage === a.id)?.end || a.start;
    if (Date.parse(p.time) < Date.parse(last))
      throw new Error(
        'Die Startzeit muss nach der Übernahme oder der vorherigen Fahrt liegen.',
      );
    a.trip = { id: crypto.randomUUID(), start: p.time, job: p.job };
  }
  if (action === 'end') {
    if (new Date(p.time) <= new Date(a.trip.start))
      throw new Error('Das Ende muss nach dem Start liegen.');
    const bus = d.vehicles.find((x) => x.id === a.vehicle),
      job = d.jobs.find((x) => x.id === (p.job || a.trip.job));
    d.trips.unshift({
      ...a.trip,
      usage: a.id,
      end: p.time,
      vehicle: a.vehicle,
      vehicleName: bus.name,
      driver: d.user.id,
      driverName: d.user.name,
      job: job?.id,
      jobName: job && job.number + ' · ' + job.name,
    });
    a.trip = null;
  }
  if (action === 'return') {
    if (a.trip || p.km < a.km)
      throw new Error(
        'Die Rückgabe benötigt einen plausiblen Kilometerstand und eine beendete Fahrt.',
      );
    const last = d.trips.find((t) => t.usage === a.id)?.end || a.start;
    if (Date.parse(p.time) < Date.parse(last))
      throw new Error(
        'Die Rückgabezeit muss nach der Übernahme und den gespeicherten Fahrten liegen.',
      );
    if (v.requirements.some((k) => !p.photos[k]))
      throw new Error('Bitte ergänze alle Pflichtfotos.');
    v.last = p.km;
    v.returned = p.time;
    v.photos = Object.values(p.photos);
    v.busy = false;
    for (const change of p.changes) {
      const item = v.material.find((x) => x.name === change.name);
      Object.assign(item, change);
    }
    d.returns.unshift({
      id: a.id,
      vehicle: v.id,
      startKm: a.km,
      endKm: p.km,
      end: p.time,
      material: structuredClone(v.material),
      photos: v.photos,
    });
    if(p.changes?.length)(d.inventoryEvents||=[]).unshift({vehicle:v.id,at:p.time,actor:d.user.name,origin:'return',notes:'Bestand bei Fahrzeugrückgabe bestätigt.',previousSnapshot:[],snapshot:structuredClone(v.material)});
    d.active = null;
  }
  if (['take', 'return'].includes(action) && p.damage)
    d.damages.unshift({
      id: crypto.randomUUID(),
      vehicle: p.vehicle,
      ...p.damage,
      created: p.time,
    });
  if (action === 'damage')
    d.damages.unshift({
      id: crypto.randomUUID(),
      ...p,
      created: new Date().toISOString(),
    });
  if (action === 'closeDamage')
    d.damages.find((x) => x.id === p.id).closed = true;
  if (action === 'saveDamage')
    Object.assign(
      d.damages.find((x) => x.id === p.id),
      p,
    );
  if (action === 'inventory') {const before=structuredClone(v.material),at=new Date().toISOString();v.material = p.items.map(m=>({...m,materialId:m.materialId||demoMaterialId(m)}));(d.inventoryEvents||=[]).unshift({vehicle:v.id,at,actor:d.user.name,origin:p.origin||'manual',notes:p.notes||'',previousSnapshot:before,snapshot:structuredClone(v.material)});}
  if (action === 'saveMaterial') v.material = p.items.map(m=>({...m,materialId:demoMaterialId(m)}));
  if (action === 'copyMaterial')
    v.material = d.vehicles
      .find((x) => x.id === p.source)
      .material.map((x) => ({ ...x, qty: null, state: '' }));
  if(action==='saveMaterialCatalog'){
    if(role!=='admin')throw Error('Diese Aktion ist dem Büro vorbehalten.');
    const old=d.materialCatalog.find(x=>x.id===p.id),name=String(p.name||'').trim();
    const category=d.materialCategories.find(x=>x.id===p.categoryId&&!x.archived);if(!category)throw Error('Bitte eine aktive Materialkategorie auswählen.');
    if(d.materialCatalog.some(x=>x.id!==p.id&&x.name.toLowerCase()===name.toLowerCase()))throw Error('Dieser Materialname ist bereits vorhanden.');
    if(old){const assigned=d.vehicles.flatMap(x=>x.material).filter(m=>m.materialId===old.id);if(assigned.length&&old.name.toLowerCase()!==name.toLowerCase())throw Error('Der Name kann erst geändert werden, wenn das Material von allen Fahrzeugen entfernt wurde.');if(assigned.length&& (old.unit!==p.unit||old.precision!==p.precision))throw Error('Einheit und Genauigkeit können bei Zuordnung nicht geändert werden.');if(p.archived&&d.vehicles.some(v=>v.material.some(m=>m.materialId===old.id&&(m.qty==null||m.qty!==0))))throw Error('Archivierung erst möglich, wenn alle Fahrzeugbestände bestätigt null sind.');Object.assign(old,{name,category:category.name,categoryId:category.id,unit:p.unit,precision:p.precision,articleNumber:p.articleNumber||'',description:p.description||'',imageUrl:p.image||old.imageUrl||null,active:p.archived?false:p.active!==false,archived:p.archived===true});}
    else d.materialCatalog.push({id:crypto.randomUUID(),name,category:category.name,categoryId:category.id,unit:p.unit,precision:p.precision,articleNumber:p.articleNumber||'',description:p.description||'',imageUrl:p.image||null,active:p.active!==false,archived:false});
  }
  if(action==='saveMaterialCategory'){
    if(role!=='admin')throw Error('Diese Aktion ist dem Büro vorbehalten.');
    const old=d.materialCategories.find(x=>x.id===p.id),name=String(p.name||'').trim();
    if(d.materialCategories.some(x=>x.id!==p.id&&x.name.toLowerCase()===name.toLowerCase()))throw Error('Diese Kategorie ist bereits vorhanden.');
    if(p.archived&&d.materialCatalog.some(x=>x.categoryId===p.id&&x.active&&!x.archived))throw Error('Zuerst aktive Materialien dieser Kategorie einer anderen Kategorie zuordnen.');
    if(old)Object.assign(old,{name,sortOrder:Number(p.sortOrder),archived:p.archived===true});else d.materialCategories.push({id:crypto.randomUUID(),name,sortOrder:Number(p.sortOrder)||0,archived:false});
  }
  if(action==='materialMovement'){
    const item=v?.material.find(x=>x.materialId===p.materialId);
    if(!item||item.qty==null)throw Error('Materialbestand unbekannt.');
    if(Number(p.expectedQty)!==Number(item.qty))throw Error('Der Materialbestand wurde zwischenzeitlich geändert. Bitte lade die Bestände neu.');
    if(['transfer','correction'].includes(p.kind)&&role!=='admin')throw Error('Umbuchungen und Korrekturen sind dem Büro vorbehalten.');
    const catalog=d.materialCatalog.find(x=>x.id===p.materialId);if(!catalog||catalog.archived||!catalog.active)throw Error('Archiviertes oder deaktiviertes Material ist nicht verfügbar.');
    if(v.adminState==='archived')throw Error('Archivierte Fahrzeuge können keine neuen Materialbewegungen erhalten.');
    if(p.kind==='correction'&&!String(p.reason||'').trim())throw Error('Eine Korrektur erfordert eine Begründung.');
    const before=Number(item.qty),quantity=Number(p.quantity);let after;
    if(p.kind==='withdrawal'){after=before-quantity;if(quantity<=0||after<0)throw Error('Die Entnahme überschreitet den verfügbaren Bestand.');}
    else if(p.kind==='refill'){if(quantity<=0)throw Error('Menge muss größer als null sein.');after=before+quantity;}
    else if(p.kind==='correction')after=quantity;
    else if(p.kind==='transfer'){
      const target=d.vehicles.find(x=>x.id===p.relatedVehicle&&x.adminState!=='archived')?.material.find(x=>x.materialId===p.materialId);
      if(!target||target.qty==null||Number(target.qty)!==Number(p.expectedRelatedQty))throw Error('Bestand am Zielfahrzeug geändert oder nicht erfasst.');
      if(quantity<=0||quantity>before)throw Error('Die Umbuchung überschreitet den verfügbaren Bestand.');
      const targetBefore=Number(target.qty);target.qty+=quantity;after=before-quantity;
      d.materialMovements.unshift({id:crypto.randomUUID(),materialId:item.materialId,materialName:item.name,category:item.category,unit:item.unit,kind:p.kind,purpose:'other',vehicle:v.id,vehicleName:v.name,relatedVehicle:p.relatedVehicle,relatedVehicleName:d.vehicles.find(x=>x.id===p.relatedVehicle).name,amount:quantity,beforeQty:before,afterQty:after,relatedBeforeQty:targetBefore,relatedAfterQty:target.qty,reason:p.reason,reference:p.reference,job:p.job,actor:d.user.name,at:new Date().toISOString()});
    }else throw Error('Materialbewegung prüfen.');
    if(p.kind!=='transfer'){item.qty=after;d.materialMovements.unshift({id:crypto.randomUUID(),materialId:item.materialId,materialName:item.name,category:item.category,unit:item.unit,kind:p.kind,purpose:p.kind==='withdrawal'?p.purpose:'other',vehicle:v.id,vehicleName:v.name,amount:p.kind==='correction'?Math.abs(after-before):quantity,beforeQty:before,afterQty:after,reason:p.reason,reference:p.reference,job:p.job,actor:d.user.name,at:new Date().toISOString()});}
  }
  if (action === 'saveJob') {
    const existing = d.jobs.find((x) => x.id === p.id);
    if (existing) Object.assign(existing, p);
    else d.jobs.push({ ...p, id: crypto.randomUUID() });
  }
  if (action === 'saveVehicle') {
    const existing = d.vehicles.find((x) => x.id === p.id);
    if (existing) Object.assign(existing, p);
    else
      d.vehicles.push({
        ...p,
        id: crypto.randomUUID(),
        qr: crypto.randomUUID(),
        material: [],
      });
  }
  if(action==='archiveVehicle'){
    const vehicle=d.vehicles.find((x)=>x.id===p.vehicle);
    if(d.active?.vehicle===p.vehicle)throw Error('Während einer laufenden Nutzung kann das Fahrzeug nicht archiviert werden.');
    vehicle.adminState='archived';vehicle.archiveReason=p.reason;
  }
  if(action==='vehicleState'){
    const vehicle=d.vehicles.find((x)=>x.id===p.vehicle);
    if(p.state==='archived'&&d.active?.vehicle===p.vehicle)throw Error('Während einer laufenden Nutzung kann das Fahrzeug nicht archiviert werden.');
    vehicle.adminState=p.state;vehicle.stateReason=p.reason;
  }
  if(action==='correctVehicleOdometer'){
    const vehicle=d.vehicles.find((x)=>x.id===p.vehicle);
    if(d.active?.vehicle===p.vehicle)throw Error('Kilometerstände können erst nach der laufenden Nutzung korrigiert werden.');
    if(p.km<vehicle.last&&!(p.tachometerReplaced&&/tacho|kilometerzähler/i.test(p.reason)))throw Error('Ein niedrigerer Kilometerstand muss als Tachometerwechsel dokumentiert werden.');
    d.odometerCorrections.unshift({id:crypto.randomUUID(),vehicle:p.vehicle,previousKm:vehicle.last,correctedKm:p.km,tachometerReplaced:p.tachometerReplaced,reason:p.reason,at:new Date().toISOString(),editor:d.user.name});
    vehicle.last=p.km;
  }
  if(action==='saveMaintenance'){
    const row={...p,id:p.id||crypto.randomUUID(),status:p.status||'planned'};
    const old=d.maintenance.find((x)=>x.id===row.id);if(old)Object.assign(old,row);else d.maintenance.unshift(row);
  }
  if(action==='fleetSettings')d.fleetSettings={...p};
  if(action==='saveVehicleDocument'){
    d.vehicleDocuments.unshift({id:crypto.randomUUID(),vehicle:p.vehicle,name:p.name,category:p.category,validThrough:p.validThrough||null,employeeVisible:p.employeeVisible===true,url:p.url||'/example.png',uploadedAt:new Date().toISOString(),supersedes:p.supersedes||null});
    if(p.supersedes){const previous=d.vehicleDocuments.find((x)=>x.id===p.supersedes);if(previous)previous.supersededBy=d.vehicleDocuments[0].id;}
  }
  if(action==='archiveVehicleDocument'){
    const doc=d.vehicleDocuments.find((x)=>x.id===p.id);if(doc)doc.archivedAt=new Date().toISOString();
  }
  if (action === 'saveUser') {
    const { password, ...data } = p;
    const existing = d.users.find((x) => x.id === p.id);
    if (existing) Object.assign(existing, data);
    else d.users.push({ ...data, id: crypto.randomUUID() });
  }
  if (action === 'logo') d.logo = p.url;
  if (action === 'profileLook')
    d.users.find((u) => u.id === role).appearance = p.look;
  if (action === 'correctTrip') {
    const trip = d.trips.find((x) => x.id === p.id);
    d.audits.unshift({
      reason: p.reason,
      old: [trip.start, trip.end],
      new: [p.start, p.end],
      at: new Date().toISOString(),
      editor: d.user.name,
    });
    Object.assign(trip, { start: p.start, end: p.end });
  }
  if (action === 'correctKm') {
    const item = d.returns.find((x) => x.id === p.id);
    d.audits.unshift({
      reason: p.reason,
      old: [item.startKm, item.endKm],
      new: [p.startKm, p.endKm],
      at: new Date().toISOString(),
      editor: d.user.name,
    });
    Object.assign(item, { startKm: p.startKm, endKm: p.endKm });
  }
  localStorage.setItem('werkraum-demo-v1', JSON.stringify(d));
}
export const berlin = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Berlin',
});
export const number = new Intl.NumberFormat('de-DE');
export function findVehicles(vehicles, q) {
  const input = q.trim().toLowerCase();
  return vehicles.filter(
    (v) =>
      !input ||
      (/^\d{3,4}$/.test(input)
        ? v.plate.replace(/\D/g, '').endsWith(input)
        : (v.name + ' ' + v.plate).toLowerCase().includes(input)),
  );
}
export const duration = (start, end) => {
  if (!end) return 'Läuft';
  const min = Math.round((new Date(end) - new Date(start)) / 60000);
  return (
    (min >= 60 ? Math.floor(min / 60) + ' Std. ' : '') +
    (min % 60 ? (min % 60) + ' Min.' : min < 60 ? '0 Min.' : '')
  );
};
export function dateInput(value) {
  if (!value) return '';
  const f = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  });
  return f.format(new Date(value)).replace(' ', 'T');
}
export function berlinInput(value) {
  let utc = Date.parse(value + 'Z');
  if (!Number.isFinite(utc))
    throw new Error('Bitte gib ein gültiges Datum ein.');
  for (let i = 0; i < 3; i++) {
    const actual = Date.parse(dateInput(utc) + 'Z');
    if (dateInput(utc) === value) return new Date(utc).toISOString();
    utc += Date.parse(value + 'Z') - actual;
  }
  throw new Error(
    'Diese Berliner Ortszeit existiert wegen der Zeitumstellung nicht.',
  );
}
