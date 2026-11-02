import { readFile } from 'node:fs/promises';
const data=JSON.parse(await readFile(process.argv[2],'utf8'));
if(data.method!=='G1'||!['null','final'].includes(data.kind))throw Error('G1 series required');
const median=a=>{a=a.toSorted((a,b)=>a-b);return(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
const structural=[],summary=[],tails=[];
if(data.refinement==='G1-R') {
  if(data.warmups?.length!==16)structural.push('warmup count');
  for(const name of ['line','square','pole','sigmoid'])for(const repeat of [-2,-1]) {
    const rows=data.warmups.filter(r=>r.name===name&&r.repeat===repeat);
    if(rows.length!==2||new Set(rows.map(r=>r.position)).size!==2||new Set(rows.map(r=>r.mode)).size!==2||rows.some(r=>r.count!==64))structural.push('warmup identity');
  }
  if(!data.provenance?.sourceHash)structural.push('source provenance');
}
if(data.rows.length!==96)structural.push('row count');
if(data.workers.length!==1||data.failures.length)structural.push('main lifetime/recovery');
if(JSON.stringify([...new Set(data.rows.map(r=>r.name))].sort())!==JSON.stringify(['line','pole','sigmoid','square']))structural.push('case identity');
if(data.kind==='null'&&data.rows.some(r=>r.actualMode!=='B'))structural.push('null algorithm');
if(data.kind==='final'&&data.rows.some(r=>r.actualMode!==r.mode))structural.push('final algorithm');
for(const name of ['line','square','pole','sigmoid']) {
  const rows=data.rows.filter(r=>r.name===name),b=rows.filter(r=>r.mode==='B'),a=rows.filter(r=>r.mode==='G1');
  for(const rs of [a,b])if(rs.length!==12||new Set(rs.map(r=>r.repeat)).size!==12||rs.some(r=>r.repeat<0||r.repeat>11)||rs.filter(r=>r.position===0).length!==6||rs.filter(r=>r.position===1).length!==6)structural.push(name+' matching/balance');
  const pairs=a.map(r=>[r,b.find(b=>b.repeat===r.repeat)]);if(pairs.some(([,b])=>!b))throw Error('unmatched pair');
  if(pairs.some(([r,b])=>JSON.stringify(r.inputs)!==JSON.stringify(b.inputs)||r.source!==b.source||r.position===b.position))structural.push(name+' sequence identity');
  const fail=[];
  for(const field of ['inputReceipt','inputCommit','finishReceipt','finishCommit']) {
    const delta=median(pairs.map(([r,b])=>r[field]-b[field])),limit=Math.max(3,.1*median(b.map(r=>r[field])));
    if(delta>limit)fail.push(field+' median');
    for(const [r,b] of pairs)if(r[field]-b[field]>Math.max(12,.25*b[field])) {
      if(!fail.includes(field+' tail'))fail.push(field+' tail');
      tails.push({name,field,repeat:r.repeat,delta:r[field]-b[field],limit:Math.max(12,.25*b[field]),baseline:b[field],candidate:r[field],
        spans:[b,r].map(r=>({mode:r.mode,lastInput:r.lastInput,finish:r.finish,receipt:r.receipt,commit:r.commit,
          lastJobs:r.jobs.slice(-2),finishEvents:r.events.filter(e=>['finish','submit','completion','final'].includes(e.event)).slice(-6)}))});
    }
  }
  const workDelta=median(pairs.map(([r,b])=>r.workPerInput-b.workPerInput));if(workDelta>3)fail.push('main work');
  summary.push({name,fail,workDelta,inputReceiptDelta:median(pairs.map(([r,b])=>r.inputReceipt-b.inputReceipt)),inputCommitDelta:median(pairs.map(([r,b])=>r.inputCommit-b.inputCommit)),
    finishReceiptDelta:median(pairs.map(([r,b])=>r.finishReceipt-b.finishReceipt)),finishCommitDelta:median(pairs.map(([r,b])=>r.finishCommit-b.finishCommit)),
    maxCommitDelta:Math.max(...pairs.map(([r,b])=>r.finishCommit-b.finishCommit)),
    baselineCommit:median(b.map(r=>r.finishCommit)),candidateCommit:median(a.map(r=>r.finishCommit)),
    originsBeyondHalo:median(a.map(r=>r.beyondOrigins.length)),jobs:median(a.map(r=>r.jobs.length)),evaluations:median(a.map(r=>r.evaluations)),bytes:median(a.map(r=>r.payloadBytes))});
}
for(const r of data.rows) {
  if(r.lostBaseline>1e-10||r.maxPending>1||r.failures.length||r.workerCountBefore!==1||r.workerCountAfter!==1)structural.push('lifecycle/geometry');
  if(!(r.lastInput<=r.finish&&r.finish<=r.receipt&&r.receipt<=r.commit))structural.push('timestamps');
}
const suitable=!structural.length&&summary.every(r=>!r.fail.length);
console.log(JSON.stringify({method:'G1',refinement:data.refinement,provenance:data.provenance,kind:data.kind,rows:data.rows.length,environment:data.environment,suitable,structural:[...new Set(structural)],
  decision:data.kind==='null'?(suitable?'eligible-for-final':'performance-inconclusive'):
    structural.length?'inconclusive-invalid-final':!suitable?'no-go':summary.every(r=>r.originsBeyondHalo>=2)?'eligible-for-review':'no-go-functional',summary,tails},null,2));
