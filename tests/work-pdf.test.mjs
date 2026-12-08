import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { buildWorkPdf } from '../lib/work-pdf.mjs';

test('PDF-Arbeitszeitnachweis ist eine mehrseitige A4-Datei mit deutschen Zeichen', async () => {
  const days=Array.from({length:31},(_,index)=>{
    const day=String(index+1).padStart(2,'0');
    return {day:`2026-10-${day}`,status:'complete',start:`2026-10-${day}T06:00:00.000Z`,
      end:`2026-10-${day}T14:00:00.000Z`,working:7.5*3600000,manualPause:30*60000,
      target:8*3600000,balance:-30*60000,assignedMinutes:360,availableMinutes:90,overAssignedMinutes:0};
  });
  const report={from:'2026-10-01',to:'2026-10-31',now:'2026-11-01T12:00:00.000Z',people:[{
    id:'00000000-0000-0000-0000-000000000001',name:'März & Müller – Beispiel',days,corrections:[],
    activities:[{day:'2026-10-01',jobNumber:'AU-001',jobLabel:'Vermessung Göttingen',
      description:'Größe, Maße und Prüfung – Straße mit langen deutschen Beschreibungen.',minutes:360}],
    total:{working:days.length*7.5*3600000,target:days.length*8*3600000,manualPause:days.length*30*60000,
      assignedMinutes:360,availableMinutes:90,overAssignedMinutes:0},
  }]};
  const pdf=await buildWorkPdf(report,'combined');
  assert.equal(pdf.subarray(0,8).toString('ascii'),'%PDF-1.3');
  const raw=pdf.toString('latin1');
  assert.ok((raw.match(/\/Type\s*\/Page\b/g)||[]).length>=2);
  assert.ok(raw.includes('%%EOF'));
  const single=await buildWorkPdf({...report,from:'2026-10-26',to:'2026-10-26',people:[{
    ...report.people[0],days:[days[25]],activities:[],total:{working:7.5*3600000,target:8*3600000,manualPause:30*60000,
      assignedMinutes:0,availableMinutes:450,overAssignedMinutes:0},
  }]},'activity');
  assert.equal((single.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);
});

test('PDF bindet ein konfiguriertes Firmenlogo als Bildressource ein',async()=>{
  const logo=await sharp({create:{width:96,height:32,channels:4,background:{r:38,g:72,b:160,alpha:1}}}).png().toBuffer();
  const pdf=await buildWorkPdf({from:'2026-11-01',to:'2026-11-01',now:'2026-11-02T12:00:00.000Z',companyName:'Testbetrieb',people:[{
    id:'demo',name:'Mitarbeiter/in',days:[{day:'2026-11-01',status:'complete',hasRecords:true,working:3600000,target:3600000,balance:0,
      manualPause:0,assignedMinutes:0,unassignedMinutes:60,activities:[]}],activities:[],corrections:[],
    total:{working:3600000,target:3600000,balance:0,manualPause:0,assignedMinutes:0,availableMinutes:60},
  }]},'time',logo);
  assert.match(pdf.toString('latin1'),/\/Subtype\s*\/Image/);
});
