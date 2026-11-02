import { readFile } from 'node:fs/promises';
const data=JSON.parse(await readFile(process.argv[2],'utf8'));
if(data.method!=='L1'||!['null','final'].includes(data.kind))throw Error('expected L1 series');
const median=xs=>{const a=xs.toSorted((a,b)=>a-b);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
const distribution=xs=>({median:median(xs),min:Math.min(...xs),max:Math.max(...xs)});
const costs=r=>Object.values(r.costs).reduce((a,b)=>a+b,0);
const structural=[];
const keys=[...new Set(data.rows.map(r=>`${r.name}/${r.scenario}`))];
const nullKeys=['line/mediumPan','line/zoomIn','square/Yexpand','pole/zoomOut','sigmoid/mediumPan','sigmoid/return'];
const allKeys=['line','square','pole','sigmoid'].flatMap(name=>['smallPan','mediumPan','zoomOut','zoomIn','return','exhaust','jump',...(name==='square'?['Yexpand']:[])].map(s=>`${name}/${s}`));
if(JSON.stringify(keys.toSorted())!==JSON.stringify((data.kind==='null'?nullKeys:allKeys).toSorted()))structural.push('scenario-identity');
if(data.rows.length!==(data.kind==='null'?144:696)||keys.length!==(data.kind==='null'?6:29))structural.push('row-count');
// The runner serializes after dispose. A termination AFTER all measured commits
// is expected cleanup, not a mid-series restart.
if(data.workers.length!==1||!data.workers[0].ready||
  (data.workers[0].terminated!==null&&data.workers[0].terminated<Math.max(...data.rows.map(r=>r.commit))))structural.push('main-lifetime');
if(data.kind==='null'&&(data.speculativeWorkers.length||data.rows.some(r=>r.actualMode!=='B')))structural.push('null-algorithm');
const summary=[],tails=[];
for(const key of keys) {
  const rows=data.rows.filter(r=>`${r.name}/${r.scenario}`===key),b=rows.filter(r=>r.mode==='B'),h=rows.filter(r=>r.mode==='H');
  for(const rs of [b,h]) {
    if(rs.length!==12||new Set(rs.map(r=>r.repeat)).size!==12||rs.some(r=>r.repeat<0||r.repeat>11))structural.push(`${key}/matching`);
    if(rs.filter(r=>r.position===0).length!==6||rs.filter(r=>r.position===1).length!==6)structural.push(`${key}/balance`);
  }
  const pairs=h.map(r=>[r,b.find(x=>x.repeat===r.repeat)]);
  if(pairs.some(([,r])=>!r))throw Error('unmatched pair');
  if(pairs.some(([r,b])=>r.position===b.position||JSON.stringify([r.viewport,r.history.map(h=>h.viewport)])!==JSON.stringify([b.viewport,b.history.map(h=>h.viewport)])))structural.push(`${key}/history`);
  const fail=[];
  for(const field of ['arrival','commitLatency']) {
    if(median(pairs.map(([r,b])=>r[field]-b[field]))>Math.max(3,.1*median(b.map(r=>r[field]))))fail.push(`${field}-median`);
    for(const [r,b] of pairs)if(r[field]-b[field]>Math.max(12,.25*b[field])) {
      if(!fail.includes(`${field}-tail`))fail.push(`${field}-tail`);
      tails.push({key,field,repeat:r.repeat,baseline:b[field],candidate:r[field],delta:r[field]-b[field],limit:Math.max(12,.25*b[field]),
        components:[b,r].map(r=>({mode:r.mode,position:r.position,phase:r.callbackEntry-r.rafTimestamp,
          inputToCallback:r.callbackEntry-r.input,callbackToPost:r.post-r.callbackEntry,
          postToReceipt:r.receipt-r.post,workerEvaluation:r.worker.evaluationMs,
          residual:r.receipt-r.post-r.worker.evaluationMs,handler:r.handlerEnd-r.receipt,
          continuation:r.continuation-r.handlerEnd,clip:r.finalClipEnd-r.finalClipBegin,renderer:r.commit-r.renderBegin}))});
    }
  }
  if(median(pairs.map(([r,b])=>costs(r)-costs(b)))>3)fail.push('cost');
  summary.push({key,gain:median(h.map(r=>r.gain)),arrivalDelta:median(pairs.map(([r,b])=>r.arrival-b.arrival)),
    maxArrivalDelta:Math.max(...pairs.map(([r,b])=>r.arrival-b.arrival)),commitDelta:median(pairs.map(([r,b])=>r.commitLatency-b.commitLatency)),
    maxCommitDelta:Math.max(...pairs.map(([r,b])=>r.commitLatency-b.commitLatency)),costDelta:median(pairs.map(([r,b])=>costs(r)-costs(b))),
    baselineReceipt:median(b.map(r=>r.arrival)),baselineCommit:median(b.map(r=>r.commitLatency)),fail});
}
for(const r of data.rows) {
  if(r.status!=='current'||r.lostBaseline>1e-10)structural.push('functional');
  const ordered=[r.input,r.callbackEntry,r.submitBegin,r.post,r.receipt,r.handlerEnd,r.continuation,r.finalClipBegin,r.finalClipEnd,r.renderBegin,r.commit];
  if(ordered.some((v,i)=>!Number.isFinite(v)||(i>0&&v<ordered[i-1])))structural.push('timestamps');
  if(r.submitEnd<r.submitBegin||r.submitEnd>r.receipt)structural.push('submit-span');
}
const components=Object.fromEntries(Object.entries({
  rafTimestampToEntry:r=>r.callbackEntry-r.rafTimestamp,inputToCallback:r=>r.callbackEntry-r.input,
  callbackToPost:r=>r.post-r.callbackEntry,postToReceipt:r=>r.receipt-r.post,
  workerEvaluation:r=>r.worker.evaluationMs,workerPreparation:r=>r.worker.preparationMs,
  postReceiptMinusEvaluation:r=>r.receipt-r.post-r.worker.evaluationMs,
  handler:r=>r.handlerEnd-r.receipt,handlerToContinuation:r=>r.continuation-r.handlerEnd,
  finalClipping:r=>r.finalClipEnd-r.finalClipBegin,finalRenderer:r=>r.commit-r.renderBegin,
  mainCosts:costs,historyWall:r=>r.historyWall,
}).map(([k,f])=>[k,distribution(data.rows.map(f))]));
const suitable=!structural.length&&summary.every(r=>!r.fail.length);
const benefit=summary.filter(r=>r.gain>=.20);
const decision=data.kind==='null'?(suitable?'eligible-for-final':'inconclusive'):
  suitable&&benefit.length>=2&&benefit.some(r=>/Pan|Yexpand/.test(r.key))?'go-to-review':'no-go';
console.log(JSON.stringify({method:'L1',kind:data.kind,environment:data.environment,rows:data.rows.length,suitable,structural:[...new Set(structural)],decision,summary,components,tails},null,2));
