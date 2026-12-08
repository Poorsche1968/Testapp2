import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { inflateSync } from 'node:zlib';
import { materialStockStatus, materialStockStatusKey, summarizeMaterialStock } from '../public/material-status.js';

process.env.APP_MODE='local-test';
process.env.BASE_URL='http://localhost:8080';
process.env.DATABASE_URL='postgres://local-test:local-test@127.0.0.1:5432/local-test';
process.env.UPLOAD_DIR='C:/tmp/werkraum-material-test-uploads';
const {materialCSV,materialPrintHTML,buildMaterialPdf,materialReportSummary}=await import('../lib/material-reports.mjs');

function decodedPdfStreams(pdf){
  const source=pdf.toString('latin1'),streams=[];
  const pattern=/\d+ 0 obj([\s\S]*?)stream\r?\n/g;
  let match;
  while((match=pattern.exec(source))){
    const length=Number(match[1].match(/\/Length\s+(\d+)(?!\s+0\s+R)/)?.[1]);
    if(!Number.isFinite(length))continue;
    const start=pattern.lastIndex,end=source.indexOf('endstream',start+length);
    if(end<0)break;
    const bytes=pdf.subarray(start,start+length);
    try{streams.push(match[1].includes('/FlateDecode')?inflateSync(bytes).toString('latin1'):bytes.toString('latin1'));}catch{}
    pattern.lastIndex=end+9;
  }
  return streams.join('\n');
}

const report={kind:'overview',title:'Materialbestand',columns:['Fahrzeug','Material','Bestand'],
  rows:[['Bus 03','=HYPERLINK("https://example.test")','2,5']],from:'2026-11-01',to:'2026-11-30',
  periodLabel:'Bestandsstichtag: 04.12.2026 11:00',createdAt:'2026-12-04T10:00:00Z',companyName:'Musterbetrieb'};

test('Material-CSV nutzt BOM, Semikolon und schützt Formula-Injection',()=>{
  const csv=materialCSV(report);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes(';'));
  assert.ok(csv.includes("'=HYPERLINK"));
});

test('einheitlicher Bestandsstatus und dynamische Kennzahlen stimmen für zwölf Beispielpositionen',()=>{
  const rows=[
    ...Array.from({length:6},(_,i)=>({vehicle:i<5?'Bus 03':'Bus 07',target:5,qty:5})),
    ...Array.from({length:3},(_,i)=>({vehicle:i===0?'Bus 03':'Bus 07',target:5,qty:2})),
    {vehicle:'Bus 07',target:3,qty:0},
    {vehicle:'Bus 07',target:4,qty:5},
    {vehicle:'Bus 07',target:100,qty:null},
  ];
  assert.deepEqual(rows.slice(-6).map(materialStockStatus),[
    'Teilweise vorhanden','Teilweise vorhanden','Teilweise vorhanden',
    'Vollständig fehlend','Über Soll','Nicht erfasst',
  ]);
  assert.equal(materialStockStatus({qty:4,target:null}),'Soll nicht festgelegt');
  assert.deepEqual(summarizeMaterialStock(rows),{
    positions:12,complete:6,partial:3,missing:1,over:1,unrecorded:1,noTarget:0,confirmedShortages:4,vehicleCount:2,
  });
  assert.deepEqual(materialReportSummary('overview',rows),{
    positions:12,complete:6,partial:3,missing:1,over:1,unrecorded:1,noTarget:0,confirmedShortages:4,vehicleCount:2,
    lines:['12 Materialpositionen · 6 vollständig vorhanden · 3 teilweise vorhanden · 1 vollständig fehlend',
      '1 über Soll · 1 nicht erfasst · 4 bestätigte Fehlbestände · 2 Fahrzeuge'],
  });
  assert.equal(materialStockStatusKey({qty:null,target:0}),'unrecorded');
});

