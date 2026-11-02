import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const [filename,manifestFile]=process.argv.slice(2);
if(!filename||!manifestFile)throw Error('analyze.mjs SESSION.json frozen-build.json');
const bytes=await readFile(filename),r=JSON.parse(bytes),build=JSON.parse(await readFile(manifestFile,'utf8'));
assert.equal(r.schema,'nnlab-physical-v1');assert.equal(r.protocol,'comprehensive-v1');
assert.equal(r.build,build.head);assert.equal(r.pilotBuild.sourceHash,build.sourceHash);assert.deepEqual(r.pilotBuild.sources,build.sources);
assert.ok(Array.isArray(r.events)&&Array.isArray(r.states));assert.ok(['B','G1-R'].includes(r.initialMode),'recording may start after a mode was selected');
assert.ok(r.metadata.performer&&r.metadata.device);assert.ok(!('token' in r));
const findings=[],events=r.events.filter(e=>e.type==='pilot');let mode=r.initialMode;
const changes=[];for(const e of events.filter(e=>e.event==='mode-change')) {
  assert.equal(e.previous,mode);assert.equal(e.mode,e.next);assert.ok(['B','G1-R'].includes(e.next));mode=e.next;
  assert.ok(e.states?.length);for(const s of e.states)assert.deepEqual(s.before,s.after,'mode switch document/history/versions');
  changes.push({at:e.at,previous:e.previous,next:e.next});
}
assert.equal(r.final.mode,mode);
const modes=new Set([r.initialMode,...changes.map(c=>c.next)]);
if(!modes.has('G1-R'))findings.push('G1-R не зафіксовано');
if(!modes.has('B'))findings.push('B не зафіксовано; recorded comparison unavailable');
if(r.dropped.events||r.dropped.states)findings.push('dropped observations');
if(/incomplete|capacity/.test(r.reason)||r.final.history.transactionActive)findings.push('incomplete session');
let last=-Infinity;for(const e of r.events){if(e.at<last)findings.push('non-monotonic events (deferred input finalization)');last=Math.max(last,e.at);}
const visual=events.filter(e=>e.event==='derived'),finishes=events.filter(e=>e.event==='finishing'),accepted=events.filter(e=>e.event==='accepted');
const geometry={complete:0,truncated:0,lineVertexViolations:0,lineBaselineLoss:0,scaleRejections:0,empty:0};
function intervals(segments){const out=[];for(const [l,u] of segments.filter(s=>s.length>1).map(s=>[s[0][0],s.at(-1)[0]]).sort((a,b)=>a[0]-b[0])){const p=out.at(-1);if(p&&l<=p[1])p[1]=Math.max(p[1],u);else out.push([l,u]);}return out;}
const unionLength=segments=>intervals(segments).reduce((n,[a,b])=>n+b-a,0);
for(const e of [...visual,...accepted]) {
  if(!e.geometry)continue;if(e.geometry.truncated){geometry.truncated++;continue;}geometry.complete++;
  if(!e.geometry.vertices)geometry.empty++;if(e.scaleRejected)geometry.scaleRejections++;
  const source=e.origin?.source??e.source,v=e.viewport;
  if(source==='x-12'&&v) {
    for(const s of e.geometry.segments)for(const [x,y] of s)if(Math.abs(y-(x-12))*v.height/(v.yMax-v.yMin)>.505)geometry.lineVertexViolations++;
    // B origin extent is part of the typed provenance; no fixed preset bounds.
    const b=e.origin?.baseline?.viewport;
    if(b&&e.origin.baseline.partial===false) {
      const l=Math.max(b.xMin,b.yMin+12,v.xMin,v.yMin+12),u=Math.min(b.xMax,b.yMax+12,v.xMax,v.yMax+12);
      const covered=intervals(e.geometry.segments).reduce((n,[x,y])=>n+Math.max(0,Math.min(u,y)-Math.max(l,x)),0);
      if(Math.max(0,u-l)-covered>1e-10)geometry.lineBaselineLoss++;
    }
  }
}
const renderer=r.events.filter(e=>e.type==='pilot-renderer'),labelMoves=[];
for(let i=1;i<renderer.length;i++) {
  const a=renderer[i-1],b=renderer[i];if(a.mode!==b.mode||a.state.source!==b.state.source)continue;
  const x=a.geometry.labels?.find(l=>l.text),y=b.geometry.labels?.find(l=>l.text===x?.text);
  if(x&&y)labelMoves.push({at:b.at,mode:b.mode,dx:(y.rect.left-y.surface.left)-(x.rect.left-x.surface.left),dy:(y.rect.top-y.surface.top)-(x.rect.top-x.surface.top),viewportChanged:JSON.stringify(a.state.viewport)!==JSON.stringify(b.state.viewport)});
}
// Full renderer interval endpoints complement the explicitly sampled vertices.
// These are numeric observations, not painted/time-weighted coverage.
const median=xs=>{xs=xs.toSorted((a,b)=>a-b);return xs.length?(xs[Math.floor((xs.length-1)/2)]+xs[Math.floor(xs.length/2)])/2:null;};
const rendererLineCoverage={},labelAnchors={checked:0,violationsOver1px:0,maxError:0};
for(const arm of ['B','G1-R']) {
  const rows=[];let truncated=0;
  for(const e of renderer.filter(e=>e.mode===arm&&e.state.source==='x-12')) {
    const g=e.geometry;if(g.curvesTruncated){truncated++;continue;}
    const v=g.box;if(!v)continue;
    const l=Math.max(v[0],v[3]+12),u=Math.min(v[2],v[1]+12),expected=Math.max(0,u-l);
    const segments=g.curves.filter(c=>c.range?.length===2).map(c=>[[c.range[0],0],[c.range[1],0]]);
    const covered=intervals(segments).reduce((n,[a,b])=>n+Math.max(0,Math.min(u,b)-Math.max(l,a)),0);
    rows.push({expected,covered,fraction:expected>1e-10?covered/expected:null});
    const chord=g.curves.find(c=>c.samples?.length>=2),label=g.labels?.[0];
    if(chord&&label) {
      const [a,b]=chord.samples,sx=((a[0]+b[0])/2-v[0])*g.width/(v[2]-v[0]),sy=(v[1]-(a[1]+b[1])/2)*g.height/(v[1]-v[3]);
      const x=label.rect.left-label.surface.left,y=label.rect.top-label.surface.top;
      const dx=Math.abs((sx>g.width/2?sx-x-label.rect.width:x-sx)-8),dy=Math.abs((sy>g.height/2?sy-y-label.rect.height:y-sy)-8);
      labelAnchors.checked++;labelAnchors.maxError=Math.max(labelAnchors.maxError,dx,dy);if(dx>1||dy>1)labelAnchors.violationsOver1px++;
    }
  }
  const visible=rows.filter(x=>x.expected>1e-10);
  rendererLineCoverage[arm]={samples:rows.length,truncated,expectedVisible:visible.length,
    correctlyOffscreenEmpty:rows.filter(x=>!x.expected&&!x.covered).length,
    holes:visible.filter(x=>x.fraction<1-1e-8).length,visibleButEmpty:visible.filter(x=>!x.covered).length,
    medianVisibleFraction:median(visible.map(x=>x.fraction))};
}
const scaleChecks={extraOrigins:0,baselineOnly:0,mismatches:0};
for(const e of visual) {
  if(e.origin.requestId===e.origin.baseline?.requestId){scaleChecks.baselineOnly++;continue;}
  const o=e.origin.viewport,v=e.viewport;scaleChecks.extraOrigins++;
  const usable=o.width/(o.xMax-o.xMin)>=v.width/(v.xMax-v.xMin)&&o.height/(o.yMax-o.yMin)>=v.height/(v.yMax-v.yMin);
  if(e.scaleRejected===usable)scaleChecks.mismatches++;
}
const finishToAcceptedCallbacks=finishes.map(e=>{
  const next=accepted.find(a=>a.at>=e.at);return next?next.at-e.at:null;
});
console.log(JSON.stringify({filename,sha256:createHash('sha256').update(bytes).digest('hex'),build:{head:r.build,sourceHash:r.pilotBuild.sourceHash},
  physicalOrigin:'requires user declaration; automation/isTrusted are not proof',metadata:r.metadata,notes:r.notes,coverage:r.coverage,
  started:r.started,stopped:r.stopped,reason:r.reason,dropped:r.dropped,findings:[...new Set(findings)],modeChanges:changes,
  counts:{events:r.events.length,states:r.states.length,gestures:events.filter(e=>e.event==='gesture-begin').length,
    finishes:events.filter(e=>e.event==='gesture-finish').length,fences:events.filter(e=>e.event==='policy-fence').length,
    recordedRendererFrames:renderer.length,visualSamples:visual.length,acceptedSamples:accepted.length},
  geometry,rendererLineCoverage,labelAnchors,scaleChecks,finishToAcceptedCallbacks,finishing:finishes.map(e=>({at:e.at,mode:e.mode,coverage:e.coverage,vertices:e.geometry?.vertices,retainedFullOrigin:e.retainedFullOrigin})),
  rendererByMode:Object.fromEntries(['B','G1-R'].map(mode=>[mode,{samples:renderer.filter(e=>e.mode===mode).length,empty:renderer.filter(e=>e.mode===mode&&!e.geometry.curves?.length&&!e.geometry.points?.length).length}])),
  history:{initial:r.initial.history,final:r.final.history},labelMovements:labelMoves.sort((a,b)=>Math.hypot(b.dx,b.dy)-Math.hypot(a.dx,a.dy)).slice(0,10),
  limits:'visual ≤10Hz plus boundaries/final; renderer snapshots and geometry subsets do not prove continuous paint or performance pass'},null,2));
