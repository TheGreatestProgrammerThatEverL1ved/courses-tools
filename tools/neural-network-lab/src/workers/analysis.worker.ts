import {analysisIdentity,isAnalysisInput,isAnalysisResponse} from './analysis-protocol.ts';
import type {AnalysisResponse} from './analysis-protocol.ts';
import {createCalculatorRuntime} from '../calculator/dependencies.ts';
import {recordAnalysis} from '../math/analysis/memo.ts';

const scope=self as DedicatedWorkerGlobalScope;
let sessionId:string|undefined,used=false;
const send=(response:AnalysisResponse)=>{
  if(!isAnalysisResponse(response))throw Error('invalid-analysis-response');
  scope.postMessage(response);
};
const fault=()=>send({type:'protocol-error',purpose:'analysis',protocol:1,sessionId:sessionId??'uninitialized'});
scope.addEventListener('messageerror',fault);
scope.addEventListener('message',(event:MessageEvent<unknown>)=>{
  const data=event.data;
  if(!isAnalysisInput(data)){fault();return;}
  if(data.type==='init'){
    if(sessionId!==undefined){fault();return;}
    sessionId=data.sessionId;send({...data,type:'ready'});return;
  }
  if(data.sessionId!==sessionId||used){fault();return;}
  used=true;
  const identity=analysisIdentity(data);
  try{
    send({...identity,type:'started'});
    const {rows,viewport,complexMode}=data.snapshot;
    const {width,height}=viewport;
    const recorder=recordAnalysis(),runtime=createCalculatorRuntime(viewport.coordinates?.angle,{width,height},{analysis:recorder.access,complexMode,collectAnalysis:true});
    const result=runtime.evaluate(rows);
    const response:AnalysisResponse=result.ok?{...identity,type:'result',entries:recorder.entries()}
      :{...identity,type:'result',entries:[],diagnostic:result.diagnostic};
    if(isAnalysisResponse(response))send(response);
    else send({...identity,type:'result',entries:[],diagnostic:{code:'document-budget',message:'Результат аналізу перевищує бюджет передачі.'}});
  }catch{send({...identity,type:'task-error'});}
});