test('Demo-Marker gelten nur für fiktionale Berichte und führen keine Einheitensummen zusammen',()=>{
  const demo={...report,isDemo:true,columns:['Material','Menge','Einheit','Bestandsstatus','Physischer Zustand'],
    rows:[['Markierspray','1','Dose','Vollständig vorhanden','Unbeschädigt']]};
  const demoCsv=materialCSV(demo);
  assert.match(demoCsv,/DEMO · BEISPIELDOKUMENT/);
  assert.match(demoCsv,/"1";"Dose";"Vollständig vorhanden"/);
  const print=materialPrintHTML(demo);
  assert.match(print,/DEMO · BEISPIELDOKUMENT/);
  assert.match(print,/Bestandsstatus/);
  assert.match(print,/Physischer Zustand/);
  const liveCsv=materialCSV({...demo,isDemo:false});
  assert.doesNotMatch(liveCsv,/DEMO · BEISPIELDOKUMENT/);
  assert.doesNotMatch(materialPrintHTML({...demo,isDemo:false}),/DEMO · BEISPIELDOKUMENT/);
});

test('Druckansicht escaped Inhalte und wiederholt Tabellenkopf',()=>{
  const html=materialPrintHTML({...report,rows:[...report.rows,...report.rows]});
  assert.match(html,/thead\{display:table-header-group\}/);
  assert.match(html,/&quot;https:\/\/example\.test&quot;/);
  assert.match(html,/Musterbetrieb/);
  assert.match(html,/Bestandsstichtag/);
});

test('Material-PDF wird als A4-Bericht erzeugt',async()=>{
  const pdf=await buildMaterialPdf(report);
  assert.equal(pdf.subarray(0,5).toString('ascii'),'%PDF-');
  const pages=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[];
  assert.equal(pages.length,1,'Ein kurzer Bericht darf keine leere Zusatzseite erhalten.');
});

test('Material-PDF übernimmt Firmenbranding und Demo-Hinweis, erfindet kein Logo',async()=>{
  const logo=await sharp({create:{width:18,height:12,channels:4,background:{r:40,g:76,b:214,alpha:.5}}}).png().toBuffer();
  const branded=await buildMaterialPdf({...report,companyName:'Fiktivwerk Nord GmbH',isDemo:true,
    summary:{lines:['12 Materialpositionen · 6 vollständig vorhanden','1 über Soll · 1 nicht erfasst']}},logo);
  assert.equal(branded.subarray(0,5).toString('ascii'),'%PDF-');
  assert.match(branded.toString('latin1'),/\/Subtype\s*\/Image/);
  const withoutLogo=await buildMaterialPdf({...report,companyName:'Fiktivwerk Nord GmbH',isDemo:false},null);
  assert.doesNotMatch(withoutLogo.toString('latin1'),/\/Subtype\s*\/Image/);
});

test('alle fünf Material-PDF-Layouts platzieren Firmenname und hinterlegtes Testlogo',async()=>{
  const logo=await sharp({create:{width:24,height:16,channels:4,background:{r:20,g:100,b:190,alpha:.6}}}).png().toBuffer();
  const company='Fiktivwerk Material GmbH',companyHex=Buffer.from(company,'ascii').toString('hex');
  for(const kind of ['overview','shortages','movements','inventory','vehicle']){
    const pdf=await buildMaterialPdf({...report,kind,companyName:company,isDemo:true,summary:{lines:['Dynamische Zusammenfassung']}},logo);
    const page=decodedPdfStreams(pdf);
    assert.ok(page.includes(companyHex),kind+' platziert den konfigurierten Firmennamen im Seiteninhalt.');
    assert.match(page,/\/I\d+ Do/,kind+' platziert das hinterlegte Testlogo auf der Seite.');
  }
});

test('Material-PDF wiederholt den Tabellenkopf ohne leere Zusatzseite',async()=>{
  const rows=Array.from({length:60},(_,i)=>['Bus '+(i%2?'03':'07'),'Material '+i,'Bestand '+i]);
  const pdf=await buildMaterialPdf({...report,rows});
  const pages=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[];
  assert.ok(pages.length>1,'Ein umfangreicher Bericht muss platzsparend umbrechen.');
});
