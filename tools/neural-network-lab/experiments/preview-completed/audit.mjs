import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const f=JSON.parse(await readFile(process.argv[2],'utf8'));
const checks=process.argv[3]?JSON.parse(await readFile(process.argv[3],'utf8')):f;
assert.equal(f.method,'G1');
function verifyFinish(r) {
  const finish=r.events.find(e=>e.event==='finish'),held=r.events.find(e=>e.event==='finish-snapshot');
  assert.ok(held);const before=r.commits.filter(c=>c.commit<=finish.at).at(-1);
  assert.equal(held.renderCommit,before.commit);assert.equal(held.coverage,before.coverage);
  assert.ok(!r.commits.some(c=>c.reason==='finish'));
  assert.ok(!r.commits.some(c=>c.kind==='preview'&&c.commit>finish.at),'static until final');
  const priority=r.events.find(e=>e.at>=finish.at&&['submit','finish-exact-active'].includes(e.event));
  assert.ok(priority&&r.events.indexOf(priority)<r.events.indexOf(held));
  assert.equal(r.mainWork,r.costs.controller+r.costs.handler);
  assert.ok(r.byteAccounting.hits>0);
}

if(['null','final'].includes(f.kind)) {
  assert.equal(f.rows.length,96);assert.equal(f.workers.length,1);assert.equal(f.failures.length,0);
  const median=a=>{a=a.toSorted((a,b)=>a-b);return(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
  for(const r of f.rows) {
    const jobs=new Set(r.jobs.map(j=>j.requestId)),receipts=new Set(r.workerTrace.filter(e=>e.event==='receipt').map(e=>e.requestId));
    assert.equal(receipts.size,r.deliveredJobs);assert.ok([...receipts].every(id=>jobs.has(id)));assert.equal(r.count,64);
    assert.ok(!r.workerTrace.some(e=>e.event==='terminate'));assert.ok(r.lostBaseline<=1e-10);
    let latest;for(const e of r.events){if(e.event==='input')latest=e.serial;if(e.event==='submit')assert.equal(e.serial,latest);}
    const finish=r.events.findIndex(e=>e.event==='finish');assert.ok(!r.events.slice(finish+1).some(e=>e.event==='origin'));
    if(f.refinement==='G1-R')verifyFinish(r);
    assert.ok(r.commits.every(c=>(c.retainedBases??1)<=2));
  }
  const rows=[];
  for(const name of ['line','square','pole','sigmoid'])for(const mode of ['B','G1']) {
    const rs=f.rows.filter(r=>r.name===name&&r.mode===mode),consecutive=rs.map(r=>{
      const a=r.commits.filter(c=>c.reason==='rebase'),good=c=>c.outsideHalo>1e-10&&c.addedCoverage>1e-10;
      return a.slice(1).filter((c,i)=>good(a[i])&&good(c)).length;
    });
    rows.push({name,mode,emptyInputs:median(rs.map(r=>r.inputCoverage.filter(c=>!c.coverage).length)),
      visibleFraction:median(rs.map(r=>r.inputCoverage.reduce((n,c,i)=>n+c.coverage/(r.inputs[i].xMax-r.inputs[i].xMin),0)/64)),
      inputCommit:median(rs.map(r=>r.inputCommit)),finishCommit:median(rs.map(r=>r.finishCommit)),
      mainWork:median(rs.map(r=>r.mainWork)),workPerInput:median(rs.map(r=>r.workPerInput)),
      jobs:median(rs.map(r=>r.jobs.length)),fullDeliveries:median(rs.map(r=>r.deliveredJobs)),
      jobsWithoutFullDelivery:median(rs.map(r=>r.jobs.length-r.deliveredJobs)),
      evaluations:median(rs.map(r=>r.evaluations)),payloadBytes:median(rs.map(r=>r.payloadBytes)),
      residentMax:Math.max(...rs.map(r=>r.maxResident)),verticesMax:Math.max(...rs.map(r=>r.maxVertices)),
      qualifiedTrials:consecutive.filter(n=>n>0).length,consecutiveMin:Math.min(...consecutive),consecutiveMax:Math.max(...consecutive)});
  }
  console.log(JSON.stringify({method:'G1',kind:f.kind,ledgerVerified:true,rows},null,2));process.exit(0);
}
assert.equal(f.rows.length,8);
const origins={line:[2,14],square:[-1,1],pole:[-1,1],sigmoid:[-.5,.5]};
function union(segments) {
  const rs=segments.filter(s=>s.length>1).map(s=>[s[0][0],s.at(-1)[0]]).sort((a,b)=>a[0]-b[0]),out=[];
  for(const [a,b] of rs){const last=out.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else out.push([a,b]);}return out;
}
const size=rs=>rs.reduce((n,[a,b])=>n+b-a,0);
const intersection=(a,b)=>a.reduce((n,[l,r])=>n+b.reduce((s,[x,y])=>s+Math.max(0,Math.min(r,y)-Math.max(l,x)),0),0);
const summaries=[];
for(const r of f.rows) {
  assert.equal(r.count,64);assert.equal(r.inputCoverage.length,64);assert.equal(r.failures.length,0);
  assert.equal(r.workerCountBefore,1);assert.equal(r.workerCountAfter,1);assert.equal(r.maxPending,1);
  assert.ok(!r.workerTrace.some(e=>e.event==='terminate'));
  const [l,u]=origins[r.name],halo=[[l-(u-l)/2,u+(u-l)/2]];
  let latest;for(const e of r.events){if(e.event==='input')latest=e.serial;if(e.event==='submit')assert.equal(e.serial,latest,'latest pending dispatch');}
  const finish=r.events.findIndex(e=>e.event==='finish');assert.ok(finish>=0);
  if(f.refinement==='G1-R')verifyFinish(r);
  assert.ok(!r.events.slice(finish+1).some(e=>e.event==='origin'));
  const rebases=[];
  for(const c of r.commits) {
    if(c.kind==='preview') {
      const b=union(c.baseline),p=union(c.segments);assert.ok(size(b)-intersection(b,p)<=1e-10,'B loss');
      if(c.retainedBases!==undefined)assert.ok(c.retainedBases<=2);
      if(c.reason==='rebase') {
        assert.equal(c.phase,'gesture-active');assert.equal(c.origin.owner,c.token);
        const extra=union(c.extra),outside=size(extra)-intersection(extra,halo),added=size(p)-size(b);
        rebases.push({requestId:c.origin.requestId,outside,added,viewport:c.viewport,commit:c.commit});
      }
    }
  }
  const pairs=[];for(let i=1;i<rebases.length;i++)if([rebases[i-1],rebases[i]].every(c=>c.outside>1e-10&&c.added>1e-10))pairs.push([rebases[i-1],rebases[i]]);
  if(r.mode==='G1')assert.ok(pairs.length>=1,`${r.name}: two consecutive visible far origins`);
  summaries.push({name:r.name,mode:r.mode,farOrigins:r.beyondOrigins.length,consecutivePairs:pairs.length,firstPair:pairs[0],
    emptyInputFrames:r.inputCoverage.filter(c=>c.coverage===0).length,
    meanVisibleFraction:r.inputCoverage.reduce((n,c,i)=>n+c.coverage/(r.inputs[i].xMax-r.inputs[i].xMin),0)/64,
    finishCommit:r.finishCommit,inputCommit:r.inputCommit,mainWork:r.mainWork,workPerInput:r.workPerInput,jobs:r.jobs.length,
    evaluations:r.evaluations,jobsWithoutFullDelivery:r.jobs.length-new Set(r.workerTrace.filter(e=>e.event==='receipt').map(e=>e.requestId)).size,
    payloadBytes:r.payloadBytes,maxResident:r.maxResident,maxVertices:r.maxVertices});
}
assert.equal(f.paint.length,f.refinement==='G1-R'?4:3);assert.equal(f.paint[0].red,0);assert.ok(f.paint.slice(1).every(p=>p.red>0));
if(f.refinement==='G1-R') {assert.ok([13,14].includes(checks.finishing.length));assert.ok(checks.finishing[0].stableThroughDelivery);assert.ok(checks.finishing[0].coverage>0);assert.equal(checks.finishing[0].baseline,0);}
assert.equal(checks.lifecycle.length,17);assert.ok(checks.special.partialFinal.accepted);
assert.ok(checks.special.domainInitial.gaps.some(g=>g.reason==='domain'));assert.equal(checks.special.empty.coverage,0);
assert.ok(Object.values(checks.isolation).filter(v=>typeof v==='boolean').every(Boolean));
console.log(JSON.stringify({method:'G1',functionalSuitable:true,environment:f.environment,summary:summaries,
  lifecycleCases:checks.lifecycle.map(r=>r.case),finishingCases:checks.finishing?.map(r=>r.case),special:checks.special.rows.map(r=>({kind:r.kind,rebases:r.rebaseCount,farOrigins:r.beyondOrigins.length,
    emptyInputs:r.inputCoverage.filter(c=>!c.coverage).length,scaleRejections:r.inputCoverage.filter(c=>c.scaleRejected).length})),paint:f.paint},null,2));
