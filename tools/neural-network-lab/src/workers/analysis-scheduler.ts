import {isAnalysisInput,isAnalysisResponse} from './analysis-protocol.ts';
import type {AnalysisRequest,AnalysisResult,AnalysisSnapshot} from './analysis-protocol.ts';
import {freezeWire,isComputationMetadata,isComputeResponse,isDocumentVersions,isWireData,sameComputation} from './protocol.ts';
import type {ComputationMetadata,DocumentVersions} from './protocol.ts';
import type {SchedulerFailure,SchedulerFailureCode,SchedulerOptions} from './scheduler.ts';
import type {ProbeWorker} from './readiness.ts';
import {exact,record} from './analysis-values.ts';

export type AnalysisCompletion = {readonly status:'current';readonly publication:AnalysisResult}
  | {readonly status:'cancelled'|'superseded'|'restarted'|'disposed';readonly metadata:ComputationMetadata}
  | {readonly status:'error';readonly metadata:ComputationMetadata;readonly failure:SchedulerFailure};
export type AnalysisState = {readonly phase:'idle'|'cancelled'|'disposed'}
  | {readonly phase:'waiting';readonly metadata:ComputationMetadata;readonly recovery?:SchedulerFailure}
  | {readonly phase:'current';readonly publication:AnalysisResult}
  | {readonly phase:'error';readonly metadata:ComputationMetadata;readonly failure:SchedulerFailure};
interface Job {metadata:ComputationMetadata;snapshot:AnalysisSnapshot;restarts:number;resolve:(value:AnalysisCompletion)=>void}
interface Session {id:string;worker:ProbeWorker;job:Job;phase:'init'|'run'|'started';cleanup:()=>void}
let schedulerSequence=0;

/** Hard interruption, not a cancel message queued behind synchronous numerical
 * work. Keep at most one target and never retry a superseded target. */
