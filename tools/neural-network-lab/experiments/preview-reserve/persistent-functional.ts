import { PersistentExperiment, scenarios } from './persistent.ts';
import { Reserve, halo, bytes } from './cache.ts';
import { createDocumentStore } from '../../src/state/index.ts';
import { createPlotSession } from '../../src/plot/session.ts';

const { assert, entry, renderer, style } = (window as any).persistent;
const origin = { xMin: 2, xMax: 14, yMin: -12, yMax: 4, width: 800, height: 600 };
const target = { ...origin, xMin: 6.8, xMax: 18.8 };
const nextFrame = () => new Promise(requestAnimationFrame);

async function continuous(condition) {
  const e = new PersistentExperiment();
  try {
    e.fence('continuous', 'x-12', origin); e.source = 'x-12'; e.mode = 'H';
    const initial = await e.input(origin);
    if (condition !== 'preparing') await e.lastReserve;
    else {
      // Dispatch is authoritative evidence of live speculative work; no startup sleep.
      while (!e.spec.posts.some(p => p.type === 'evaluate')) await new Promise(r => setTimeout(r, 0));
      assert(e.reserveJob, 'reserve must still be pending at interruption');
    }
    const start = e.trace.length, historyEnd = performance.now(), pending = [];
    for (let i = 1; i <= 24; i++) {
      const shift = condition === 'exhausted' ? 24 + i * .25 : i * .15;
      // Alternating zoom-out is scale-compatible; every input is retained in the trace.
      const expansion = i % 2 ? 1 : 1.02, dx = 6 * expansion, dy = 8 * expansion;
      const shiftY = condition === 'exhausted' ? shift : 0;
      pending.push(e.input({ ...origin, xMin: 8 + shift - dx, xMax: 8 + shift + dx,
        yMin: -4 - dy + shiftY, yMax: -4 + dy + shiftY }));
      await nextFrame();
    }
    const rows = await Promise.all(pending);
    assert(rows.at(-1).status === 'current' && !!e.accepted, 'latest navigation final');
    assert(rows.every(r => !r.lostBaseline), 'continuous B loss');
    if (condition === 'preparing') assert(e.cancelled.some(c=>c.reason==='input'), 'unfinished H was cancelled');
    const trace = e.trace.slice(start), previews = trace.filter(t=>t.event==='preview');
    if (condition === 'ready') assert(previews[0].added > 0, 'ready H must help during motion');
    if (condition === 'exhausted') {
      assert(previews[0].added === 0, 'finite halo exhausted');
      assert(rows.at(-1).full > 0, 'new visible geometry eventually arrives after exhaustion');
    }
    return { condition, rows, trace, cancelled: e.cancelled, workers: e.main.workers,
      preparation:e.preparation, specWorkers:e.spec.workers, historyWall:historyEnd-initial.input,
      addedDuringMotion: previews.filter(t=>t.added>0).length,
      finalCount: trace.filter(t=>t.event==='final').length,
      cancelCount: trace.filter(t=>t.lane==='main'&&t.event==='cancel').length };
  } finally { e.dispose(); }
}

async function guards() {
  const rows = [];
  for (const reason of ['source','math','input','epoch','extent','cancel','restart','dispose']) {
    const e = new PersistentExperiment();
    try {
      await e.trial('x-12', [origin], target, 'H');
      const oldEntry = e.cache.entries[0], oldKey = e.cache.key, oldGeneration = e.cache.generation;
      assert(oldEntry, 'real reserve');
      e.fence(reason, reason === 'source' ? 'x^2' : 'x-12', reason === 'extent' ? { ...origin, width: 600 } : origin);
      if (reason === 'math') e.versions.mathRevision++;
      if (reason === 'input') e.versions.inputRevision++;
      if (reason === 'epoch') e.versions.documentEpoch++;
      if (reason === 'cancel') e.main.scheduler.cancel();
      if (reason === 'restart') e.main.scheduler.restart();
      if (reason === 'dispose') e.dispose();
      else e.fence('ABA-return', 'x-12', origin);
      assert(!e.cache.insert(oldEntry, oldKey, oldGeneration) && !e.cache.resident() && !e.accepted, 'stale/ABA ' + reason);
      assert(!('previous' in e.spec.scheduler.getSnapshot()), 'hard fence releases speculative publication');
      if (reason !== 'dispose') {
        e.source = 'x-12';
        const final = await e.input(origin, { reserve: false });
        assert(final.status === 'current', 'restart/cancel next final');
      }
      rows.push({ reason, rejected: true });
    } finally { e.dispose(); }
  }
  // Fence inside the scheduler publication callback, after its ticket is settled
  // but before the speculative consumer continuation can run.
  const settled = new PersistentExperiment();
  try {
    settled.fence('settled', 'x-12', origin); settled.source = 'x-12'; settled.mode = 'H';
    await settled.input(origin);
    let fired = false;
    const unsubscribe = settled.spec.scheduler.subscribe(() => {
      if (settled.spec.scheduler.getSnapshot().phase === 'current') { fired = true; settled.fence('settled-continuation'); }
    });
    const result = await settled.lastReserve; unsubscribe();
    assert(fired && !result.retained && !settled.cache.resident(), 'settled stale delivery');
    rows.push({ settledContinuation: true });
  } finally { settled.dispose(); }
  const e = new PersistentExperiment();
  try {
    await e.trial('x-12', [origin], target, 'H');
    const cache = e.cache, real = cache.entries[0];
    const tiny = new Reserve('H', 1); tiny.fence('tiny');
    assert(!tiny.insert(real, 'tiny', tiny.generation), 'cap rejection');
    assert(cache.project({ ...origin, xMax: 8 }).length === 0, 'scale rejection');
    assert(cache.project({ ...origin, xMin: 100, xMax: 112 }).length === 0, 'no extrapolation');
    const accepted = e.accepted, base = e.base;
    cache.project(target); cache.fence('reserve-only');
    assert(e.accepted === accepted && e.base === base, 'reserve cannot publish accepted');
    rows.push({ cap: true, scale: true, extrapolation: true, acceptedIdentity: true, bytes: bytes(real) });
  } finally { e.dispose(); }
  return rows;
}

