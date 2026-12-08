import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';
import { calculateWork, workActivityCSV, workPeriod, workTimeCSV } from './public/work-report.js';
import { buildWorkPdf } from './lib/work-pdf.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const reportDirectory=resolve(root,'Beispielberichte-Phase-4.1');
await mkdir(reportDirectory,{recursive:true});
const from='2026-11-01',to='2026-11-30',now='2026-11-28T14:00:00.000Z';
const rules={regularMinutes:480,maximumMinutes:600,pauseOverSixMinutes:30,pauseOverNineMinutes:45,
  pauseSegmentMinutes:15,continuousWorkMinutes:360,restMinutes:660};
const models=[{validFrom:'2026-01-01',name:'Beispiel-Vollzeit',minutes:[480,480,480,480,480,0,0]}];
const events=[];
for(const day of ['2026-11-24','2026-11-25','2026-11-26','2026-11-27']){
  events.push({event:'arrive',location:'field',at:day+'T06:00:00.000Z'});
  events.push({event:'pause',location:'field',at:day+'T11:00:00.000Z'});
  events.push({event:'resume',location:'field',at:day+'T11:30:00.000Z'});
  events.push({event:'leave',location:'field',at:day+'T14:30:00.000Z'});
}
const activities=[
  {id:'demo-activity-1',day:'2026-11-26',jobNumber:'AU-001',jobLabel:'Vermessung Göttingen',description:'Grundstück vermessen und Messpunkte aufgenommen.',minutes:195,createdAt:'2026-11-26T09:15:00.000Z',updatedAt:'2026-11-26T09:15:00.000Z'},
  {id:'demo-activity-2',day:'2026-11-26',jobNumber:'AU-003',jobLabel:'Materialvorbereitung',description:'Stative, Prismen und Fluchtstäbe vorbereitet.',minutes:75,createdAt:'2026-11-26T13:10:00.000Z',updatedAt:'2026-11-26T13:10:00.000Z'},
  {id:'demo-activity-3',day:'2026-11-26',jobNumber:'AU-005',jobLabel:'Baustellendokumentation',description:'Messprotokoll geprüft, Fotos und Notizen geordnet abgelegt.',minutes:90,createdAt:'2026-11-26T14:00:00.000Z',updatedAt:'2026-11-26T14:00:00.000Z'},
];
const period=workPeriod(from,to),calculated=calculateWork(period,{now,live:{last:events.at(-1),start:null},models,rules,before:null,stamps:events});
for(const day of calculated.days){
  day.activities=activities.filter((item)=>item.day===day.day);
  day.assignedMinutes=day.activities.reduce((sum,item)=>sum+item.minutes,0);
  day.availableMinutes=Math.floor(day.working/60000)-day.assignedMinutes;
  day.overAssignedMinutes=Math.max(0,-day.availableMinutes);
  day.unassignedMinutes=Math.max(0,day.availableMinutes);
}
const report={from,to,now,companyName:'Musterunternehmen GmbH',rules,people:[{
  id:'DEMO-MA-001',name:'Lena Hoffmann',days:calculated.days,activities,corrections:[],locks:[],models,
  total:{...calculated.total,assignedMinutes:activities.reduce((sum,item)=>sum+item.minutes,0),
    availableMinutes:calculated.days.reduce((sum,item)=>sum+Math.max(0,item.availableMinutes),0),overAssignedMinutes:0},
}]};
const logo=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="280" height="96"><rect x="2" y="2" width="92" height="92" rx="22" fill="#3657b7"/><path d="M24 68V28h14l12 19 12-19h14v40H62V49L50 67 38 49v19z" fill="#fff"/><text x="112" y="60" font-family="Arial,sans-serif" font-size="29" font-weight="700" fill="#26334f">MUSTER</text></svg>')).png().toBuffer();
const outputs=[
  ['Beispiel-Arbeitszeitnachweis.pdf',await buildWorkPdf(report,'time',logo)],
  ['Beispiel-Taetigkeitsnachweis.pdf',await buildWorkPdf(report,'activity',logo)],
  ['Beispiel-Arbeitszeit-und-Taetigkeitsnachweis.pdf',await buildWorkPdf(report,'combined',logo)],
  ['Beispiel-Arbeitszeitbericht.csv',workTimeCSV(report)],
  ['Beispiel-Taetigkeitsbericht.csv',workActivityCSV(report)],
];
for(const [name,data] of outputs)await writeFile(resolve(reportDirectory,name),data);
console.log(JSON.stringify({directory:reportDirectory,files:outputs.map(([name])=>name)}));
