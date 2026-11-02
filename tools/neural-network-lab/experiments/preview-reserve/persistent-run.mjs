import { build } from 'vite';
import { chromium } from 'playwright';
import { persistentInstrumentation } from './persistent-transform.mjs';
import { mkdtemp, rm, readFile, open, mkdir } from 'node:fs/promises';
import { tmpdir, cpus, homedir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
const kind = ['null','final','functional','details','navigation','exhausted'].find(k=>process.argv.includes(`--${k}`));
if (!kind) throw Error('choose --null, --final --control summary.json, --functional, --details, --navigation, or --exhausted');
if (kind === 'final') {
  const flag=process.argv.indexOf('--control');
  if(flag<0)throw Error('L1 final requires --control');
  const control=JSON.parse(await readFile(process.argv[flag+1],'utf8'));
  if(control.method!=='L1'||control.kind!=='null'||control.rows!==144||control.suitable!==true)throw Error('unsuitable L1 null control');
}
const rawDirectory=join(homedir(),'.local/state/courses-tools-preview-persistent');
await mkdir(rawDirectory,{recursive:true});
const lockPath=join(rawDirectory,'runner.lock'), lock=await open(lockPath,'wx');
await lock.writeFile(String(process.pid));
const root=import.meta.dirname, out=await mkdtemp(join(tmpdir(),'reserve-persistent-'));
let browser, server;
try {
  await build({configFile:false,root,plugins:[persistentInstrumentation()],worker:{plugins:()=>[persistentInstrumentation()]},
    build:{outDir:out,emptyOutDir:true,minify:false,rollupOptions:{input:join(root,'persistent.html')}},logLevel:'warn'});
  server=createServer(async(req,res)=>{try {
    const path=join(out,req.url==='/'?'persistent.html':req.url);
    res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':'text/html');res.end(await readFile(path));
  } catch {res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  browser=await chromium.launch({executablePath:process.env.NNLAB_CHROMIUM||'/opt/google/chrome/chrome',headless:true});
  const page=await browser.newPage({viewport:{width:820,height:620}});
  page.on('pageerror',error=>console.error(error));
  page.on('console',message=>{if(message.type()==='info')console.error(message.text());});
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(()=>window.persistent?.functional);
  const data=await page.evaluate(kind=>['functional','details','navigation','exhausted'].includes(kind)?window.persistent[kind]():window.persistent.series(kind),kind);
  const paint=[];
  if(kind==='functional') {
    const {pngPixels}=await import('../../test/browser/painted-frame.mjs');
    for(const mode of ['B','H','final']) {
      const geometry=await page.evaluate(mode=>window.persistent.paint(mode),mode);
      const path=join(rawDirectory,`L1-${mode}.png`),pixels=pngPixels(await page.screenshot({path}));
      // Independent analytic witness (15,3) -> (546.67,37.5), beyond B xMax=14.
      const red=pixels.matches({x:541,y:31,width:12,height:14},[255,0,0],60);
      if(mode==='B'?red!==0:red===0)throw Error(`L1 paint witness ${mode}: ${red}`);
      paint.push({...geometry,red,path});
    }
  }
  console.log(JSON.stringify({method:'L1',kind,environment:{node:process.version,chrome:browser.version(),cpu:cpus()[0].model},...data,paint},null,2));
} finally {await browser?.close();server?.close();await rm(out,{recursive:true,force:true});await lock.close();await rm(lockPath);}
