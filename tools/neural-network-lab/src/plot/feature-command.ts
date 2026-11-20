import {createComputationScheduler} from '../workers/scheduler.ts';
import type {ComputationPublication,SchedulerOptions} from '../workers/scheduler.ts';
import type {ComputeSnapshot,DocumentVersions} from '../workers/protocol.ts';
import {freezeWire} from '../workers/protocol.ts';
import {createMathItem} from '../state/items.ts';
import type {DocumentStore} from '../state/store.ts';
import {copyFeatureBinding,featurePointSource,featureSource,sameFeatureBranches} from '../math/analysis/feature-binding.ts';
import type {CurveInspection,InspectionResult} from '../math/analysis/inspection.ts';
import type {PlotViewport} from './sampling/contract.ts';
import {hasContinuousAst} from '../math/continuous.ts';
export interface InspectionTarget extends Pick<ComputeSnapshot,'analysis'|'analysisFailure'|'complexMode'> {readonly key:string;readonly publication:ComputationPublication;readonly versions:DocumentVersions;readonly selectedId:string;readonly viewport:PlotViewport;readonly rows:ComputeSnapshot['rows'];readonly network?:ComputeSnapshot['network']}
export type FeatureState=Readonly<{phase:'idle'|'pending';message?:string}>|Readonly<{phase:'error';message:string}>|Readonly<{phase:'current';result:InspectionResult;target:InspectionTarget}>;
export function usesNativeParameter(target:InspectionTarget|undefined):boolean{
 if(!target?.publication.result.ok)return false;
 const rows=new Map(target.publication.result.value.rows.map(row=>[row.id,row])),seen=new Set<string>(),pending=[target.selectedId];
 while(pending.length){const id=pending.pop()!;if(seen.has(id))continue;seen.add(id);const row=rows.get(id);if(!row)continue;
  if(id===target.selectedId&&row.parameters.some(p=>p==='t'||p==='theta')||hasContinuousAst(row.ast))return true;
  pending.push(...row.dependencies);
 }
 return false;
}
/** A separate instance of the existing latest-only scheduler. Final target
 * equality includes accepted publication identity and the actual DOM extent. */
export function createFeatureCommand(store:DocumentStore,getTarget:()=>InspectionTarget|undefined,options:SchedulerOptions={}){
 let lane:ReturnType<typeof createComputationScheduler>|undefined,state:FeatureState=Object.freeze({phase:'idle'}),sequence=0,disposed=false;
 const listeners=new Set<()=>void>();let basis:InspectionTarget|undefined;
 const matches=(t:InspectionTarget)=>{const current=getTarget();return current?.key===t.key&&current.publication===t.publication;};
 const publish=(next:FeatureState)=>{if(disposed)return;state=freezeWire(next);for(const listener of [...listeners])try{listener();}catch{/* Isolate observers. */}};
 const cancel=()=>{sequence++;basis=undefined;lane?.cancel();publish({phase:'idle'});};
 const revalidate=()=>{if(basis&&!matches(basis))cancel();};
 const unsubscribe=store.subscribe(revalidate);
 return {
  getSnapshot:()=>state,subscribe:(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};},revalidate,cancel,
  valid:()=>state.phase==='current'&&matches(state.target),
  async run(mode:CurveInspection['mode'],otherId?:string,x?:number,cursor?:readonly [number,number]){
   const target=getTarget();if(disposed||!target)return;const token=++sequence;basis=target;
   const parameter=usesNativeParameter(target);
   const query:CurveInspection={sourceId:target.selectedId,mode,viewport:target.viewport,...(parameter?{parameter:true as const}:{}),...(mode==='trace'?{x,...(cursor?{cursor}:{})}:{}),...(mode==='intersections'?{otherId}:{}),budget:{maxTimeMs:1000,maxEvaluations:4000,maxVertices:128,maxIntervals:1024}};
   publish({phase:'pending'});if(token!==sequence||!matches(target))return;
    lane??=createComputationScheduler(options);const {complexMode,analysis,analysisFailure}=target;
    const done=await lane.submit({rows:target.rows,inspection:query,...(target.network?{network:target.network}:{}),
      ...(complexMode?{complexMode}:{}),...(analysis?{analysis}:{}),...(analysisFailure?{analysisFailure}:{})},target.versions).completion;
   if(disposed||token!==sequence)return;if(!matches(target)){cancel();return;}
   if(done.status!=='current'){publish({phase:'error',message:done.status==='error'?done.failure.message:'Дослідження скасовано.'});return;}
   const outcome=done.publication.inspection;if(!outcome?.ok){publish({phase:'error',message:outcome&&!outcome.ok?outcome.diagnostic.message:'Результат дослідження недоступний.'});return;}
   publish({phase:'current',result:outcome.value,target});
  },
  save(index:number,live:boolean){
   if(disposed||state.phase!=='current'||!matches(state.target)||store.getSnapshot().history.transactionActive)return;
   const {result,target}=state,point=result.points[index];if(!point||live&&result.status!=='complete')return;
   const symbols=new Set(target.publication.result.ok?target.publication.result.value.symbols.map(s=>s.symbol):[]);let suffix=1;while(symbols.has('P_'+suffix))suffix++;
   const symbol='P_'+suffix,sources=point.kind==='intersection'?[result.query.sourceId,result.query.otherId!]:[result.query.sourceId],
    sameKind=result.points.filter(p=>p.kind===point.kind&&sameFeatureBranches(p.branches,point.branches)).sort((a,b)=>result.parameterDomain?(a.parameter??0)-(b.parameter??0)||(a.otherParameter??0)-(b.otherParameter??0):result.spatialDomain&&point.kind==='trace'?a.coordinates[1]-b.coordinates[1]:a.coordinates[0]-b.coordinates[0]),featureBinding=live?copyFeatureBinding(point.kind==='trace'?{kind:'trace',symbol,sources,x:point.parameter??point.coordinates[0],...(result.spatialDomain?{spatial:result.spatialDomain,ordinal:point.traceOrdinal??sameKind.indexOf(point),expectedCount:point.traceCount??sameKind.length}:{}),...(point.branches?{branches:point.branches}:{}),...(result.parameterDomain?{parameter:true}:{})}:{kind:point.kind,symbol,sources,...(result.secondParameterDomain?{secondInterval:result.secondParameterDomain}:{}),...(result.spatialDomain?{spatial:result.spatialDomain}:{}),...(point.branches?{branches:point.branches}:{}),...(result.parameterDomain?{parameter:true}:{}),interval:result.parameterDomain??[result.query.viewport.xMin,result.query.viewport.xMax],ordinal:sameKind.indexOf(point),expectedCount:sameKind.length}):undefined,
    item={...createMathItem(featureBinding?featureSource(featureBinding):featurePointSource(symbol,point.coordinates)),...(featureBinding?{featureBinding}:{}),pointLabel:{text:symbol,visible:true}};
   // A command is the only mutation; all data above belongs to this exact
   // accepted frame. No observer/await can intervene before dispatch.
   store.dispatch({type:'add-items',items:[item],afterId:target.selectedId});store.selectItem(item.id);return item.id;
  },
  dispose(){if(disposed)return;disposed=true;sequence++;basis=undefined;unsubscribe();lane?.dispose();lane=undefined;listeners.clear();},
 };
}
