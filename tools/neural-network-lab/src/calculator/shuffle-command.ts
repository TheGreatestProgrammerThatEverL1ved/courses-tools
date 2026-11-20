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
export function createShuffleCommand(store:DocumentStore,changed:(busy:boolean,message:string)=>void,options:SchedulerOptions={},readViewport?:()=>PlotViewport|undefined,readContext?:ReadShuffleContext){
 let scheduler:ReturnType<typeof createComputationScheduler>|undefined,disposed=false,sequence=0;
 const basis=()=>{const s=store.getSnapshot();return JSON.stringify([s.versions,s.document.items,s.document.network,s.history.transactionActive]);};
 let captured='',capturedViewport='';
 const stop=(message='')=>{sequence++;scheduler?.dispose();scheduler=undefined;captured='';if(!disposed)changed(false,message);};
 const unsubscribe=store.subscribe(()=>{if(scheduler&&basis()!==captured)stop('Перемішування скасовано: документ змінився.');});
 return {
  async run(rowId:string,viewport?:PlotViewport){
   if(disposed||scheduler||store.getSnapshot().history.transactionActive)return;
   const context=readContext?.(),snapshot=store.getSnapshot();
   if(readContext&&(!context||context.complexMode!==snapshot.document.complexMode||!Object.entries(snapshot.versions).every(([key,value])=>context.metadata[key as keyof typeof snapshot.versions]===value))){
    changed(false,'Дочекайтеся актуальних обчислень перед перемішуванням.');return;
   }
   viewport=context?.viewport??readViewport?.()??viewport;capturedViewport=JSON.stringify(viewport)??'';
   const rows=calculatorRows(snapshot.document.items),bindings=mathItems(snapshot.document).flatMap(item=>item.binding?[{rowId:item.id,binding:item.binding}]:[]),network=snapshot.document.network||bindings.length?{...(snapshot.document.network?{model:snapshot.document.network}:{}),bindings}:undefined;
   if(!rows.some(row=>row.id===rowId))return;
   const token=++sequence;captured=basis();const active=createComputationScheduler({...options,maxAutomaticRestarts:0});scheduler=active;changed(true,'');
   if(disposed||token!==sequence)return;
   const projection=context?{...(context.analysis?{analysis:context.analysis}:{}),...(context.analysisFailure?{analysisFailure:context.analysisFailure}:{})}:{};
   const ticket=active.submit({rows,...(network?{network}:{}),realizeShuffle:rowId,...(viewport?{environment:viewport}:{}),
    ...(snapshot.document.complexMode?{complexMode:true as const}:{}),...projection},snapshot.versions);
   const completion=await ticket.completion;
   if(disposed||token!==sequence||captured!==basis())return;
   const latest=readContext?.();
   if(readContext?latest?.metadata!==context?.metadata||JSON.stringify(latest?.viewport)!==capturedViewport
    :readViewport&&(JSON.stringify(readViewport())??'')!==capturedViewport){stop('Перемішування скасовано: обчислення або розмір площини змінилися.');return;}
   if(completion.status!=='current'){stop(completion.status==='error'?completion.failure.message:'Перемішування скасовано.');return;}
   const result=completion.publication.result,target=result.ok?result.value.rows.find(row=>row.id===rowId):undefined;
   if(!result.ok||!target?.result.ok){stop(!result.ok?result.diagnostic.message:target&&!target.result.ok?target.result.diagnostic.message:'Результат рядка недоступний.');return;}
   const proposal=result.value.shuffleProposal??[];
   if(!proposal.length){stop('У цьому рядку немає shuffle, який потребує реалізації.');return;}
   // Dispose before mutation: our own command must not be cancelled by its
   // synchronous store notification. One batch is one shared history entry.
   scheduler?.dispose();scheduler=undefined;captured='';
   try{store.dispatch({type:'batch',commands:proposal.map(entry=>({type:'set-shuffle-orders' as const,id:entry.rowId,orders:entry.orders}))});changed(false,'Порядок перемішування збережено.');}
   catch(error){changed(false,(error as Error).message);}
  },
  revalidate(viewport:PlotViewport|undefined){if(scheduler&&(JSON.stringify(viewport)??'')!==capturedViewport)stop('Перемішування скасовано: розмір або вид площини змінився.');},
  cancel:()=>stop('Перемішування скасовано.'),
  dispose(){if(disposed)return;disposed=true;unsubscribe();stop();},
 };
}
