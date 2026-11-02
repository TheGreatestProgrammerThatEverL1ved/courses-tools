import { build } from 'vite';
import { chromium } from 'playwright';
import { instrumentation } from '../preview-pc1/transform.mjs';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import { tmpdir,cpus } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
const root=import.meta.dirname,out=await mkdtemp(join(tmpdir(),'reserve-'));
let browser,server;
try {
  await build({configFile:false,root,plugins:[instrumentation()],worker:{plugins:()=>[instrumentation()]},build:{outDir:out,emptyOutDir:true,minify:false},logLevel:'warn'});
  server=createServer(async(req,res)=>{try {const p=join(out,req.url==='/'?'index.html':req.url);res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':'text/html');res.end(await readFile(p));}catch{res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  browser=await chromium.launch({executablePath:process.env.NNLAB_CHROMIUM||'/opt/google/chrome/chrome',headless:true});
  const page=await browser.newPage();page.on('pageerror',e=>console.error(e));
  page.on('console',m=>{if(m.type()==='info')console.error(m.text());});
  await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.reserve);
  const functionalOnly=process.argv.includes("--functional");
  const result=functionalOnly?await page.evaluate(async()=>({guards:await window.reserve.functional(),lifecycle:await window.reserve.lifecycle(),cold:await window.reserve.coldTrials()})):await page.evaluate(async()=>{
    const {trial}=window.reserve,v=(a,b,c,d)=>({xMin:a,xMax:b,yMin:c,yMax:d,width:800,height:600});
    const inputs=[['line','x-12',v(2,14,-12,4)],['square','x^2',v(-1,1,0,1)],['pole','1/x',v(-5,5,-8,8)],['sigmoid','\\operatorname{sigmoid}(1000000(x-0.123456789))',v(-5,5,-.1,1.1)]];
    const rows=[];
    for(const [name,source,o] of inputs) {
      const shift=n=>({...o,xMin:o.xMin+n*(o.xMax-o.xMin),xMax:o.xMax+n*(o.xMax-o.xMin)});
      const zoom=n=>{const cx=(o.xMin+o.xMax)/2,cy=(o.yMin+o.yMax)/2,dx=(o.xMax-o.xMin)*n/2,dy=(o.yMax-o.yMin)*n/2;return v(cx-dx,cx+dx,cy-dy,cy+dy);};
      const cases=[['smallPan',[o],shift(.1)],['mediumPan',[o],shift(.4)],['zoomOut',[o],zoom(1.5)],['zoomIn',[o],zoom(1/1.5)],['return',[o,shift(2)],o],['exhaust',[o],shift(2)],['jump',[o],shift(8)]];
      if(name==='square')cases.push(['Yexpand',[v(-1,1,0,.25)],o]);
      for(const [scenario,history,target] of cases) {
        console.info(`scenario ${name}/${scenario}`);
        for(const mode of ['B','H','C'])await trial(source,history,target,mode);
        for(let repeat=0;repeat<4;repeat++)for(const mode of repeat%2?['C','H','B']:['B','H','C'])rows.push({name,scenario,repeat,...await trial(source,history,target,mode)});
      }
    }
    return rows;
  });
  let paint;
  if(functionalOnly) {
    const {pngPixels}=await import('../../test/browser/painted-frame.mjs');
    paint=[];
    for(const mode of ['B','H','C','final']) {
      const geometry=await page.evaluate(mode=>window.reserve.paintCase(mode),mode);
      const path=`/tmp/preview-reserve-${mode}.png`;
      const image=pngPixels(await page.screenshot({path}));
      const red=image.matches({x:541,y:31,width:12,height:14},[255,0,0],60);
      if(mode==='B'?red!==0:red===0)throw Error('paint witness '+mode);
      paint.push({...geometry,red,path});
    }
  }
  console.log(JSON.stringify({paint,environment:{node:process.version,chrome:browser.version(),cpu:cpus()[0].model},rows:result},null,2));
} finally {await browser?.close();server?.close();await rm(out,{recursive:true,force:true});}