async function latestOnly() {
  const e = new PersistentExperiment(), c = scenarios().find(c=>c.name==='sigmoid');
  try {
    e.fence('burst', c.source, c.target); e.source = c.source;
    await e.input(c.history[0], { reserve: false });
    const start = e.trace.length, rows = [];
    // Several input frames occur before the yielding sigmoid completes.
    for (let i=0;i<8;i++) {
      rows.push(e.input({ ...c.target, xMin: c.target.xMin+i*.01, xMax:c.target.xMax+i*.01 }, { reserve:false }));
      await nextFrame();
    }
    // Two same-task inputs prove pre-submit coalescing independently of CPU speed.
    rows.push(e.input(c.target, { reserve:false }), e.input(c.target, { reserve:false }));
    const completed = await Promise.all(rows), trace = e.trace.slice(start);
    assert(completed.some(r=>r.status==='coalesced'), 'input rAF coalescing');
    assert(trace.some(t=>t.lane==='main'&&t.event==='cancel'), 'cooperative main cancel');
    assert(completed.at(-1).status==='current' && e.main.workers.length===1, 'persistent latest final');
    return { statuses: completed.map(r=>r.status), trace, workers:e.main.workers };
  } finally { e.dispose(); }
}

async function productionIsolation() {
  // Real store + production session: reserve remains an external visual source.
  const transport = new PersistentExperiment();
  const store = createDocumentStore(), scheduler = transport.main.scheduler;
  let display;
  store.setExpressionSource('x-12');
  const session = createPlotSession(store, scheduler, state=>{ display=state; }, undefined,
    { readExtent:()=>({width:800,height:600}) });
  session.resize(800,600);
  const wait = async predicate => { const deadline=performance.now()+10000; while(!predicate()) { assert(performance.now()<deadline,'production wait'); await new Promise(r=>setTimeout(r,1)); } };
  const e = new PersistentExperiment();
  try {
    await wait(()=>display?.phase==='ready');
    const state = store.getSnapshot(), publication = scheduler.getSnapshot(), fit = session.canFitCurve();
    await e.trial('x-12',[origin],target,'H');
    e.cache.project(target);
    assert(store.getSnapshot()===state && scheduler.getSnapshot()===publication && session.canFitCurve()===fit, 'H isolation store/history/Fit/publication');
    const serialized = JSON.stringify(state.document);
    assert(!serialized.includes('speculative') && !serialized.includes('segments'), 'document serialization excludes reserve');
    store.dispatch({type:'set-viewport',viewport:{xMin:3,xMax:15,yMin:-12,yMax:4}});
    assert(!session.canFitCurve() && !session.canFitPoint({width:800,height:600}), 'preview has no Fit');
    await wait(()=>display?.phase==='ready');
    return { storeIdentity:true, historyIdentity:true, acceptedPublicationIdentity:true, fitIdentity:true,
      documentSerialization:true, waitingFitDisabled:true, exportScope:'document JSON only; product export is not implemented here' };
  } finally { e.dispose(); session.dispose(); transport.dispose(); }
}

async function functional() {
  const e = new PersistentExperiment(), sweep = [];
  try {
    // One functional B/H pass, no performance verdict or repeated timing sample.
    for (const c of scenarios()) for (const mode of ['B','H']) {
      console.info(`L1 functional ${c.name}/${c.scenario}/${mode}`);
      const r = await e.trial(c.source,c.history,c.target,mode);
      sweep.push({name:c.name,scenario:c.scenario,mode,gain:r.gain,lostBaseline:r.lostBaseline,
        stats:r.stats,preparation:r.preparation,historyWall:r.historyWall,worker:r.worker,
        residentBytes:r.residentBytes,previewBytes:r.previewBytes,overlapVertices:r.overlapVertices,
        finalBytes:r.finalBytes,full:r.full,baseline:r.baseline,missingFinal:r.missingFinal,gaps:r.gaps,
        history:r.history.map(h=>({worker:h.worker,stats:h.stats,arrival:h.arrival,commitLatency:h.commitLatency})),
        costs:r.costs,followup:r.followup,cancelled:r.cancelled});
    }
    const pole = sweep.filter(r=>r.name==='pole');
    assert(pole.some(r=>r.gaps.length), 'pole gaps retained');
    const empty = await e.trial('1/x',[origin],{...origin,yMin:-12,yMax:-4},'H');
    assert(empty.full===0 && e.base.segments.length===0 && !!e.accepted, 'empty final replaces preview');
    return { sweep, guards:await guards(), continuous:await (async()=>{
      const result=[]; for(const c of ['ready','preparing','exhausted'])result.push(await continuous(c)); return result;
    })(), latestOnly:await latestOnly(), isolation:await productionIsolation(), mainWorkers:e.main.workers,
      specWorkers:e.spec.workers,empty:{full:empty.full,gaps:empty.gaps,accepted:true} };
  } finally { e.dispose(); }
}

