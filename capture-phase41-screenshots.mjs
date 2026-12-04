import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const checkout=dirname(fileURLToPath(import.meta.url)),root=resolve(checkout,'..');
const screenshotDir=resolve(root,'Screenshots-Phase-4.1');
const reportDir=resolve(root,'Beispielberichte-Phase-4.1');
const chrome='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const demo=pathToFileURL(resolve(root,'Werkraum-Demo.html'));
await mkdir(screenshotDir,{recursive:true});
const views=[
  ['01-arbeitsauftraege-light.png',1440,900,{role:'admin',view:'work',workView:'orders',day:'2026-11-26',theme:'light'}],
  ['02-arbeitsauftraege-dark.png',1440,900,{role:'admin',view:'work',workView:'orders',day:'2026-11-26',theme:'dark'}],
  ['03-mobile-arbeitsauftraege.png',320,568,{role:'employee',view:'work',workView:'orders',day:'2026-11-26'}],
  ['04-auftrag-erstellen.png',1024,768,{role:'admin',view:'work',workView:'orders',day:'2026-11-26'}],
  ['05-mitarbeiterzuweisung.png',768,1024,{role:'admin',view:'work',workView:'orders',day:'2026-11-26',order:'j1'}],
  ['06-taetigkeit-hinzufuegen.png',390,2600,{role:'employee',view:'work',workView:'orders',day:'2026-11-26'}],
  ['07-taetigkeit-bearbeiten.png',430,2600,{role:'employee',view:'work',workView:'orders',day:'2026-11-26',activity:'activity-demo-1'}],
  ['08-verfuegbare-arbeitszeit.png',360,2600,{role:'employee',view:'work',workView:'orders',day:'2026-11-26'}],
  ['09-ueberzuordnung-und-fehlermeldung.png',375,2600,{role:'employee',view:'work',workView:'orders',day:'2026-11-25'}],
  ['10-arbeitszeit-vollstaendig-zugeordnet.png',834,1600,{role:'employee',view:'work',workView:'orders',day:'2026-11-27'}],
  ['11-nicht-zugeordnete-arbeitszeit.png',568,320,{role:'employee',view:'work',workView:'orders',day:'2026-11-26'}],
  ['12-monatliche-stundenuebersicht.png',1920,1080,{role:'admin',view:'work',workView:'reports',day:'2026-11-26'}],
  ['13-export-und-druck.png',1440,900,{role:'admin',view:'work',workView:'reports',day:'2026-11-26'}],
  ['18-administrative-mitarbeiteruebersicht.png',1024,768,{role:'admin',view:'work',workView:'team',day:'2026-11-26'}],
  ['19-monatsabschluss.png',1440,3200,{role:'admin',view:'work',workView:'reports',day:'2026-11-26',report:'1'}],
  ['20-aenderungsprotokoll.png',1440,900,{role:'admin',view:'work',workView:'audit',day:'2026-11-26'}],
];
async function capture(name,width,height,params){
  const url=new URL(demo);for(const [key,value] of Object.entries(params))url.searchParams.set(key,value);
  const target=resolve(screenshotDir,name);
  const profile=resolve(screenshotDir,'.chrome-profile-'+name.replaceAll('.','-'));
  const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-extensions','--hide-scrollbars',
    '--remote-debugging-port=0','--remote-allow-origins=*',`--user-data-dir=${profile}`,
    '--allow-file-access-from-files','--force-color-profile=srgb','--force-device-scale-factor=1',
    '--no-first-run','--disable-background-networking','about:blank'],{windowsHide:true,stdio:'ignore'});
  let socket;
  try{
    let port;
    for(let attempt=0;attempt<60;attempt++){
      try{port=(await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];if(port)break;}
      catch{}
      await new Promise((resolve)=>setTimeout(resolve,100));
    }
    if(!port)throw new Error(`Chrome DevTools did not start for ${name}`);
    const response=await fetch(`http://127.0.0.1:${port}/json/list`);
    if(!response.ok)throw new Error(`Chrome DevTools HTTP ${response.status} for ${name}`);
    const page=(await response.json()).find((item)=>item.type==='page');
    if(!page)throw new Error(`Chrome page target not found for ${name}`);
    socket=new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error(`Chrome DevTools connection timed out for ${name}`)),10000);
      socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
      socket.addEventListener('error',(error)=>{clearTimeout(timer);reject(error);},{once:true});
    });
    let sequence=0,loadedResolve;
    const pending=new Map(),loaded=new Promise((resolve)=>{loadedResolve=resolve;});
    socket.addEventListener('message',(event)=>{
      const message=JSON.parse(event.data);
      if(message.method==='Page.loadEventFired')loadedResolve();
      if(message.id&&pending.has(message.id)){
        const item=pending.get(message.id);pending.delete(message.id);clearTimeout(item.timer);
        if(message.error)item.reject(new Error(message.error.message));else item.resolve(message.result);
      }
    });
    const cdp=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Chrome DevTools ${method} timed out for ${name}`));},10000);
      pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
    });
    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=650,
      screenWidth:width,screenHeight:height,...(width<=650?{screenOrientation:{type:width>height?'landscapePrimary':'portraitPrimary',angle:width>height?90:0}}:{})});
    await cdp('Page.navigate',{url:url.href});
    let loadTimer;
    await Promise.race([loaded,new Promise((resolve)=>{loadTimer=setTimeout(resolve,5000);})]);
    clearTimeout(loadTimer);
    await new Promise((resolve)=>setTimeout(resolve,900));
    const [imageData,metrics]=await Promise.all([
      cdp('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false}),
      cdp('Runtime.evaluate',{expression:'JSON.stringify({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth})',returnByValue:true}),
    ]);
    await writeFile(target,Buffer.from(imageData.data,'base64'));
    const info=await stat(target);if(info.size<3000)throw new Error(`Screenshot looks incomplete: ${name} (${info.size} bytes)`);
    const viewport=JSON.parse(metrics.result.value);
    return {name,width,height,actualWidth:viewport.width,actualHeight:viewport.height,scrollWidth:viewport.scrollWidth,bytes:info.size};
  }finally{
    try{socket?.close();}catch{}
    if(child.exitCode===null&&child.signalCode===null){
      const stopped=new Promise((resolve)=>child.once('exit',resolve));
      const killer=spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
      await Promise.race([once(killer,'exit'),new Promise((resolve)=>setTimeout(resolve,3000))]);
      await Promise.race([stopped,new Promise((resolve)=>setTimeout(resolve,2000))]);
    }
    let removed=false;
    for(let attempt=0;attempt<20&&!removed;attempt++){
      try{await rm(profile,{recursive:true,force:true});removed=true;}
      catch(error){if(!['EBUSY','EPERM'].includes(error.code)||attempt===19)throw error;await new Promise((resolve)=>setTimeout(resolve,200));}
    }
  }
}
const csv=await readFile(resolve(reportDir,'Beispiel-Arbeitszeitbericht.csv'),'utf8');
const csvHtml='<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CSV-Arbeitszeitbericht</title><style>body{margin:0;background:#f5f5f7;color:#1d1d1f;font:14px system-ui;padding:36px}main{max-width:1320px;margin:auto;background:white;border:1px solid #e5e5ea;border-radius:16px;padding:24px;overflow:hidden}h1{font-size:24px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.65 ui-monospace,Consolas,monospace;color:#333}</style><main><h1>Beispiel-Arbeitszeitbericht.csv</h1><pre>'+csv.replace(/^\uFEFF/,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</pre></main></html>';
const csvPreview=resolve(screenshotDir,'.csv-preview.html');
await writeFile(csvPreview,csvHtml,'utf8');
try{
  const csvURL=pathToFileURL(csvPreview);
  const url=new URL(csvURL);const target=resolve(screenshotDir,'17-csv-export.png');
  const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-extensions','--hide-scrollbars',
    '--force-color-profile=srgb','--force-device-scale-factor=1','--no-first-run','--disable-background-networking',
    '--window-size=1440,900','--virtual-time-budget=5000',`--screenshot=${target}`,url.href],{windowsHide:true,stdio:'ignore'});
  const [code,signal]=await once(child,'exit');if(code!==0)throw new Error(`CSV screenshot failed: ${signal||code}`);
  const info=await stat(target);if(info.size<3000)throw new Error(`CSV screenshot looks incomplete (${info.size} bytes)`);
  views.splice(13,0,['17-csv-export.png',1440,900,{}]);
}finally{await unlink(csvPreview).catch(()=>{});}
const captured=[];
for(const [name,width,height,params] of views){
  if(name==='17-csv-export.png'){
    captured.push({name,width,height,bytes:(await stat(resolve(screenshotDir,name))).size});
    continue;
  }
  captured.push(await capture(name,width,height,params));
}
const viewportChecks=[
  ['viewport-360x800.png',360,800,{role:'employee',view:'work',workView:'orders',day:'2026-11-26'}],
  ['viewport-375x667.png',375,667,{role:'employee',view:'work',workView:'orders',day:'2026-11-25'}],
  ['viewport-390x844.png',390,844,{role:'employee',view:'work',workView:'orders',day:'2026-11-26'}],
  ['viewport-430x932.png',430,932,{role:'employee',view:'work',workView:'orders',day:'2026-11-26'}],
  ['viewport-834x1112.png',834,1112,{role:'admin',view:'work',workView:'orders',day:'2026-11-26'}],
];
const viewportCaptured=[];
for(const [name,width,height,params] of viewportChecks)viewportCaptured.push(await capture(name,width,height,params));
console.log(JSON.stringify({directory:screenshotDir,primary:captured.length+3,additionalViewports:viewportCaptured.length,captured,viewportCaptured},null,2));
