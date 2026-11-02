import assert from 'node:assert/strict';
import { build } from 'vite';
import config from '../../../vite.config.ts';
import { createToolServer } from '../../../../../server.mjs';
import { mkdtemp,rm,readdir,readFile,writeFile,mkdir } from 'node:fs/promises';
import { tmpdir,homedir } from 'node:os';
import { join,resolve } from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { observeWorkers } from '../../../test/browser/worker-observer.mjs';
import { input } from '../../../test/browser/plot-helpers.mjs';
const temporary=await mkdtemp(join(tmpdir(),'g1r-ordinary-'));let server,browser;
const result={ordinaryConfig:true,markers:[],errors:[]};
try {
  await build({...config,configFile:false,root:resolve(import.meta.dirname,'../../..'),logLevel:'warn',build:{...config.build,outDir:join(temporary,'normal/dist'),emptyOutDir:true}});
  let count=0;
  async function scan(directory) {for(const item of await readdir(directory,{withFileTypes:true})) {
    const path=join(directory,item.name);if(item.isDirectory())await scan(path);
    else if(/\.(js|html|css)$/.test(item.name)) {count++;const text=await readFile(path,'utf8');for(const marker of ['g1r-mode','G1-R','pilot-build','physical-build','policy-fence'])assert.ok(!text.includes(marker),'ordinary asset contains '+marker);}
  }}
  await scan(join(temporary,'normal/dist'));result.inspectedAssets=count;
  server=await createToolServer({tool:'normal',toolsDirectory:temporary});server.listen(0,'127.0.0.1');await once(server,'listening');
  browser=await chromium.launch({executablePath:'/opt/google/chrome/chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1366,height:900}});page.on('pageerror',e=>result.errors.push(e.message));await observeWorkers(page);
  await page.addInitScript(()=>{
    window.__normalHeld=[];window.__normalHold=false;const Native=window.Worker;
    window.Worker=class extends Native {
      addEventListener(type,listener,options) {
        if(type!=='message')return super.addEventListener(type,listener,options);
        this.bindings??=new Map();const wrapper=e=>{const deliver=()=>typeof listener==='function'?listener.call(this,e):listener.handleEvent(e);if(window.__normalHold&&e.data.type==='result')window.__normalHeld.push(deliver);else deliver();};
        this.bindings.set(listener,wrapper);super.addEventListener(type,wrapper,options);
      }
      removeEventListener(type,listener,options){super.removeEventListener(type,this.bindings?.get(listener)??listener,options);this.bindings?.delete(listener);}
    };
  });
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('math-field').waitFor();
  assert.equal(await page.locator('#g1r-mode,#recorder-bar').count(),0);assert.equal(await page.evaluate(()=>typeof window.__g1Pilot),'undefined');
  await input(page,'x-12');await page.waitForFunction(()=>['ready','partial'].includes(document.querySelector('.plot-panel').dataset.phase));
  const origin=await page.evaluate(()=>window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result'&&r.geometry).at(-1).requestId);
  await page.evaluate(()=>window.__normalHold=true);const rect=await page.locator('.plot-board').boundingBox();
  await page.mouse.move(rect.x+rect.width*.6,rect.y+rect.height*.4);await page.mouse.down();
  for(let i=1;i<=10;i++){await page.mouse.move(rect.x+rect.width*.6-i*5,rect.y+rect.height*.4+i*3);await page.waitForTimeout(15);}
  assert.equal(await page.locator('.plot-panel').getAttribute('data-preview-origin'),origin,'ordinary B keeps its accepted origin while deliveries held');
  await page.mouse.up();await page.evaluate(()=>{window.__normalHold=false;window.__normalHeld.splice(0).forEach(f=>f());});
  await page.waitForFunction(()=>['ready','partial'].includes(document.querySelector('.plot-panel').dataset.phase));
  result.defaultB=true;result.pilotApiAbsent=true;assert.deepEqual(result.errors,[]);
  const artifacts=process.env.NNLAB_G2_ARTIFACTS||join(homedir(),'.local/state/courses-tools-preview-ui');await mkdir(artifacts,{recursive:true});await writeFile(join(artifacts,'ordinary-build.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
} finally {await browser?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(temporary,{recursive:true,force:true});}
