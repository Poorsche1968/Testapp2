import { PDFDocument } from 'pdfkit';

const titles={overview:'Fahrzeugübersicht',trips:'Fahrtenbericht',maintenance:'Wartungsübersicht',history:'Fahrzeughistorie'};
const escCsv=(value)=>{
  let text=String(value??'');
  if(/^[\s\uFEFF]*[=+@-]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
};
const escHtml=(value)=>String(value??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=(value)=>value?new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'';
const dateOnly=(value)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value.slice(8,10)+'.'+value.slice(5,7)+'.'+value.slice(0,4):value||'';
const number=(value)=>value==null?'':new Intl.NumberFormat('de-DE',{maximumFractionDigits:2}).format(value);
const columns={
  overview:['Fahrzeug','Kennzeichen','Hersteller / Modell','Zustand','km aktuell','Schäden','Wartung','Fehlmenge'],
  trips:['Fahrzeug','Fahrer','Beginn','Rückgabe','km Start','km Rückgabe','Gefahrene km','Auftrag','Hinweis'],
  maintenance:['Fahrzeug','Kennzeichen','Kategorie','Beschreibung','Fällig am','Fällig bei km','Status','Erledigt am','Werkstatt','Kosten EUR'],
  history:['Fahrzeug','Kennzeichen','Zeitpunkt','Ereignis','Verantwortlich','Beschreibung','Verknüpfung'],
};
function values(report,row){
  if(report.kind==='overview')return [row.vehicle.name,row.vehicle.plate,[row.vehicle.manufacturer,row.vehicle.model].filter(Boolean).join(' '),row.vehicle.adminStateLabel,row.vehicle.currentKm,row.openDamages,row.maintenance,row.materialMissing];
  if(report.kind==='trips')return [row.vehicleName,row.driverName,date(row.start),date(row.end),row.startKm,row.endKm,row.distanceKm,row.jobName,[row.startReason,row.endReason].filter(Boolean).join(' · ')];
  if(report.kind==='maintenance')return [row.vehicleName,row.plate,row.categoryLabel,row.description,dateOnly(row.dueDate),row.dueKm,row.label,dateOnly(row.completedOn),row.workshop,row.costEur];
  return [row.vehicleName,row.plate,date(row.at),row.type,row.actor,row.description,row.link];
}
export function fleetCSV(report){
  const rows=[columns[report.kind],...report.rows.map(row=>values(report,row).map(value=>typeof value==='number'?number(value):value))];
  return '\uFEFF'+rows.map((r)=>r.map(escCsv).join(';')).join('\r\n')+'\r\n';
}
export function fleetPrintHTML(report){
  const headers=columns[report.kind]||[];
  const head=headers.map(x=>'<th>'+escHtml(x)+'</th>').join('');
  const body=report.rows.map(row=>'<tr>'+values(report,row).map(v=>'<td>'+escHtml(v??'—')+'</td>').join('')+'</tr>').join('');
  const logo=report.logo?'<img class="logo" src="/api/file/'+encodeURIComponent(report.logo)+'" alt="Firmenlogo">':'';
  return '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escHtml(titles[report.kind]||'Fahrzeugbericht')+'</title><style>*{box-sizing:border-box}body{font:13px/1.4 Arial,sans-serif;color:#1d1d1f;margin:24px}header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #aaa;padding-bottom:12px;margin-bottom:16px}h1{font-size:20px;margin:0}p{color:#555;margin:4px 0}.logo{max-width:120px;max-height:60px;object-fit:contain}table{width:100%;border-collapse:collapse;font-size:11px}th,td{padding:7px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f1f4}@page{size:A4 landscape;margin:14mm}@media print{body{margin:0}tr{break-inside:avoid}}</style><header><div><h1>'+escHtml(report.companyName||'')+'</h1><p>'+escHtml(titles[report.kind]||'Fahrzeugbericht')+'</p><p>Berichtszeitraum: '+escHtml(dateOnly(report.from)||'gesamter Verlauf')+' bis '+escHtml(dateOnly(report.to)||'heute')+' · Erstellt: '+escHtml(date(report.createdAt))+'</p></div>'+logo+'</header><table><thead><tr>'+head+'</tr></thead><tbody>'+(body||'<tr><td colspan="'+headers.length+'">Keine Einträge für die gewählten Filter.</td></tr>')+'</tbody></table></html>';
}
export function buildFleetPdf(report,logo=null){
  const doc=new PDFDocument({size:'A4',margins:{top:40,bottom:48,left:34,right:34},bufferPages:true});
  return new Promise((resolve,reject)=>{
    const chunks=[];doc.on('data',c=>chunks.push(c));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(chunks)));
    try{
      const title=titles[report.kind]||'Fahrzeugbericht';
      if(logo){try{doc.image(logo,doc.page.width-102,28,{fit:[68,42]});}catch{}}
      doc.font('Helvetica-Bold').fontSize(18).fillColor('#1d1d1f').text(report.companyName||'Fahrzeugbericht',34,34,{width:doc.page.width-150});
      doc.font('Helvetica').fontSize(12).text(title,34,60);
      doc.fontSize(8).fillColor('#636366').text(`Berichtszeitraum: ${dateOnly(report.from)||'gesamter Verlauf'} bis ${dateOnly(report.to)||'heute'} · Erstellt: ${date(report.createdAt)}`,34,78);
      doc.moveTo(34,96).lineTo(doc.page.width-34,96).strokeColor('#d1d1d6').stroke();
      let y=108;const widths=report.kind==='trips'?[62,58,52,52,40,42,38,84,82]:report.kind==='overview'?[82,62,100,75,46,42,82,38]:report.kind==='maintenance'?[58,45,65,82,45,42,50,44,50,38]:[62,50,48,50,60,130,55];
      const drawHeader=()=>{doc.font('Helvetica-Bold').fontSize(7).fillColor('#1d1d1f');let x=34;columns[report.kind].forEach((label,i)=>{doc.text(label,x,y,{width:widths[i],height:26});x+=widths[i];});y+=27;doc.moveTo(34,y-4).lineTo(doc.page.width-34,y-4).strokeColor('#a1a1a6').stroke();};
      drawHeader();
      for(const row of report.rows){const cells=values(report,row).map(v=>String(v??'—'));
        const estimated=Math.max(24,...cells.map((v,i)=>doc.heightOfString(v,{width:widths[i]-4,font:'Helvetica',fontSize:7})+6));
        if(y+estimated>doc.page.height-48){doc.addPage();y=38;drawHeader();}
        doc.font('Helvetica').fontSize(7).fillColor('#242426');let x=34;
        cells.forEach((value,i)=>{doc.text(value,x,y,{width:widths[i]-4,height:estimated-2,ellipsis:true});x+=widths[i];});
        y+=estimated;doc.moveTo(34,y-3).lineTo(doc.page.width-34,y-3).strokeColor('#e5e5ea').stroke();
      }
      if(!report.rows.length)doc.font('Helvetica').fontSize(9).fillColor('#636366').text('Keine Einträge für die gewählten Filter.',34,y+4);
      const range=doc.bufferedPageRange();for(let i=range.start;i<range.start+range.count;i++){doc.switchToPage(i);doc.font('Helvetica').fontSize(8).fillColor('#636366').text(`${i+1} / ${range.count}`,doc.page.width-75,doc.page.height-62,{width:40,align:'right'});}
      doc.end();
    }catch(e){reject(e);}
  });
}
