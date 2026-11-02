import {readFile,writeFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
const file=process.argv[2];if(!file)throw Error('study.json required');
const study=JSON.parse(await readFile(file,'utf8'));
const light=study.kind.startsWith('G1 factor-1');
const mean=a=>a.length?a.reduce((s,n)=>s+n,0)/a.length:null;
const max=a=>a.length?Math.max(...a):null;
const median=a=>a.length?[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)]:null;
const summary={sourceHash:study.manifest.sourceHash,complete:study.complete,warmups:study.warmups.map(r=>({arm:r.arm,passed:r.passed})),trials:study.trials.length,errors:study.errors,rows:[]};
for(const c of study.matrix.cases)for(const arm of study.matrix.arms) {
  const trials=study.trials.filter(r=>r.case===c.id&&r.arm===arm),samples=trials.flatMap(r=>r.checkpoints),visible=samples.filter(s=>s.coverage!==null);
  const wires=trials.map(r=>r.wire).filter(Boolean),replies=wires.flatMap(w=>w.replies),policies=trials.map(r=>r.policy).filter(Boolean),plans=policies.flatMap(p=>p.plans);
  const row={case:c.id,arm,passed:trials.filter(r=>r.passed).length,failed:trials.filter(r=>!r.passed).map(r=>({repeat:r.repeat,error:r.error})),
    samples:samples.length,visible:visible.length,coverageMean:mean(visible.map(s=>s.coverage)),coverageMin:Math.min(...visible.map(s=>s.coverage)),empty:visible.filter(s=>s.empty).length,incomplete:visible.filter(s=>s.incomplete).length,
    byStage:Object.fromEntries(['pan','fast','reverse','zoomIn','zoomOut'].map(stage=>{const a=visible.filter(s=>s.stage===stage);return [stage,{samples:a.length,mean:mean(a.map(s=>s.coverage)),empty:a.filter(s=>s.empty).length}];})),
    jobs:wires.map(w=>w.jobs.length),completed:wires.map(w=>w.replies.length),unknownJobs:wires.map(w=>w.jobs.filter(j=>!w.replies.some(r=>r.requestId===j.requestId)).length),cancels:wires.map(w=>w.cancels),
    statuses:Object.fromEntries([...new Set(replies.map(r=>r.status))].map(s=>[s,replies.filter(r=>r.status===s).length])),
    gapReasons:Object.fromEntries([...new Set(replies.flatMap(r=>r.gaps))].map(s=>[s,replies.flatMap(r=>r.gaps).filter(g=>g===s).length])),
    evaluations:wires.map(w=>w.replies.reduce((n,r)=>n+(r.stats?.evaluations??0),0)),workerSampleMs:wires.map(w=>w.replies.reduce((n,r)=>n+(r.stats?.elapsedMs??0),0)),
    totalPayloadBytes:light?null:wires.map(w=>w.replies.reduce((n,r)=>n+r.payloadBytes,0)),maxGeometryBytes:light?null:max(replies.map(r=>r.geometryBytes)),
    stringifyCalls:wires.map(w=>w.stringifyCalls),geometryStringifyCalls:wires.map(w=>w.geometryStringifyCalls),stringifyMs:wires.map(w=>w.stringifyMs),
    maxRendererVertices:max(samples.map(s=>s.vertices)),maxDeliveredVertices:max(replies.map(r=>r.vertices??r.stats?.vertices??0)),
    maxResidentBytes:light?null:max(policies.map(p=>p.maxResidentBytes)),maxDerivedBytes:light?null:max(policies.map(p=>p.maxDerivedBytes)),maxDiagnosticBytes:max(trials.map(r=>r.diagnostic?.bytes??0)),maxDiagnosticRows:max(trials.map(r=>r.diagnostic?.rows??0)),
    rendererMs:trials.map(r=>r.metrics?.['numeric-render']?.ms),refreshMs:trials.map(r=>r.metrics?.refresh?.ms),handlerMs:wires.map(w=>w.handlerMs),observerAccountingMs:wires.map(w=>w.accountMs),controllerCosts:trials.map(r=>r.controllerCosts),
    fallbacks:Object.fromEntries([...new Set(plans.map(p=>p.fallback??'expanded-or-factor1'))].map(s=>[s,plans.filter(p=>(p.fallback??'expanded-or-factor1')===s).length])),
    requested:plans.filter(p=>p.requestedFactor>1).length,effective:plans.filter(p=>p.factor>1).length,scaleRejected:light?null:policies.map(p=>p.scaleRejected),maxBases:max(samples.map(s=>s.retainedBases)),
    maxError:max(samples.map(s=>s.maxError)),maxExtraError:max(samples.map(s=>s.maxExtraError)),baselineChecks:samples.filter(s=>s.checkBaseline).length,maxBaselineLoss:max(samples.filter(s=>s.checkBaseline).map(s=>s.loss)),
    final:trials.map(r=>({repeat:r.repeat,finishes:r.finishes.map(f=>({stage:f.stage,callbackMs:f.callbackMs,alreadyExactAtFinish:f.alreadyExactAtFinish})),failed:!r.passed})),
    cadenceMs:trials.map(r=>{const a=r.checkpoints.slice(0,56);return {median:median(a.slice(1).map((s,i)=>s.at-a[i].at)),max:max(a.slice(1).map((s,i)=>s.at-a[i].at))};})};
  summary.rows.push(row);
}
await writeFile(join(dirname(file),'study-summary.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
