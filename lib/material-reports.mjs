import { tx, rows, one, ident, fail } from './core.mjs';
import { PDFDocument } from 'pdfkit';
import { materialStockStatus, summarizeMaterialStock } from '../public/material-status.js';

const titles = {
  overview: 'Materialbestand', shortages: 'Fehlbestandsliste',
  movements: 'Materialbewegungen', inventory: 'Bestandsaufnahmen',
  vehicle: 'Fahrzeugmaterialbericht',
};
const columns = {
  overview: ['Fahrzeug','Kennzeichen','Material','Kategorie','Einheit','Soll','Ist-Bestand','Fehlmenge','Bestandsstatus','Physischer Zustand','Bestandsaufnahme am','Letzte Bestätigung am'],
  shortages: ['Fahrzeug','Kennzeichen','Material','Kategorie','Einheit','Soll','Ist-Bestand','Fehlmenge','Bestandsstatus','Physischer Zustand'],
  movements: ['Zeitpunkt','Fahrzeug','Material','Kategorie','Einheit','Bewegung','Menge','Bestand vorher','Bestand nachher','Mitarbeiter','Begründung','Auftrag'],
  inventory: ['Bestandsaufnahme um','Fahrzeug','Material','Einheit','Soll','Vorher gezählt','Aktuell gezählt','Bestandsstatus','Fehlmenge','Physischer Zustand','Letzte bestätigte Menge am','Ursprung','Notiz','Erfasst von'],
  vehicle: ['Fahrzeug','Kennzeichen','Material','Kategorie','Einheit','Soll','Ist-Bestand','Fehlmenge','Bestandsstatus','Physischer Zustand'],
};
const pdfColumnWeights = {
  overview: [0.8,0.65,1.05,1.05,0.42,0.45,0.5,0.48,1.0,0.82,0.8,0.9],
  shortages: [0.78,0.68,1.1,1.05,0.45,0.5,0.55,0.55,1.15,0.9],
  movements: [0.9,0.75,1.0,0.95,0.42,0.9,0.52,0.62,0.62,0.75,1.2,0.55],
  inventory: [0.85,0.65,1.0,0.38,0.45,0.62,0.62,0.9,0.45,0.75,0.9,0.6,1.0,0.75],
  vehicle: [0.8,0.68,1.1,1.05,0.45,0.5,0.55,0.55,1.15,0.9],
};
const labels = { withdrawal:'Entnahme', refill:'Nachfüllung', transfer:'Umbuchung', correction:'Korrektur', inventory:'Bestandsaufnahme', return:'Fahrzeugrückgabe' };
const germanNumber = (n) => n == null ? '' : new Intl.NumberFormat('de-DE',{maximumFractionDigits:3}).format(Number(n));
const germanDate = (d) => d ? new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(d)) : '';
function validDate(value) {
  if (!value) return null;
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) fail('Berichtsdatum prüfen.');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) fail('Berichtsdatum prüfen.');
  return value;
}
const text = (value) => String(value ?? '');
function rowValues(kind, row) {
  const physicalState=row.state||'Nicht dokumentiert';
  if (kind === 'movements') return [germanDate(row.at),row.vehicleName,row.materialName,row.category,row.unit,
    (labels[row.kind]||row.kind)+(row.kind==='withdrawal'&&row.purpose==='consumption'?' · dokumentierter Verbrauch':''),
    germanNumber(row.amount),row.beforeQty==null?'':germanNumber(row.beforeQty),row.afterQty==null?'':germanNumber(row.afterQty),
    row.actor,row.reason,row.jobName];
  if (kind === 'inventory') return [germanDate(row.at),row.vehicleName,row.name,row.unit,
    row.target==null?'':germanNumber(row.target),row.previousQty==null?'Nicht erfasst':germanNumber(row.previousQty),
    row.qty==null?'Nicht erfasst':germanNumber(row.qty),materialStockStatus(row),row.missing==null?'':germanNumber(row.missing),physicalState,
    row.lastConfirmedAt?germanDate(row.lastConfirmedAt):'Keine bestätigte Menge',row.origin,row.notes,row.actor];
  const base=[row.vehicleName,row.plate,row.name,row.category,row.unit,
    row.target==null?'':germanNumber(row.target),row.qty==null?'Nicht erfasst':germanNumber(row.qty),
    row.missing==null?'':germanNumber(row.missing)];
  if(kind==='overview')return [...base,materialStockStatus(row),physicalState,
    row.lastInventory?germanDate(row.lastInventory):'Keine Bestandsaufnahme',
    row.lastConfirmedAt?germanDate(row.lastConfirmedAt):'Keine bestätigte Menge'];
  if(kind==='shortages')return [...base,materialStockStatus(row),physicalState];
  return [...base,materialStockStatus(row),physicalState];
}