export function createAnalysisScheduler(options:SchedulerOptions={}) {
  const factory=options.createWorker??(()=>new Worker(new URL('./analysis.worker.ts',import.meta.url),{type:'module'}));
  const startupMs=options.startupTimeoutMs??5000,watchdogMs=options.watchdogMs??7000,cap=options.maxAutomaticRestarts??1;
  if(![startupMs,watchdogMs].every(n=>Number.isSafeInteger(n)&&n>0&&n<=60_000)||!Number.isSafeInteger(cap)||cap<0||cap>2)
    throw new RangeError('Некоректні запобіжники аналізу.');
  const schedulerId=`analysis-${++schedulerSequence}`;
  let state:AnalysisState=Object.freeze({phase:'idle'}),sequence=0,sessionSequence=0,disposed=false;
  let target:Job|undefined,session:Session|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const listeners=new Set<()=>void>();
  const publish=(next:AnalysisState)=>{
    state=freezeWire(next);
    for(const listener of [...listeners]){if(disposed||state!==next)break;try{listener();}catch{/* Cleanup owns its state. */}}
  };
  function stop(){
    clearTimeout(timer);timer=undefined;const old=session;session=undefined;
    old?.cleanup();old?.worker.terminate();
  }
  function clear(status:'cancelled'|'superseded'|'restarted'|'disposed'){
    const old=target;target=undefined;stop();
    if(old)old.resolve(freezeWire({status,metadata:old.metadata}));
  }
  const retryMessage=(code:SchedulerFailureCode):SchedulerFailure=>({
    code,message:`Фоновий математичний аналіз: ${code}. Можна повторити обчислення.`,
  });
  function failure(job:Job,code:SchedulerFailureCode){
    if(disposed||target!==job)return;
    stop();const detail=retryMessage(code);
    if(job.restarts<cap){
      job.restarts++;queueMicrotask(()=>start(job));publish({phase:'waiting',metadata:job.metadata,recovery:detail});
    }else{
      target=undefined;job.resolve(freezeWire({status:'error',metadata:job.metadata,failure:detail}));
      publish({phase:'error',metadata:job.metadata,failure:detail});
    }
  }
  function start(job:Job){
    if(disposed||target!==job||session)return;
    const id=`${schedulerId}:${++sessionSequence}`;
    try{
      const worker=factory();
      const current:Session={id,worker,job,phase:'init',cleanup(){
        worker.removeEventListener('message',onMessage);worker.removeEventListener('error',onError);worker.removeEventListener('messageerror',onMessageError);
      }};
      const live=()=>!disposed&&session===current&&target===job;
      const onError=(event:Event)=>{event.preventDefault();if(live())failure(job,'worker-error');};
      const onMessageError=()=>{if(live())failure(job,'message-error');};
      const onMessage=(event:Event)=>{
        if(!live())return;
        const data:unknown=(event as MessageEvent<unknown>).data;
        if(!isAnalysisResponse(data)){
          if(isWireData(data)&&record(data)&&(
            (typeof data.purpose==='string'&&data.purpose!=='analysis')||isComputeResponse(data)||
            (typeof data.sessionId==='string'&&data.sessionId!==id)||
            (data.purpose==='analysis'&&isComputationMetadata(data)&&!sameComputation(job.metadata,data))))return;
          failure(job,'malformed-response');return;
        }
        if(data.sessionId!==id)return;
        if(data.type==='protocol-error'){failure(job,'malformed-response');return;}
        if(data.type==='ready'){
          if(current.phase!=='init')return;
          clearTimeout(timer);current.phase='run';
          timer=setTimeout(()=>{if(live())failure(job,'watchdog');},watchdogMs);
          const request:AnalysisRequest={purpose:'analysis',protocol:1,type:'run',sessionId:id,...job.metadata,snapshot:job.snapshot};
          try{worker.postMessage(request);}catch{if(live())failure(job,'post-message');}
          return;
        }
        if(!('requestId' in data)||!sameComputation(job.metadata,data))return;
        if(data.type==='started'){
          if(current.phase==='run')current.phase='started';
          return;
        }
        if(current.phase!=='started')return;
        if(data.type==='task-error'){failure(job,'runtime-error');return;}
        target=undefined;stop();
        const publication=freezeWire(structuredClone(data));
        job.resolve(freezeWire({status:'current',publication}));publish({phase:'current',publication});
      };
      if(disposed||target!==job){worker.terminate();return;}
      session=current;
      worker.addEventListener('message',onMessage);worker.addEventListener('error',onError);worker.addEventListener('messageerror',onMessageError);
      timer=setTimeout(()=>{if(live())failure(job,'startup-timeout');},startupMs);
      try{worker.postMessage({purpose:'analysis',protocol:1,type:'init',sessionId:id});}catch{if(live())failure(job,'post-message');}
    }catch{failure(job,'constructor');}
  }
  function submit(snapshot:AnalysisSnapshot,versions:DocumentVersions){
    const requestId=`${schedulerId}/${++sequence}`,base={requestId,documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0};
    let input:AnalysisRequest|undefined;
    try{
      if(isWireData(versions)&&record(versions)&&exact(versions,['documentEpoch','mathRevision','inputRevision','viewportRevision'])&&isDocumentVersions(versions)){
        const {documentEpoch,mathRevision,inputRevision,viewportRevision}=structuredClone(versions);
        const request={purpose:'analysis',protocol:1,type:'run',sessionId:'pending',requestId,documentEpoch,mathRevision,inputRevision,viewportRevision,snapshot};
        if(isAnalysisInput(request)){
          const copied:unknown=structuredClone(request);
          if(isAnalysisInput(copied)&&copied.type==='run')input=freezeWire(copied);
        }
      }
    }catch{/* Accessors and uncloneable or revoked proxies are invalid input. */}
    const metadata=Object.freeze(input?{requestId,documentEpoch:input.documentEpoch,mathRevision:input.mathRevision,inputRevision:input.inputRevision,viewportRevision:input.viewportRevision}:base);
    let resolve!:Job['resolve'];const completion=new Promise<AnalysisCompletion>(done=>{resolve=done;});
    if(disposed)resolve(freezeWire({status:'disposed',metadata}));
    else{
      clear('superseded');
      if(!input){const detail=retryMessage('invalid-request');resolve(freezeWire({status:'error',metadata,failure:detail}));publish({phase:'error',metadata,failure:detail});}
      else{
        const job:Job={metadata,snapshot:input.snapshot,restarts:0,resolve};target=job;
        queueMicrotask(()=>start(job));publish({phase:'waiting',metadata});
      }
    }
    return {requestId,completion};
  }
  return Object.freeze({
    submit,getSnapshot:()=>state,
    subscribe(listener:()=>void){if(disposed)return ()=>{};listeners.add(listener);return ()=>{listeners.delete(listener);};},
    cancel(){if(!disposed){clear('cancelled');publish({phase:'cancelled'});}},
    restart(){if(!disposed){clear('restarted');publish({phase:'idle'});}},
    dispose(){if(!disposed){disposed=true;clear('disposed');listeners.clear();state=Object.freeze({phase:'disposed'});}},
  });
}
