const pdfMargin=40, pageBottom=760, pageWidth=515;
const pdfDay=(key)=>key?key.split('-').reverse().join('.'):'—';
const pdfTime=(value)=>value?new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}).format(new Date(value)):'—';
const pdfHours=(ms)=>ms==null?'—':(ms<0?'−':'')+Math.floor(Math.abs(ms)/3600000)+' Std. '+String(Math.floor(Math.abs(ms)/60000)%60).padStart(2,'0')+' Min.';
const pdfShortHours=(ms)=>ms==null?'—':(ms<0?'−':'')+new Intl.NumberFormat('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.abs(ms)/3600000)+' h';
const pdfMinutes=(mins)=>mins==null?'—':Math.floor(Math.abs(mins)/60)+' Std. '+String(Math.abs(mins)%60).padStart(2,'0')+' Min.';
const textValue=(value)=>value==null||value===''?'—':String(value);
const pdfDateKey=(value)=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map((item)=>[item.type,item.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

function periodFigures(person,report){
  const days=person.days||[],cutoff=report.now?pdfDateKey(report.now):report.to;
  const dueDays=days.filter((day)=>day.day<cutoff);
  const knownTarget=(selected)=>selected.length&&selected.every((day)=>day.target!=null)?selected.reduce((sum,day)=>sum+day.target,0):null;
  const completeDays=days.filter((day)=>day.status==='complete').length;
  const futureDays=days.filter((day)=>day.status==='future').length;
  const openDays=days.filter((day)=>['missing','unclosed','running','empty'].includes(day.status)).length;
  const modelMissing=days.some((day)=>day.target==null);
  return {monthTarget:knownTarget(days),dueTarget:dueDays.length?knownTarget(dueDays):0,completeDays,futureDays,openDays,
    incomplete:modelMissing||futureDays>0||openDays>0||person.total?.partial===true};
}

function line(doc,x,y,width,color='#d5d5d9'){
  doc.save().strokeColor(color).moveTo(x,y).lineTo(x+width,y).stroke().restore();
}
function header(doc,person,report,kind,logo){
  if(logo)try{doc.save().image(logo,pdfMargin,24,{fit:[70,32]}).restore();}catch{}
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#4a4a4c').text('ZEITERFASSUNG – FAHRTENBUCH',logo?pdfMargin+82:pdfMargin,26,{width:pageWidth-(logo?82:0)});
  if(report.companyName)doc.font('Helvetica').fontSize(8).fillColor('#4a4a4c').text(report.companyName,pdfMargin+300,27,{width:pageWidth-300,align:'right'});
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#1d1d1f').text(kind==='time'?'Monatlicher Arbeitszeitnachweis':kind==='activity'?'Tätigkeitsnachweis':'Arbeitszeit- und Tätigkeitsnachweis',pdfMargin,48,{width:pageWidth});
  doc.font('Helvetica').fontSize(9).fillColor('#333').text('Mitarbeiter/in: '+textValue(person.name),pdfMargin,72,{width:260});
  doc.text('Berichtszeitraum: '+pdfDay(report.from)+' – '+pdfDay(report.to),pdfMargin+270,72,{width:245,align:'right'});
  doc.fontSize(7.5).fillColor('#555').text('Konto-ID: '+textValue(person.id),pdfMargin,86,{width:260});
  doc.text('Erstellt: '+new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'}).format(new Date(report.now)),pdfMargin+270,86,{width:245,align:'right'});
  line(doc,pdfMargin,102,pageWidth,'#9b9ba0');
  return 113;
}
function tableHeader(doc,y,columns){
  doc.font('Helvetica-Bold').fontSize(7.3).fillColor('#111');
  columns.forEach((col)=>doc.text(col.label,pdfMargin+col.x,y+4,{width:col.w-5,height:25,align:col.align||'left'}));
  line(doc,pdfMargin,y+29,pageWidth,'#808085');
  return y+32;
}
function drawTableRow(doc,y,columns,values,{fontSize=7.2,fill='#fff',minHeight=23,padding=8}={}){
  const h=tableRowHeight(doc,columns,values,fontSize,minHeight,padding);
  if(y+h>pageBottom)return null;
  doc.font('Helvetica').fontSize(fontSize).fillColor('#111');
  doc.save().fillColor(fill).rect(pdfMargin,y,pageWidth,h).fill().restore();
  columns.forEach((col,i)=>doc.text(textValue(values[i]),pdfMargin+col.x,y+4,{width:col.w-6,align:col.align||'left'}));
  line(doc,pdfMargin,y+h,pageWidth,'#dddddf');
  return y+h;
}
function tableRowHeight(doc,columns,values,fontSize,minHeight,padding=8){
  doc.font('Helvetica').fontSize(fontSize);
  const heights=columns.map((col,i)=>doc.heightOfString(textValue(values[i]),{width:col.w-6,align:col.align||'left'}));
  return Math.max(minHeight,...heights)+padding;
}
const timeColumns=[
  {label:'Datum',x:0,w:56},{label:'Tag',x:56,w:27},{label:'Von',x:83,w:40},{label:'Bis',x:123,w:40},
  {label:'Pause',x:163,w:38},{label:'Netto',x:201,w:43},{label:'Tätigkeit',x:244,w:43},{label:'Offen',x:287,w:43},
  {label:'Soll',x:330,w:36},{label:'Saldo',x:366,w:41},{label:'Status / Hinweis',x:407,w:108},
];
const activityColumns=[
  {label:'Datum',x:0,w:50},{label:'Nr.',x:50,w:58},{label:'Arbeitsauftrag',x:108,w:111},{label:'Tätigkeitsbeschreibung',x:219,w:196},
  {label:'Dauer',x:415,w:100,align:'right'},
];
function periodSummary(doc,y,person,report,kind){
  const total=person.total||{};
  if(y+230>pageBottom){doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});y=header(doc,person,report,kind,null);}
  const figures=periodFigures(person,report);
  line(doc,pdfMargin,y,pageWidth,'#777');y+=12;
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111').text('Zusammenfassung',pdfMargin,y);y+=17;
  doc.font('Helvetica').fontSize(8.5);
  const rows=[
    ['Nettoarbeitszeit',pdfHours(total.working)],['Sollzeit im gesamten Berichtszeitraum',pdfHours(figures.monthTarget)],
    ['Bisher fällige Sollzeit (bis Vortag)',pdfHours(figures.dueTarget)],
    ['Vorläufiger Stundensaldo (nur vollständige Tage)',pdfHours(total.balance)],['Erfasste Pause',pdfHours(total.manualPause)],
    ['Zugeordnete Tätigkeiten',pdfMinutes(total.assignedMinutes)],['Nicht zugeordnete Arbeitszeit',pdfMinutes(total.availableMinutes)],
  ];
  for(const [label,value] of rows){doc.text(label,pdfMargin,y,{width:230});doc.text(value,pdfMargin+245,y,{width:200,align:'right'});y+=13;}
  if(total.overAssignedMinutes){doc.fillColor('#9e2900').font('Helvetica-Bold').text('Konflikt: Tätigkeiten sind um '+pdfMinutes(total.overAssignedMinutes)+' überzugeordnet.',pdfMargin,y,{width:pageWidth});y+=14;}
  const state=`Berichtszeitraum ${figures.incomplete?'UNVOLLSTÄNDIG':'vollständig'} · ${figures.completeDays} vollständig erfasst · ${figures.openDays} fehlend/laufend/unvollständig · ${figures.futureDays} zukünftig.`;
  doc.fillColor(figures.incomplete?'#8a4200':'#444').font(figures.incomplete?'Helvetica-Bold':'Helvetica').fontSize(7.5).text(state,pdfMargin,y,{width:pageWidth});y+=12;
  if(figures.incomplete){
    doc.fillColor('#555').font('Helvetica').fontSize(7.2).text('Unvollständige Tage und nicht hinterlegte Sollmodelle werden nicht als Minusstunden verrechnet. Der Saldo enthält nur vollständig erfasste Tage.',pdfMargin,y,{width:pageWidth});
    y+=14;
  }
  doc.fillColor('#444').font('Helvetica').fontSize(7.5).text('Arbeitszeit stammt aus serverseitig bestätigten Zeitereignissen. Tätigkeitszeiten sind manuelle Dokumentation. Stundensalden sind vorläufig; Abwesenheiten und Feiertagsgutschriften können fehlen.',pdfMargin,y,{width:pageWidth});
  y+=28;
  doc.font('Helvetica').fontSize(8).text('Unterschrift Mitarbeiter/in: ______________________________',pdfMargin,y,{width:250});
  doc.text('Unterschrift Vorgesetzte/r: _____________________________',pdfMargin+265,y,{width:250});
}
export function renderWorkPdf(doc,report,kind='combined',logo=null){
  const people=report.people||[];
  for(const [index,person] of people.entries()){
    if(index)doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});
    else if(!doc.page)doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});
    let y=header(doc,person,report,kind,logo);
    if(kind==='time'||kind==='combined'){
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#111').text('Arbeitszeit · automatisch erfasst',pdfMargin,y);y+=16;
      y=tableHeader(doc,y,timeColumns);
      for(const day of person.days){
        const corrections=(person.corrections||[]).filter((item)=>item.day===day.day).map((item)=>item.status==='open'?'Offener Korrekturantrag':item.status==='approved'?'Korrigiert':'Korrektur abgelehnt').join(', ');
        const weekday=new Intl.DateTimeFormat('de-DE',{weekday:'short',timeZone:'UTC'}).format(new Date(day.day+'T12:00:00Z'));
        const status=day.overAssignedMinutes?`Überzuordnung ${day.overAssignedMinutes} Min.`:[day.status==='complete'?'Erfasst':day.status==='running'?'Läuft':day.status==='missing'?'Eintrag fehlt':day.status==='future'?'Zukünftig':day.status==='unclosed'?'Unvollständig':day.status==='free'?'Sollfrei':'Keine Einträge',corrections].filter(Boolean).join(' · ');
        const hasRecords=day.hasRecords??(day.working>0||day.gross>0||day.start||day.end||day.status==='complete');
        const values=[pdfDay(day.day),weekday,pdfTime(day.start),pdfTime(day.end),hasRecords?Math.floor((day.manualPause||0)/60000)+' Min.':'—',
          hasRecords?pdfShortHours(day.working):'—',
          pdfShortHours((day.assignedMinutes??(day.activities||[]).reduce((sum,item)=>sum+(item.minutes||0),0))*60000),
          hasRecords?pdfShortHours(Math.max(0,day.unassignedMinutes??day.availableMinutes??0)*60000):'—',
          pdfShortHours(day.target),pdfShortHours(day.balance),status];
        let next=drawTableRow(doc,y,timeColumns,values,{minHeight:17,padding:5});
        if(next===null){doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});y=header(doc,person,report,kind,null);doc.font('Helvetica-Bold').fontSize(9).text('Arbeitszeit · Fortsetzung',pdfMargin,y);y=tableHeader(doc,y+15,timeColumns);next=drawTableRow(doc,y,timeColumns,values,{minHeight:17,padding:5});}
        y=next;
      }
    }
    if(kind==='activity'||kind==='combined'){
      if(kind==='combined'){
        const first=person.activities?.[0],firstValues=first?[pdfDay(first.day),first.jobNumber||'—',first.jobLabel||'Sonstige Tätigkeit',first.description,pdfMinutes(first.minutes)]:null;
        const firstHeight=firstValues?tableRowHeight(doc,activityColumns,firstValues,7.1,18,5):0;
        if(y+18+16+32+firstHeight>pageBottom){doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});y=header(doc,person,report,kind,null);}
      }
      y+=kind==='combined'?18:0;
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#111').text('Tätigkeiten · manuell dokumentiert',pdfMargin,y);y+=16;
      y=tableHeader(doc,y,activityColumns);
      const byJob=new Map();
      for(const item of person.activities||[]){
        const job=[item.jobNumber,item.jobLabel].filter(Boolean).join(' · ')||'Sonstige Tätigkeit';
        byJob.set(job,(byJob.get(job)||0)+item.minutes);
        const values=[pdfDay(item.day),item.jobNumber||'—',item.jobLabel||'Sonstige Tätigkeit',item.description,pdfMinutes(item.minutes)];
        let next=drawTableRow(doc,y,activityColumns,values,{fontSize:7.1,minHeight:18,padding:5});
        if(next===null){doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});y=header(doc,person,report,kind,null);doc.font('Helvetica-Bold').fontSize(9).text('Tätigkeiten · Fortsetzung',pdfMargin,y);y=tableHeader(doc,y+15,activityColumns);next=drawTableRow(doc,y,activityColumns,values,{fontSize:7.1,minHeight:18,padding:5});}
        y=next;
      }
      if(byJob.size){
        if(y+28>pageBottom){doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});y=header(doc,person,report,kind,null);}
        y+=10;doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Summen pro Arbeitsauftrag',pdfMargin,y);y+=14;
        for(const [job,minutes] of byJob){if(y+16>pageBottom){doc.addPage({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin}});y=header(doc,person,report,kind,null);}
          doc.font('Helvetica').fontSize(8).text(job,pdfMargin,y,{width:400});doc.text(pdfMinutes(minutes),pdfMargin+405,y,{width:110,align:'right'});y+=13;}
      }
    }
    periodSummary(doc,y+10,person,report,kind);
  }
  const range=doc.bufferedPageRange();
  for(let i=range.start;i<range.start+range.count;i++){
    doc.switchToPage(i);doc.font('Helvetica').fontSize(7).fillColor('#666').text('Zeiterfassung – Fahrtenbuch · Seite '+(i+1)+' von '+range.count,pdfMargin,775,{width:pageWidth,align:'right',lineBreak:false});
  }
}

export function browserWorkPdf(report,kind='combined'){
  const PDFDocument=globalThis.PDFDocument||globalThis.pdfkit?.PDFDocument;
  if(!PDFDocument)throw Error('Die PDF-Bibliothek ist in der Demo nicht geladen.');
  const doc=new PDFDocument({size:'A4',margins:{top:32,bottom:50,left:pdfMargin,right:pdfMargin},bufferPages:true});
  return new Promise((resolve,reject)=>{
    const chunks=[];doc.on('data',(chunk)=>chunks.push(chunk));doc.on('error',reject);
    doc.on('end',()=>resolve(new Blob(chunks,{type:'application/pdf'})));
    renderWorkPdf(doc,report,kind);doc.end();
  });
}
