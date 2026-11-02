import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,copyFile} from 'node:fs/promises';
import {homedir,cpus,platform,release} from 'node:os';
import {join,dirname} from 'node:path';
import {withPilot} from './runner.mjs';
import {servePilot} from './serve.mjs';
import {input} from '../../../test/browser/plot-helpers.mjs';
import {inspect} from './study-oracle.mjs';
const artifacts=process.env.NNLAB_G2_ARTIFACTS||join(homedir(),'.local/state/courses-tools-preview-g2');
await mkdir(artifacts,{recursive:true});
const light=process.argv.includes('--g1-light');
const refIndex=process.argv.indexOf('--baseline-ref'),baselineRef=refIndex<0?undefined:process.argv[refIndex+1];
if(light&&!/^[0-9a-f]{40}$/.test(baselineRef??''))throw Error('--g1-light requires --baseline-ref full correctness SHA');
const arms=light?['B','G1-fixed','G1-optimized']:['B','G1-R','G2×2','G2×3'];
const browserOracle=light?(await readFile(new URL('./study-oracle.mjs',import.meta.url),'utf8')).replace("import assert from 'node:assert/strict';","const assert={ok:(v,m)=>{if(!v)throw Error(m);},equal:(a,b)=>{if(a!==b)throw Error('oracle equality');}};").replaceAll('export ','')+'\nwindow.__studyInspect=inspect;':undefined;
const cases=[
  {id:'line',source:'x-12',v:{xMin:2,xMax:14,yMin:-12,yMax:4}},
  {id:'square',source:'x^2',v:{xMin:-1,xMax:1,yMin:-8,yMax:64}},
  {id:'pole',source:'1/x',v:{xMin:-1,xMax:1,yMin:-8,yMax:8}},
  {id:'sigmoid',source:'\\operatorname{sigmoid}(1000000(x-0.123456789))',v:{xMin:-.5,xMax:.5,yMin:-.1,yMax:1.1}},
];
const result={kind:light?'G1 factor-1 fixed/optimized / diagnostic / NOT PHYSICAL':'G2 compact descriptive / NOT performance qualification / NOT PHYSICAL',
  environment:{node:process.version,platform:platform(),release:release(),cpu:cpus()[0].model},
  matrix:{arms,cases,repeats:2,warmups:arms.length,order:'forward/reverse',inputs:{pan:32,fast:8,reverse:16,zoomIn:8,zoomOut:8}},warmups:[],trials:[],errors:[]};