async function paint(mode) {
  const e = new PersistentExperiment();
  try {
    const preview=await e.trial('x-12',[origin],target,mode==='B'?'B':'H');
    const segments=mode==='final'?e.base.segments:mode==='B'?preview.b:preview.segments;
    renderer.render(segments,target,style);
    return {mode,vertices:segments.reduce((n,s)=>n+s.length,0)};
  } finally { e.dispose(); }
}

// Additional functional probes; never a replacement/retry for the null series.
async function details() {
  const resources = [], gaps = [], activeCleanup = [];
  const e = new PersistentExperiment();
  try {
    // Validate the separately itemized reserve submit cost, added after the first
    // functional run and before the single null (where preparation is empty).
    for (const mode of ['B','H']) {
      const r=await e.trial('x-12',[origin],target,mode);
      assert(Number.isFinite(r.costs.preparation),'reserve main work accounting');
      resources.push(r);
    }
    e.stopReserve('end-resource-probe');
    for (const [source,viewport] of [
      ['\\sqrt{x}',{...origin,xMin:-2,xMax:2,yMin:-1,yMax:2}],
      ['1/x',{...origin,xMin:-5,xMax:5,yMin:-8,yMax:8}],
    ]) {
      const result=await e.main.scheduler.submit({rows:[],plot:{curves:[{id:'editor-expression',source}],viewport:halo(viewport)}},e.versions).completion;
      assert(result.status==='current','domain delivery');
      const value=entry(result.publication),cache=new Reserve('H');cache.fence(source);
      assert(cache.insert(value,source,cache.generation),'domain retain');
      const projected=cache.project(viewport);
      for(const segment of projected)for(let i=1;i<segment.length;i++) {
        const a=segment[i-1],b=segment[i];
        if(source.includes('sqrt'))assert(a[0]>=0&&b[0]>=0,'sqrt domain');
        else assert(!(a[0]<=0&&b[0]>=0),'pole no bridge');
        for(const gap of value.gaps)assert(Math.min(b[0],gap.xMax)<=Math.max(a[0],gap.xMin),'declared gap not bridged');
      }
      assert(value.gaps.length>0,'domain/unresolved gap evidence');
      if(source.includes('sqrt'))assert(value.gaps.some(g=>g.reason==='domain'),'domain gap');
      gaps.push({source,gaps:value.gaps,vertices:projected.reduce((n,s)=>n+s.length,0)});
    }
  } finally {e.dispose();}
  for(const reason of ['cancel','restart','dispose']) {
    const e=new PersistentExperiment();
    try {
      e.fence('active-cleanup','x-12',origin);e.source='x-12';e.mode='H';
      await e.input(origin);
      // Job is live during cold startup, with no artificial held final.
      assert(e.reserveJob,'live reserve before '+reason);
      const before=e.preparation.length,pending=e.lastReserve;
      if(reason==='dispose')e.dispose();
      else {e.fence(reason);e.main.scheduler[reason]();}
      const outcome=await pending;
      assert(!outcome.retained&&!e.cache.resident()&&e.preparation.length===before,'unfinished '+reason);
      if(reason!=='dispose')assert((await e.input(origin,{reserve:false})).status==='current','next final '+reason);
      activeCleanup.push({reason,outcome,cancelled:e.cancelled,workers:e.main.workers,specWorkers:e.spec.workers});
    } finally {e.dispose();}
  }
  const rejected=new PersistentExperiment();
  let oracleRejection;
  try {
    // x^3 deliberately does not match the four-function independent oracle.
    const visible={...origin,xMin:-1,xMax:1,yMin:-2,yMax:2};
    await rejected.trial('x^3',[visible],visible,'B');
  } catch(error) {oracleRejection=error.message;}
  finally {rejected.dispose();}
  assert(oracleRejection==='numeric error','numerical assertion must reject instead of hanging');
  return {resources,gaps,activeCleanup,oracleRejection};
}
(window as any).persistent.functional=functional;
(window as any).persistent.paint=paint;
(window as any).persistent.details=details;
(window as any).persistent.exhausted=()=>continuous('exhausted');
(window as any).persistent.navigation=async()=>{
  const rows=[];for(const condition of ['ready','preparing','exhausted'])rows.push(await continuous(condition));return {navigation:rows};
};
