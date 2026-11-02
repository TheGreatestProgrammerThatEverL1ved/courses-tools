import { build } from 'vite';
import { chromium } from 'playwright';
import { persistentInstrumentation } from '../preview-reserve/persistent-transform.mjs';
import { mkdtemp,rm,readFile,open,mkdir } from 'node:fs/promises';
import { tmpdir,homedir,cpus } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const kind=['functional','null','final','lifecycle','checks','retention'].find(k=>process.argv.includes(`--${k}`));
if(!kind)throw Error('choose --functional, --null, --final --control summary.json, or --lifecycle');
const repository=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
const sourceFiles=execFileSync('git',['ls-files','tools/neural-network-lab/src','tools/neural-network-lab/experiments/preview-completed','tools/neural-network-lab/experiments/preview-reserve/persistent-transform.mjs','package.json','package-lock.json','tools/neural-network-lab/package.json'],{encoding:'utf8'}).trim().split('\n')
  .filter(p=>!p.endsWith('.md')||p.endsWith('/METHOD.md'));
const sources={};for(const file of sourceFiles)sources[file]=createHash('sha256').update(await readFile(join(repository,file))).digest('hex');
const provenance={head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sources,
  sourceHash:createHash('sha256').update(JSON.stringify(sources)).digest('hex')};
if(kind==='final') {
  const flag=process.argv.indexOf('--control');if(flag<0)throw Error('G1 final needs --control');
  const control=JSON.parse(await readFile(process.argv[flag+1],'utf8'));
  if(control.method!=='G1'||control.refinement!=='G1-R'||control.kind!=='null'||control.rows!==96||control.suitable!==true)throw Error('unsuitable G1 null control');
  if(control.provenance?.sourceHash!==provenance.sourceHash)throw Error('G1-R control source mismatch');
}
const directory=join(homedir(),'.local/state/courses-tools-preview-completed-refined');await mkdir(directory,{recursive:true});
const lockPath=join(directory,'runner.lock'),lock=await open(lockPath,'wx');await lock.writeFile(String(process.pid));
const root=import.meta.dirname,out=await mkdtemp(join(tmpdir(),'completed-'));let browser,server;
try {
  await build({configFile:false,root,plugins:[persistentInstrumentation()],worker:{plugins:()=>[persistentInstrumentation()]},build:{outDir:out,emptyOutDir:true,minify:false},logLevel:'warn'});
  server=createServer(async(req,res)=>{try{const p=join(out,req.url==='/'?'index.html':req.url);res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':'text/html');res.end(await readFile(p));}catch{res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  browser=await chromium.launch({executablePath:process.env.NNLAB_CHROMIUM||'/opt/google/chrome/chrome',headless:true});
  const page=await browser.newPage({viewport:{width:820,height:620}});page.on('pageerror',e=>console.error(e));
  page.on('console',m=>{if(m.type()==='info')console.error(m.text());});
  await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.completed?.functional);
  const data=await page.evaluate(kind=>kind==='functional'?window.completed.functional():kind==='checks'?window.completed.checks():kind==='retention'?window.completed.retention().then(retention=>({retention})):kind==='lifecycle'?window.completed.lifecycle().then(lifecycle=>({lifecycle})):window.completed.series(kind),kind);
  const paint=[];
  if(kind==='functional') {
    const {pngPixels}=await import('../../test/browser/painted-frame.mjs');
    const witness=await page.evaluate(async()=>{
      const api=window.completed,preview=api.finishingPaint;
      if(!preview)throw Error('far preview witness missing');
      const v=preview.viewport,segment=preview.extra.find(s=>s.length>1&&s.at(-1)[0]>20),x=(Math.max(20,segment[0][0])+segment.at(-1)[0])/2,y=x-12;
      const c=new api.CompletedGesture(api.observedLane(),'B',api.draw);
      try {await api.warm(c,{name:'line',source:'x-12',viewport:v});window.completed.paintFrames={preview,final:c.base.segments};}
      finally {c.dispose();}
      return {x,y,px:(x-v.xMin)*v.width/(v.xMax-v.xMin),py:(v.yMax-y)*v.height/(v.yMax-v.yMin),viewport:v,originId:preview.origin.requestId};
    });
    for(const mode of ['B','G1','finish','final']) {
      await page.evaluate(mode=>{const {preview,final}=window.completed.paintFrames;window.completed.draw(mode==='B'?preview.baseline:['G1','finish'].includes(mode)?preview.segments:final,preview.viewport);},mode);
      const path=join(directory,`G1-${mode}.png`),pixels=pngPixels(await page.screenshot({path}));
      const red=pixels.matches({x:witness.px-6,y:witness.py-7,width:12,height:14},[255,0,0],60);
      if(mode==='B'?red!==0:red===0)throw Error(`far pixel oracle ${mode}: ${red}`);
      paint.push({mode,red,path,witness});
    }
  }
  console.log(JSON.stringify({method:'G1',refinement:'G1-R',kind,provenance,environment:{node:process.version,chrome:browser.version(),cpu:cpus()[0].model},...data,paint},null,2));
} finally {await browser?.close();server?.close();await rm(out,{recursive:true,force:true});await lock.close();await rm(lockPath);}