export function materialReportSummary(kind, data = []) {
  const vehicleCount=new Set(data.map((r)=>r.vehicle??r.vehicleId??r.vehicleName).filter((v)=>v!=null).map(String)).size;
  if(['overview','shortages','vehicle'].includes(kind)){
    const stock=summarizeMaterialStock(data);
    const lines=kind==='shortages'
      ? [`${stock.confirmedShortages} bestätigte Fehlbestandspositionen · ${stock.partial} teilweise vorhanden · ${stock.missing} vollständig fehlend`,`${stock.vehicleCount} betroffene Fahrzeuge`]
      : [`${stock.positions} Materialpositionen · ${stock.complete} vollständig vorhanden · ${stock.partial} teilweise vorhanden · ${stock.missing} vollständig fehlend`,`${stock.over} über Soll · ${stock.unrecorded} nicht erfasst · ${stock.confirmedShortages} bestätigte Fehlbestände · ${stock.vehicleCount} Fahrzeuge`];
    return {...stock,lines};
  }
  if(kind==='movements')return {movementCount:data.length,vehicleCount,lines:[`${data.length} Materialbewegungen · ${vehicleCount} Fahrzeuge`,`Mengen stehen je Mengeneinheit; unterschiedliche Einheiten werden nicht addiert.`]};
  const confirmedQuantities=data.filter((r)=>r.qty!=null).length;
  const inventoryEvents=new Set(data.map((r)=>r.eventId).filter(Boolean)).size;
  return {positions:data.length,confirmedQuantities,unrecorded:data.length-confirmedQuantities,inventoryEvents,vehicleCount,
    lines:[`${data.length} Positionen · ${confirmedQuantities} bestätigte Mengen · ${data.length-confirmedQuantities} nicht erfasst`,`${inventoryEvents} Bestandsaufnahmen · ${vehicleCount} Fahrzeuge`]};
}
export async function readMaterialReport(user, query = {}) {
  const kind = query.kind || 'overview';
  if (!Object.hasOwn(columns,kind)) fail('Unbekannter Materialbericht.');
  const from = validDate(query.from), to = validDate(query.to), vehicle = query.vehicle ? ident(query.vehicle) : null;
  if (from && to && from > to) fail('Der Zeitraum ist ungültig.');
  const admin = user.role === 'admin', access = admin ? null : user.vehicle_access;
  return tx(async (c) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const company = await one(c,'SELECT organization_name,logo FROM appearance');
    let data;
    if (kind === 'movements') {
      data = await rows(c, `SELECT m.id,m.material_name AS "materialName",m.kind,m.purpose,mc.category,m.unit,m.vehicle,v.name AS "vehicleName",
        m.amount,m.before_qty AS "beforeQty",m.after_qty AS "afterQty",m.reason,m.recorded_at AS at,
        CASE WHEN $1::boolean THEN m.actor_name END actor,CASE WHEN $1::boolean THEN j.number||' · '||j.name END "jobName"
        FROM material_movements m JOIN vehicles v ON v.id=m.vehicle JOIN material_catalog mc ON mc.id=m.material_id
        LEFT JOIN jobs j ON j.id=m.job WHERE ($1::boolean OR m.actor=$2)
        AND ($3::uuid[] IS NULL OR m.vehicle=ANY($3) OR m.related_vehicle=ANY($3))
        AND ($4::uuid IS NULL OR m.vehicle=$4 OR m.related_vehicle=$4)
        AND ($5::date IS NULL OR (m.recorded_at AT TIME ZONE 'Europe/Berlin')::date >= $5)
        AND ($6::date IS NULL OR (m.recorded_at AT TIME ZONE 'Europe/Berlin')::date <= $6)
        ORDER BY m.recorded_at DESC,m.id DESC`, admin,user.id,access,vehicle,from,to);
      data.forEach((m) => { for (const f of ['amount','beforeQty','afterQty']) if (m[f]!=null) m[f]=Number(m[f]); });
    } else if (kind === 'inventory') {
      const events = await rows(c, `SELECT e.id,e.vehicle,v.name AS "vehicleName",e.recorded_at AS at,e.snapshot,e.previous_snapshot AS "previousSnapshot",e.notes,e.origin,
        CASE WHEN $1::boolean THEN e.account_name END actor FROM vehicle_inventory_events e
        JOIN vehicles v ON v.id=e.vehicle
        WHERE ($1::boolean OR v.admin_state<>'archived')
        AND ($2::uuid[] IS NULL OR e.vehicle=ANY($2) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=e.vehicle AND x.driver=$3 AND x.end_at IS NULL))
        AND ($4::uuid IS NULL OR e.vehicle=$4)
        AND ($5::date IS NULL OR (e.recorded_at AT TIME ZONE 'Europe/Berlin')::date >= $5)
        AND ($6::date IS NULL OR (e.recorded_at AT TIME ZONE 'Europe/Berlin')::date <= $6)
        ORDER BY e.recorded_at DESC,e.id DESC`,admin,access,user.id,vehicle,from,to);
      const eventVehicles=[...new Set(events.map((e)=>e.vehicle))];
      const confirmedRows=eventVehicles.length?await rows(c,`SELECT DISTINCT ON (e.vehicle,COALESCE(item->>'materialId',lower(item->>'name')))
        e.vehicle,COALESCE(item->>'materialId',lower(item->>'name')) AS "positionKey",e.recorded_at AS at
        FROM vehicle_inventory_events e CROSS JOIN LATERAL jsonb_array_elements(e.snapshot) item
        WHERE e.vehicle=ANY($1::uuid[]) AND item->>'qty' IS NOT NULL
        ORDER BY e.vehicle,COALESCE(item->>'materialId',lower(item->>'name')),e.recorded_at DESC,e.id DESC`,eventVehicles):[];
      const lastConfirmed=new Map(confirmedRows.map((r)=>[`${r.vehicle}:${r.positionKey}`,r.at]));
      data = events.flatMap((e) => (Array.isArray(e.snapshot)?e.snapshot:[]).map((m)=>{
        const old=(Array.isArray(e.previousSnapshot)?e.previousSnapshot:[]).find(x=>(x.materialId&&x.materialId===m.materialId)||x.name===m.name);
        const target=m.target==null?null:Number(m.target),qty=m.qty==null?null:Number(m.qty);
        const positionKey=m.materialId||String(m.name||'').toLocaleLowerCase('de-DE');
        return ({
        at:e.at,eventId:e.id,vehicle:e.vehicle,vehicleName:e.vehicleName,actor:e.actor,name:m.name,materialId:m.materialId,unit:m.unit,target:m.target==null?null:Number(m.target),
        previousQty:old?.qty==null?null:Number(old.qty),qty,missing:target!=null&&qty!=null?Math.max(0,target-qty):null,
        state:m.state||'',lastConfirmedAt:lastConfirmed.get(`${e.vehicle}:${positionKey}`)||null,
        origin:({manual:'Manuell',takeover:'Fahrzeugübernahme',return:'Fahrzeugrückgabe',correction:'Korrektur'}[e.origin]||'Manuell'),notes:e.notes||'',
      });}));
    } else {
      data = await rows(c, `SELECT v.id AS vehicle,v.name AS "vehicleName",v.plate,p.name,p.unit,mc.category,
        p.target,a.qty,a.state,ie.recorded_at AS "lastInventory",confirmed.recorded_at AS "lastConfirmedAt",
        CASE WHEN p.target IS NOT NULL AND a.qty IS NOT NULL THEN greatest(0,p.target-a.qty) END AS missing
        FROM material_plan p JOIN vehicles v ON v.id=p.vehicle JOIN material_catalog mc ON mc.id=p.catalog_id
        LEFT JOIN material_actual a ON a.vehicle=p.vehicle AND a.name=p.name
        LEFT JOIN LATERAL (SELECT recorded_at FROM vehicle_inventory_events e WHERE e.vehicle=v.id ORDER BY recorded_at DESC,id DESC LIMIT 1) ie ON true
        LEFT JOIN LATERAL (SELECT e.recorded_at FROM vehicle_inventory_events e
          CROSS JOIN LATERAL jsonb_array_elements(e.snapshot) item
          WHERE e.vehicle=v.id AND (item->>'materialId'=p.catalog_id::text OR lower(item->>'name')=lower(p.name))
          AND item->>'qty' IS NOT NULL ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1) confirmed ON true
        WHERE ($1::uuid[] IS NULL OR v.id=ANY($1) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.driver=$2 AND x.end_at IS NULL))
        AND ($3::uuid IS NULL OR v.id=$3) AND ($4::boolean OR v.admin_state<>'archived')
        ORDER BY v.name,p.order_index,p.name`,access,user.id,vehicle,admin);
      data = data.map((r)=>({...r,target:r.target==null?null:Number(r.target),qty:r.qty==null?null:Number(r.qty),missing:r.missing==null?null:Number(r.missing)}));
      if (kind === 'shortages') data=data.filter((r)=>r.missing!=null&&r.missing>0);
    }
    if (vehicle && kind !== 'movements') {
      const found = await one(c,`SELECT 1 FROM vehicles v WHERE v.id=$1 AND ($2::boolean OR $3::uuid[] IS NULL OR v.id=ANY($3) OR EXISTS(SELECT 1 FROM uses x WHERE x.vehicle=v.id AND x.driver=$4 AND x.end_at IS NULL))`,vehicle,admin,access,user.id);
      if (!found) fail('Fahrzeugbericht nicht verfügbar.',404);
    }
    const createdAt=new Date(),currentSnapshot=['overview','shortages','vehicle'].includes(kind);
    const demo=process.env.APP_MODE==='local-test'&&process.env.ENABLE_DEMO==='true';
    const summary=materialReportSummary(kind,data);
    const periodLabel=currentSnapshot?'Bestandsstichtag: '+germanDate(createdAt):
      'Berichtszeitraum: '+(from||'Gesamter Zeitraum')+' bis '+(to||'heute');
    return { kind,title:titles[kind],columns:columns[kind],rows:data.map((r)=>rowValues(kind,r)),summary,
      from,to,periodLabel,createdAt,companyName:company?.organization_name||'',logo:company?.logo||null,isDemo:demo };
  });
}
const csvCell = (value) => {
  let s=text(value);
  if (/^[\s\uFEFF]*[=+@-]/.test(s) || /^[\t\r\n]/.test(s)) s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
export function materialCSV(report) {
  const marker=report.isDemo?[['DEMO · BEISPIELDOKUMENT','Alle Angaben sind fiktive Beispieldaten',...Array(Math.max(0,report.columns.length-2)).fill('')]]:[];
  return '\uFEFF'+[...marker,report.columns,...report.rows].map((r)=>r.map(csvCell).join(';')).join('\r\n')+'\r\n';
}
const html = (s) => text(s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function materialPrintHTML(report) {
  const head=report.columns.map((x)=>'<th>'+html(x)+'</th>').join('');
  const body=report.rows.map((r)=>'<tr>'+r.map((v)=>'<td>'+html(v)+'</td>').join('')+'</tr>').join('');
  const logo=report.logo?'<img class="logo" src="/api/file/'+encodeURIComponent(report.logo)+'" alt="Firmenlogo">':'';
  const demo=report.isDemo?'<p class="demo">DEMO · BEISPIELDOKUMENT · Alle Angaben sind fiktive Beispieldaten</p>':'';
  const summary=(report.summary?.lines||[]).map((line)=>'<li>'+html(line)+'</li>').join('');
  return '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+html(report.title)+'</title><style>*{box-sizing:border-box}body{font:12px/1.4 Arial,sans-serif;color:#1d1d1f;margin:24px}header{display:flex;justify-content:space-between;border-bottom:1px solid #ccc;padding-bottom:12px;margin-bottom:16px}.logo{max-width:130px;max-height:55px}.demo{font-weight:bold;color:#8a4b08;border:1px solid #d6a86a;padding:6px 9px;display:inline-block}summary{font-size:10px}summary ul{padding-left:18px}table{width:100%;border-collapse:collapse;font-size:10px}thead{display:table-header-group}th,td{padding:6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f1f4}tr{break-inside:avoid}@page{size:A4 landscape;margin:12mm}@media print{body{margin:0}}</style><header><div><h1>'+html(report.companyName)+'</h1><h2>'+html(report.title)+'</h2><p>'+html(report.periodLabel||'Berichtszeitraum: Gesamter Zeitraum bis heute')+' · Erstellt: '+html(germanDate(report.createdAt))+'</p>'+demo+(summary?'<section class="summary"><ul>'+summary+'</ul></section>':'')+'</div>'+logo+'</header><table><thead><tr>'+head+'</tr></thead><tbody>'+(body||'<tr><td colspan="'+report.columns.length+'">Keine Einträge für den Zeitraum.</td></tr>')+'</tbody></table></html>';
}
export function buildMaterialPdf(report, logoBuffer=null) {
  const doc=new PDFDocument({size:'A4',layout:'landscape',margins:{top:38,bottom:42,left:32,right:32},bufferPages:true});
  return new Promise((resolve,reject)=>{
    const chunks=[];doc.on('data',(c)=>chunks.push(c));doc.on('error',reject);doc.on('end',()=>resolve(Buffer.concat(chunks)));
    try {
      const widths=()=>{
        const total=doc.page.width-64,weights=pdfColumnWeights[report.kind]||report.columns.map(()=>1),sum=weights.reduce((a,b)=>a+b,0);
        return weights.map(weight=>total*weight/sum);
      };
      const drawHeader=()=>{
        if(report.companyName)doc.font('Helvetica-Bold').fontSize(15).fillColor('#1d1d1f').text(report.companyName,32,28,{width:doc.page.width-150});
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#1d1d1f').text(report.title,32,report.companyName?49:28);
        doc.font('Helvetica').fontSize(8).fillColor('#636366').text((report.periodLabel||'Berichtszeitraum: Gesamter Zeitraum bis heute')+' · Erstellt: '+germanDate(report.createdAt),32,report.companyName?66:47);
        if(logoBuffer){try{doc.image(logoBuffer,doc.page.width-120,24,{fit:[82,42]});}catch{}}
        if(report.summary?.lines?.length){
          doc.font('Helvetica-Bold').fontSize(7).fillColor('#242426').text(report.summary.lines.join('\n'),32,82,{width:doc.page.width-64,height:25,lineGap:1});
        }
        let y=report.summary?.lines?.length?110:89,x=32;const colWidths=widths();
        doc.font('Helvetica-Bold').fontSize(7).fillColor('#1d1d1f');
        report.columns.forEach((label,i)=>{doc.text(label,x,y,{width:colWidths[i]-5,height:30});x+=colWidths[i];});
        y+=32;doc.moveTo(32,y).lineTo(doc.page.width-32,y).strokeColor('#a1a1a6').stroke();return y+5;
      };
      let y=drawHeader();
      for(const row of report.rows){
        const colWidths=widths();
        const heights=row.map((v,i)=>doc.heightOfString(text(v)||'—',{width:colWidths[i]-7,font:'Helvetica',fontSize:7}));
        const h=Math.max(16,...heights)+5;
        if(y+h>doc.page.height-36){doc.addPage();y=drawHeader();}
        doc.font('Helvetica').fontSize(7).fillColor('#242426');
        let x=32;row.forEach((v,i)=>{doc.text(text(v)||'—',x,y,{width:colWidths[i]-7,height:h});x+=colWidths[i];});
        y+=h;doc.moveTo(32,y).lineTo(doc.page.width-32,y).strokeColor('#e5e5ea').stroke();
      }
      const range=doc.bufferedPageRange();
      for(let i=range.start;i<range.start+range.count;i++){
        doc.switchToPage(i);
        const bottom=doc.page.margins.bottom;
        doc.page.margins.bottom=0;
        const pageLabel=(report.isDemo?'DEMO · BEISPIELDOKUMENT · ':'')+'Seite '+(i+1)+' von '+range.count;
        doc.font('Helvetica').fontSize(8).fillColor('#636366').text(pageLabel,32,doc.page.height-25,{align:'right',width:doc.page.width-64});
        doc.page.margins.bottom=bottom;
      }
      doc.end();
    }catch(error){reject(error);}
  });
}