const frames=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
await withPilot(async({harness,browser})=>{
  let fixed;try {
  if(light)fixed=await servePilot({port:0,artifacts:join(artifacts,'fixed-sessions'),baselineRef});
  result.fixedManifest=fixed?.metadata;
  result.manifest=harness.metadata;result.environment.browser=browser.version();
  await writeFile(join(artifacts,'study-build.json'),JSON.stringify(harness.metadata,null,2));
  // Freeze the exact matrix, manifest and source files before warmup/timing.
  await writeFile(join(artifacts,'study-plan.json'),JSON.stringify({environment:result.environment,matrix:result.matrix,manifest:harness.metadata,fixedManifest:fixed?.metadata},null,2));
  for(const [path,hash] of Object.entries(harness.metadata.sources)) {
    const target=join(artifacts,'frozen-source',path);await mkdir(dirname(target),{recursive:true});await copyFile(path,target);
  }
  if(fixed)for(const [path,hash] of Object.entries(fixed.metadata.sources)){
    const target=join(artifacts,'fixed-source',path);await mkdir(dirname(target),{recursive:true});
    if(path.endsWith('/controller.ts')||path.endsWith('/ui-pilot/adapter.ts'))await writeFile(target, (await import('node:child_process')).execFileSync('git',['show',baselineRef+':'+path]));
    else await copyFile(path,target);
  }
  async function ready(page) {
    await page.waitForFunction(()=>{
      const d=window.__plot.store.getSnapshot(),s=window.__plot.stats(),v=window.__g2Study.replies.at(-1)?.viewport;
      const terminalControl=window.__g2Study.active&&window.__g1Pilot.mode==='G1-R'&&window.__g1Pilot.snapshot()[0]?.phase==='fenced'
        &&window.__g1Pilot.trace.some(e=>e.event==='policy-fence'&&e.reason==='finish-rollback');
      return (terminalControl||['ready','partial','domain'].includes(document.querySelector('.plot-panel')?.dataset.phase))
        &&(!window.__g2Study.active||v&&['xMin','xMax','yMin','yMax'].every(k=>v[k]===d.document.viewport[k])&&v.width===s.width&&v.height===s.height);
    });
  }
  async function trial(c,arm,repeat,warmup=false) {
    const page=await browser.newPage({viewport:{width:1440,height:1100}});page.setDefaultTimeout(15000);
    const row={case:c.id,arm,repeat,warmup,checkpoints:[],finishes:[]};
    const file=join(artifacts,`${warmup?'warmup':'trial'}-${c.id}-${repeat}-${arms.indexOf(arm)}.json`);
    let beforeCosts={};
    try {
      page.on('pageerror',e=>result.errors.push(e.message));
      await page.addInitScript({path:join(import.meta.dirname,'study-observer.js')});
      if(light)await page.addInitScript({content:browserOracle});
      await page.goto((arm==='G1-fixed'?fixed.origin:harness.origin)+(light?'?lightObserver=1':'?diagnostics=full'));await page.locator('#g1r-mode').waitFor();
      await page.evaluate(v=>{const s=window.__plot.store;s.replaceDocument({...s.getSnapshot().document,viewport:v,expressionSource:''});},c.v);
      await input(page,c.source);await ready(page);
      await page.selectOption('#g1r-mode',light&&arm!=='B'?'G1-R':arm);await ready(page);
      await page.locator('.plot-board').scrollIntoViewIfNeeded();await frames(page);await ready(page);
      const initial=await page.evaluate(()=>{const s=window.__plot.stats();return {stats:s,document:window.__plot.store.getSnapshot()};});
      let baseline=initial.stats.curves.map(c=>c.x.map((x,i)=>[x,c.y[i]]));
      let origin={...c.v,width:initial.stats.width,height:initial.stats.height};
      const rect=await page.locator('.plot-board').boundingBox(),x=Math.round(rect.x+rect.width*.85),y=Math.round(rect.y+rect.height*.2);
      await page.mouse.move(x,y);
      beforeCosts=await page.evaluate(()=>window.__g1Pilot.snapshot()[0].costs);
      await page.evaluate(()=>{
        window.__g2Study.reset();window.__g2Study.cancels=0;window.__g1Pilot.resetMetrics();
        window.__g2Study.policy={derived:0,scaleRejected:0,maxResidentBytes:0,maxDerivedBytes:0,maxBases:0,plans:[],finishes:[],accepted:[]};
        window.__g2Unsub=window.__g1Pilot.subscribe(e=>{
          const p=window.__g2Study.policy;
          if(e.event==='derived'){p.derived++;p.scaleRejected+=!!e.scaleRejected;p.maxResidentBytes=Math.max(p.maxResidentBytes,e.residentBytes);p.maxDerivedBytes=Math.max(p.maxDerivedBytes,e.derivedBytes);p.maxBases=Math.max(p.maxBases,e.retainedBases);}
          if(e.event==='sampling-job')p.plans.push({at:e.at,requestId:e.requestId,...e.plan});
          if(e.event==='gesture-finish')p.finishes.push(e.at);
          if(e.event==='accepted')p.accepted.push({at:e.at,requestId:e.requestId,viewport:e.viewport});
        });
      });
      async function checkpoint(stage,index) {
        if(light){
          const sample=await page.evaluate(({id})=>{const stats=window.__plot.stats(),doc=window.__plot.store.getSnapshot(),base=window.__g1Pilot.baseline()[0],p=window.__g1Pilot.snapshot()[0],phase=document.querySelector('.plot-panel').dataset.phase;
            const aligned=['xMin','xMax','yMin','yMax'].every((k,i)=>doc.document.viewport[k]===stats.box[[0,2,3,1][i]]);
            return {at:performance.now(),phase,aligned,...window.__studyInspect(id,stats,base?.segments??[],base?.viewport??{...doc.document.viewport,width:stats.width,height:stats.height},phase==='waiting'&&aligned),retainedBases:p.retainedBases};
          },{id:c.id});
          assert.ok(sample.retainedBases<=2);row.checkpoints.push({stage,index,...sample});return;
        }
        const sample=await page.evaluate(()=>({at:performance.now(),stats:window.__plot.stats(),phase:document.querySelector('.plot-panel').dataset.phase,baseline:window.__g1Pilot.baseline()[0],target:window.__plot.store.getSnapshot().document.viewport,pilot:window.__g1Pilot.snapshot()[0]}));
        const aligned=['xMin','xMax','yMin','yMax'].every((k,i)=>sample.target[k]===sample.stats.box[[0,2,3,1][i]]);
        const base=sample.baseline??{segments:baseline,viewport:origin};
        row.checkpoints.push({stage,index,at:sample.at,phase:sample.phase,aligned,...inspect(c.id,sample.stats,base.segments,base.viewport,sample.phase==='waiting'&&aligned),
          retainedBases:sample.pilot.retainedBases});assert.ok(sample.pilot.retainedBases<=2);
      }
      async function finish(stage,operation) {
        await operation();await ready(page);
        const end=await page.evaluate(()=>({at:performance.now(),wire:window.__g2Study.replies.at(-1),p:window.__g2Study.policy,
          phase:document.querySelector('.plot-panel').dataset.phase,stats:window.__plot.stats(),doc:window.__plot.store.getSnapshot(),pilot:window.__g1Pilot.snapshot()[0]}));
        assert.ok(['ready','partial','domain'].includes(end.phase),'exact final must reach accepted display; '+end.phase);
        assert.ok(!end.doc.history.transactionActive);assert.ok(!end.pilot.finishing);
        const accepted=end.p.accepted.at(-1);assert.ok(accepted);
        assert.equal(accepted.requestId,end.wire.requestId);
        for(const k of ['xMin','xMax','yMin','yMax'])assert.equal(end.wire.viewport[k],end.doc.document.viewport[k]);
        assert.equal(end.wire.viewport.width,end.stats.width);assert.equal(end.wire.viewport.height,end.stats.height);
        assert.deepEqual(end.wire.versions,end.doc.versions);assert.equal(end.wire.source,c.source);
        row.finishes.push({stage,at:end.p.finishes.at(-1),accepted:accepted.at,callbackMs:accepted.at-end.p.finishes.at(-1),alreadyExactAtFinish:accepted.at<=end.p.finishes.at(-1),
          exactViewport:end.wire.viewport,requestId:end.wire.requestId,status:end.wire.status});
        baseline=end.stats.curves.map(c=>c.x.map((x,i)=>[x,c.y[i]]));origin=end.wire.viewport;
      }
      await page.mouse.down();
      let index=0;
      for(const [stage,steps,offset,gain,delay] of [['pan',32,0,1.2,12],['fast',8,1.2,1.4,0],['reverse',16,2.6,-1.4,12]]) {
        for(let i=1;i<=steps;i++) {
          const dx=offset+gain*i/steps,dy=c.id==='line'?dx*.75:0;
          await page.mouse.move(Math.round(x-rect.width*dx),Math.round(y+rect.height*dy));
          if(delay){await page.waitForTimeout(delay);await frames(page);}
          await checkpoint(stage,index++);
        }
      }
      await finish('pan',()=>page.mouse.up());
      await page.mouse.move(Math.round(rect.x+rect.width*.5),Math.round(rect.y+rect.height*.5));
      for(const [stage,delta] of [['zoomIn',-55],['zoomOut',55]])for(let i=0;i<8;i++) {
        await page.mouse.wheel(0,delta);await page.waitForTimeout(12);await frames(page);await checkpoint(stage,i);
      }
      await finish('wheel',()=>page.waitForFunction(()=>!window.__plot.store.getSnapshot().history.transactionActive));
      const end=await page.evaluate(()=>{
        window.__g2Study.active=false;window.__g2Unsub();
        const {active,reset,...wire}=window.__g2Study;
        return {wire,metrics:window.__g1Pilot.metrics(),pilot:window.__g1Pilot.snapshot()[0],
          diagnostic:{rows:window.__g1Pilot.trace.length,dropped:window.__g1Pilot.dropped,bytes:JSON.stringify(window.__g1Pilot.trace).length*2},
          history:window.__plot.store.getSnapshot().history};
      });
      row.wire=end.wire;row.metrics=end.metrics;row.policy=end.wire.policy;row.diagnostic=end.diagnostic;
      row.controllerCosts=Object.fromEntries(Object.entries(end.pilot.costs).map(([k,v])=>[k,v-beforeCosts[k]]));
      assert.equal(row.wire.terminated,0);const netZoomChange=['xMin','xMax','yMin','yMax'].some(k=>row.finishes[0].exactViewport[k]!==row.finishes[1].exactViewport[k]);
      assert.equal(end.history.undoDepth,1+Number(netZoomChange));row.netZoomChange=netZoomChange;
      assert.equal(row.diagnostic.dropped,0);assert.equal(end.pilot.events,0);assert.equal(end.pilot.jobs,0);assert.equal(end.pilot.commits,0);
      if(light)for(const job of row.wire.jobs){assert.equal(job.viewport.width,initial.stats.width);assert.equal(job.viewport.height,initial.stats.height);}
      for(const p of row.policy.plans) {
        const job=row.wire.jobs.find(j=>j.requestId===p.requestId);assert.ok(job);assert.deepEqual(job.viewport,p.samplingViewport);
      }
      row.passed=true;
      if(warmup)await page.screenshot({path:join(artifacts,'study-'+arms.indexOf(arm)+'.png')});
    } catch(error) {row.error=error.stack;row.failureState=await page.evaluate(()=>({wire:window.__g2Study,pilot:window.__g1Pilot.snapshot(),trace:window.__g1Pilot.trace.slice(-40),doc:window.__plot.store.getSnapshot(),phase:document.querySelector('.plot-panel')?.dataset.phase,metrics:window.__g1Pilot.metrics(),diagnostic:{rows:window.__g1Pilot.trace.length,dropped:window.__g1Pilot.dropped,bytes:JSON.stringify(window.__g1Pilot.trace).length*2}})).catch(()=>undefined);
      const failed=row.failureState;if(failed){row.wire=failed.wire;row.policy=failed.wire.policy;row.metrics=failed.metrics;row.diagnostic=failed.diagnostic;row.controllerCosts=Object.fromEntries(Object.entries(failed.pilot[0].costs).map(([k,v])=>[k,v-beforeCosts[k]]));}
      if(process.argv.includes('--prepare')&&!(arm==='G1-R'&&row.failureState?.pilot[0]?.phase==='fenced'))throw error;
      row.passed=false;}
    finally {await writeFile(file,JSON.stringify(row,null,2));await page.close();}
    return row;
  }
  try {
    for(const arm of arms)result.warmups.push(await trial(cases[0],arm,-1,true));
    if(!process.argv.includes('--prepare'))for(const c of cases)for(let repeat=0;repeat<2;repeat++)for(const arm of repeat?[...arms].reverse():arms) {
      result.trials.push(await trial(c,arm,repeat));
      console.log(JSON.stringify({case:c.id,repeat,arm,done:result.trials.length}));
      await writeFile(join(artifacts,'study.json'),JSON.stringify(result,null,2));
    }
    assert.deepEqual(result.errors,[]);result.complete=true;result.prepare=process.argv.includes('--prepare');
  } finally {await writeFile(join(artifacts,'study.json'),JSON.stringify(result,null,2));}
  } finally {await fixed?.close();}
},{artifacts:join(artifacts,'study-sessions')});
console.log(JSON.stringify({complete:result.complete,trials:result.trials.length,artifacts}));
