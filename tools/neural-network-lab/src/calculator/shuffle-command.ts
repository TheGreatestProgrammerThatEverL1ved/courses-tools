import {calculatorRows} from './tables/projection.ts';
import {mathItems} from '../state/items.ts';
import type {DocumentStore} from '../state/store.ts';
import type {PlotViewport} from '../plot/sampling/contract.ts';
import {createComputationScheduler} from '../workers/scheduler.ts';
import type {SchedulerOptions} from '../workers/scheduler.ts';
import type {ComputationMetadata,ComputeSnapshot} from '../workers/protocol.ts';

export interface ShuffleContext extends Pick<ComputeSnapshot,'complexMode'|'analysis'|'analysisFailure'> {
 readonly metadata:ComputationMetadata;
 readonly viewport:PlotViewport;
}
export type ReadShuffleContext=()=>ShuffleContext|undefined;

/** Explicit stochastic action in the existing Worker/scheduler protocol.
 * A proposal is data until every source/version fence still matches. */
export function createShuffleCommand(store:DocumentStore,changed:(busy:boolean,message:string)=>void,options:SchedulerOptions={},readViewport?:()=>PlotViewport|undefined,readContext?:ReadShuffleContext,kind:'shuffle'|'random'='shuffle'){
 const isRandom=kind==='random',action=isRandom?'Вибірку':'Перемішування';
 let scheduler:ReturnType<typeof createComputationScheduler>|undefined,disposed=false,sequence=0;
  let captured:ReturnType<DocumentStore['getSnapshot']>|undefined,capturedHistory:object|undefined,capturedViewport='';
  const current=()=>{
    const latest=store.getSnapshot();
    return !!captured&&captured.document===latest.document&&captured.versions===latest.versions
      &&capturedHistory===store.getHistoryIdentity()&&!latest.history.transactionActive;
  };
  const stop=(message='')=>{sequence++;scheduler?.dispose();scheduler=undefined;captured=undefined;capturedHistory=undefined;if(!disposed)changed(false,message);};
  const unsubscribe=store.subscribe(()=>{if(scheduler&&!current())stop(`${action} скасовано: документ змінився.`);});
 return {
  async run(rowId:string,viewport?:PlotViewport){
   if(disposed||scheduler||store.getSnapshot().history.transactionActive)return;
   const context=readContext?.(),snapshot=store.getSnapshot();
   if(readContext&&(!context||context.complexMode!==snapshot.document.complexMode||!Object.entries(snapshot.versions).every(([key,value])=>context.metadata[key as keyof typeof snapshot.versions]===value))){
     changed(false,'Дочекайтеся актуальних обчислень.');return;
   }
   viewport=context?.viewport??readViewport?.()??viewport;capturedViewport=JSON.stringify(viewport)??'';
   const rows=calculatorRows(snapshot.document.items),bindings=mathItems(snapshot.document).flatMap(item=>item.binding?[{rowId:item.id,binding:item.binding}]:[]),network=snapshot.document.network||bindings.length?{...(snapshot.document.network?{model:snapshot.document.network}:{}),bindings}:undefined;
   if(!rows.some(row=>row.id===rowId))return;
    const token=++sequence;captured=snapshot;capturedHistory=store.getHistoryIdentity();const active=createComputationScheduler({...options,maxAutomaticRestarts:0});scheduler=active;changed(true,'');
   if(disposed||token!==sequence)return;
   const projection=context?{...(context.analysis?{analysis:context.analysis}:{}),...(context.analysisFailure?{analysisFailure:context.analysisFailure}:{})}:{};
    const ticket=active.submit({rows,...(network?{network}:{}),...(isRandom?{realizeRandom:rowId}:{realizeShuffle:rowId}),...(viewport?{environment:viewport}:{}),
    ...(snapshot.document.complexMode?{complexMode:true as const}:{}),...projection},snapshot.versions);
   const completion=await ticket.completion;
    if(disposed||token!==sequence||!current())return;
   const latest=readContext?.();
   if(readContext?latest?.metadata!==context?.metadata||JSON.stringify(latest?.viewport)!==capturedViewport
     :readViewport&&(JSON.stringify(readViewport())??'')!==capturedViewport){stop(`${action} скасовано: обчислення або розмір площини змінилися.`);return;}
    if(completion.status!=='current'){stop(completion.status==='error'?completion.failure.message:`${action} скасовано.`);return;}
   const result=completion.publication.result,target=result.ok?result.value.rows.find(row=>row.id===rowId):undefined;
   if(!result.ok||!target?.result.ok){stop(!result.ok?result.diagnostic.message:target&&!target.result.ok?target.result.diagnostic.message:'Результат рядка недоступний.');return;}
    const commands=isRandom?(result.value.randomProposal??[]).map(entry=>({type:'set-random-samples' as const,id:entry.rowId,samples:entry.samples}))
      :(result.value.shuffleProposal??[]).map(entry=>({type:'set-shuffle-orders' as const,id:entry.rowId,orders:entry.orders}));
    if(!commands.length){stop(isRandom?'У цьому рядку немає доступного випадкового виклику.':'У цьому рядку немає shuffle, який потребує реалізації.');return;}
   // Dispose before mutation: our own command must not be cancelled by its
   // synchronous store notification. One batch is one shared history entry.
    scheduler?.dispose();scheduler=undefined;captured=undefined;capturedHistory=undefined;
    try{store.dispatch({type:'batch',commands});changed(false,isRandom?'Фактичні значення вибірки збережено.':'Порядок перемішування збережено.');}
   catch(error){changed(false,(error as Error).message);}
  },
   revalidate(viewport:PlotViewport|undefined){if(scheduler&&(JSON.stringify(viewport)??'')!==capturedViewport)stop(`${action} скасовано: розмір або вид площини змінився.`);},
   cancel:()=>stop(`${action} скасовано.`),
  dispose(){if(disposed)return;disposed=true;unsubscribe();stop();},
 };
}
