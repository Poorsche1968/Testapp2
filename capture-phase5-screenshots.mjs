import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { sample } from './public/sample.js';

const root=resolve(new URL('..',import.meta.url).pathname.replace(/^\//,''));
const out=resolve(root,'Screenshots-Phase-5');
const host='http://127.0.0.1:4178';
const chrome='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const delay=(ms)=>new Promise(r=>setTimeout(r,ms));
const viewportList=[[320,568],[360,800],[390,844],[430,932],[568,320],[768,1024],[1024,768],[1440,900],[1920,1080]];
await mkdir(out,{recursive:true});
const web=spawn(process.execPath,[resolve(new URL('./demo.mjs',import.meta.url).pathname.replace(/^\//,''))],{
  windowsHide:true,stdio:'ignore',env:{...process.env,DEMO_PORT:'4178'},
});
let browser, socket, profile;
try{
  let healthy=false;
  for(let i=0;i<60;i++){
    try{const r=await fetch(host+'/api/config');if(r.ok){healthy=true;break;}}catch{}
    await delay(100);
  }
  if(!healthy)throw new Error('Demo server did not start on port 4178.');
  profile=await mkdtemp(join(tmpdir(),'werkraum-phase5-chrome-'));
  browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-extensions','--hide-scrollbars',
    '--remote-debugging-port=0','--remote-allow-origins=*',`--user-data-dir=${profile}`,'--force-color-profile=srgb',
    '--force-device-scale-factor=1','--no-first-run','--disable-background-networking','about:blank'],{windowsHide:true,stdio:'ignore'});
  let port;
  for(let i=0;i<80;i++){
    try{port=(await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];if(port)break;}catch{}
    await delay(100);
  }
  if(!port)throw new Error('Chrome DevTools did not start.');
  const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page=targets.find(x=>x.type==='page');
  if(!page)throw new Error('Chrome page target not found.');
  socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Chrome DevTools connection timed out.')),10000);
    socket.addEventListener('open',()=>{clearTimeout(t);resolve();},{once:true});socket.addEventListener('error',e=>{clearTimeout(t);reject(e);},{once:true});});
  let sequence=0;
  const pending=new Map();
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(message.id&&pending.has(message.id)){const p=pending.get(message.id);pending.delete(message.id);clearTimeout(p.timer);
      if(message.error)p.reject(Error(message.error.message));else p.resolve(message.result);}
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error(`CDP timeout: ${method}`));},15000);
    pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
  });
  const evaluate=async(expression)=>{
    const result=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.text||'Browser expression failed.');
    return result.result?.value;
  };
  const setViewport=async(width,height)=>{
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=650,
      screenWidth:width,screenHeight:height,...(width<=650?{screenOrientation:{type:width>height?'landscapePrimary':'portraitPrimary',angle:width>height?90:0}}:{})});
    await delay(250);
  };
  const navigate=async(url)=>{await cdp('Page.navigate',{url});await delay(800);};
  const resetData=async(overrides={})=>{
    const data=structuredClone(sample);
    Object.assign(data,overrides);
    const json=JSON.stringify(data);
    await evaluate(`localStorage.setItem('werkraum-demo-v1',${JSON.stringify(json)})`);
  };
  const goRoot=async(role='admin')=>{await navigate(`${host}/?role=${role}`);};
  const click=async(selector,label=selector)=>{
    const result=await evaluate(`(()=>{const x=document.querySelector(${JSON.stringify(selector)});if(!x)return 'missing';x.click();return 'ok'})()`);
    if(result!=='ok')throw Error(`Could not find ${label}`);
    await delay(450);
  };
  const clickVehicle=async(id,role='admin')=>{
    await goRoot(role);
    await click('[data-act="nav"][data-val="bus"]','vehicle navigation');
    await click(`[data-act="vehicle"][data-val="${id}"]`,`Details for vehicle ${id}`);
  };
  const shot=async(name,{width=1440,height=900,mobile=width<=650,overflowCheck=true}={})=>{
    await setViewport(width,height);
    await delay(350);
    const data=await cdp('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    const target=resolve(out,name);
    await writeFile(target,Buffer.from(data.data,'base64'));
    const info=await stat(target);
    if(info.size<3000)throw Error(`Screenshot looks incomplete: ${name}`);
    const metrics=await evaluate(`JSON.stringify({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth})`);
    const actual=JSON.parse(metrics);
    if(actual.width!==width||actual.height!==height)throw Error(`Unexpected viewport for ${name}: ${JSON.stringify(actual)}`);
    if(overflowCheck&&actual.scrollWidth>width+1)throw Error(`Horizontal overflow in ${name}: ${JSON.stringify(actual)}`);
    return {name,width,height,bytes:info.size,scrollWidth:actual.scrollWidth};
  };
  await cdp('Page.enable');await cdp('Runtime.enable');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  await setViewport(1440,900);
  await navigate(host+'/?role=admin');
  const captured=[];
  await click('[data-act="nav"][data-val="bus"]');
  captured.push(await shot('01-fahrzeuguebersicht-light.png'));
  await click('[data-act="theme"]','theme switch');
  captured.push(await shot('02-fahrzeuguebersicht-dark.png'));
  await click('[data-act="theme"]','theme switch');

  await clickVehicle('03');
  captured.push(await shot('04-fahrzeugdetail.png'));
  captured.push(await shot('07-kilometerentwicklung.png'));
  await click('[data-act="vehicleTab"][data-val="history"]','history tab');
  captured.push(await shot('05-fahrzeughistorie.png'));
  await click('[data-act="vehicleTab"][data-val="trips"]','trips tab');
  captured.push(await shot('06-fahrtenuebersicht.png'));
  await click('[data-act="vehicleTab"][data-val="maintenance"]','maintenance tab');
  captured.push(await shot('09-wartungsuebersicht.png'));
  captured.push(await shot('11-ueberfaellige-wartung.png'));
  await click('[data-act="saveMaintenance"]','new maintenance button');
  captured.push(await shot('10-wartung-erstellen.png'));
  await clickVehicle('03');
  await click('[data-act="vehicleTab"][data-val="documents"]','documents tab');
  captured.push(await shot('13-fahrzeugdokumente.png'));
  await click('[data-act="saveVehicleDocument"]','document upload button');
  captured.push(await shot('14-dokumenten-upload.png'));
  await clickVehicle('03');
  await click('[data-act="vehicleTab"][data-val="damage"]','damage tab');
  captured.push(await shot('15-schadenshistorie.png'));
  await click('[data-act="vehicleTab"][data-val="material"]','material tab');
  captured.push(await shot('16-fahrzeugmaterial.png'));
  await clickVehicle('03');
  await click('[data-act="saveVehicle"][data-val="03"]','edit vehicle button');
  captured.push(await shot('08-stammdaten-bearbeiten.png'));
  await clickVehicle('03');
  await click('[data-act="qr"]','print QR button');
  captured.push(await shot('17-qr-code-druckansicht.png'));

  await navigate(host+'/vehicle-example-overview.pdf');
  captured.push(await shot('18-fahrzeugbericht-pdf.png',{width:1440,height:900,overflowCheck:false}));
  const csv=(await readFile(resolve(root,'Beispielberichte-Phase-5','Fahrzeugbericht-overview.csv'),'utf8')).replace(/^\uFEFF/,'');
  const csvHtml='<!doctype html><html lang="de"><meta charset="utf-8"><title>CSV-Beispielbericht</title><style>body{margin:0;background:#f5f5f7;color:#1d1d1f;font:14px system-ui;padding:36px}main{max-width:1320px;margin:auto;background:white;border:1px solid #e5e5ea;border-radius:16px;padding:24px;overflow:hidden}h1{font-size:24px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.65 ui-monospace,Consolas,monospace;color:#333}</style><main><h1>Fahrzeugbericht-overview.csv</h1><p>UTF-8 mit BOM · Semikolon · Fiktive Beispieldaten</p><pre>'+csv.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</pre></main></html>';
  await navigate('data:text/html;base64,'+Buffer.from(csvHtml).toString('base64'));
  captured.push(await shot('19-csv-export.png'));

  await setViewport(390,844);await goRoot('employee');await click('[data-act="nav"][data-val="bus"]');
  captured.push(await shot('03-mobile-fahrzeuguebersicht.png',{width:390,height:844}));
  await click('[data-act="vehicle"][data-val="03"]','mobile vehicle detail');
  captured.push(await shot('20-mobile-fahrzeugdetail.png',{width:390,height:844}));

  const available=structuredClone(sample);available.vehicles.find(x=>x.id==='07').busy=false;available.active=null;
  await resetData(available);await goRoot('employee');await click('[data-act="nav"][data-val="bus"]');await click('[data-act="vehicle"][data-val="07"]');
  await click('[data-act="take"]','takeover wizard');
  captured.push(await shot('21-fahrzeuguebernahme-wizard.png'));

  const active=structuredClone(sample);active.vehicles.find(x=>x.id==='07').busy=true;
  active.active={id:'use-demo-active',vehicle:'07',km:37110,start:'2026-11-28T07:00:00.000Z',trip:null};
  await resetData(active);await goRoot('employee');await click('[data-act="nav"][data-val="bus"]');await click('[data-act="vehicle"][data-val="07"]');
  await click('[data-act="return"]','return wizard');
  captured.push(await shot('22-fahrzeugrueckgabe-wizard.png'));

  const archived=structuredClone(sample);const archivedVehicle=archived.vehicles.find(x=>x.id==='07');archivedVehicle.busy=false;archivedVehicle.adminState='archived';archived.active=null;
  await resetData(archived);await goRoot('admin');await click('[data-act="nav"][data-val="bus"]');await click('[data-act="vehicle"][data-val="07"]');
  captured.push(await shot('23-archiviertes-fahrzeug.png'));

  const blocked=structuredClone(sample);const blockedVehicle=blocked.vehicles.find(x=>x.id==='03');blockedVehicle.busy=false;blockedVehicle.adminState='blocked';blocked.active=null;
  await resetData(blocked);await goRoot('admin');await click('[data-act="nav"][data-val="bus"]');await click('[data-act="vehicle"][data-val="03"]');
  captured.push(await shot('12-gesperrtes-fahrzeug.png'));

  await resetData();await goRoot('admin');
  captured.push(await shot('24-aktualisiertes-dashboard.png'));
  await click('[data-act="nav"][data-val="bus"]');
  const matrix=[];
  for(const [width,height] of viewportList){
    await setViewport(width,height);
    matrix.push(await shot(`viewport-${width}x${height}.png`,{width,height}));
  }
  await writeFile(resolve(out,'Pruefmatrix.json'),JSON.stringify({primary:captured,viewports:matrix},null,2),'utf8');
  console.log(JSON.stringify({directory:out,primary:captured.length,viewports:matrix.length,captured,matrix},null,2));
}finally{
  try{socket?.close();}catch{}
  if(browser?.exitCode===null&&browser?.signalCode===null){
    const stopped=new Promise(resolve=>browser.once('exit',resolve));
    const killer=spawn('taskkill.exe',['/PID',String(browser.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
    await Promise.race([once(killer,'exit'),delay(3000)]);await Promise.race([stopped,delay(2500)]);
  }
  if(web.exitCode===null&&web.signalCode===null){
    const stopped=new Promise(resolve=>web.once('exit',resolve));
    web.kill();await Promise.race([stopped,delay(2500)]);
  }
  if(profile){
    const safe=resolve(profile),temp=resolve(tmpdir());
    if(safe.toLowerCase().startsWith((temp+sep).toLowerCase())&&safe.includes('werkraum-phase5-chrome-'))await rm(safe,{recursive:true,force:true});
  }
}
