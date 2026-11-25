import {presentationResolver} from './presentation/resolve.ts';
import type {ResolvedPresentation} from './presentation/resolve.ts';
import type {EvaluatedRow} from '../calculator/dependencies.ts';
import {calculatorRows,plotItems} from '../calculator/tables/projection.ts';
import { planeViewport, coordinateSettings } from './coordinates/transform.ts';
import { bindingExists } from '../network/bindings.ts';
import type { NetworkRequest, NetworkFrame } from '../network/compute.ts';
import { pointInViewport } from './preview.ts';
import { projectPreview } from './preview.ts';
import type { PlotPreview } from './preview.ts';
import { createReserveLane, mergeReserveRows, reserveEntry, reserveFitsPreview } from './reserve.ts';
import type { ReserveEntry, ReserveWorker } from './reserve.ts';
import { sameReserveBranches } from './reserve-family.ts';
import { projectReserveFeatures } from './reserve-features.ts';
import { defaultCurveStyle, defaultPointStyle } from './styles.ts';
import type { PointStyle, CurveStyle } from './styles.ts';
import { defaultCurveLabel } from './curve-label.ts';
import type { CurveLabel } from './curve-label.ts';
import { defaultPointLabel } from './point-label.ts';
import type { PointLabel } from './point-label.ts';
import { mathItems, defaultViewport } from '../state/index.ts';
import type { DocumentStore, MathItem } from '../state/index.ts';
import type { ComputationPublication, createComputationScheduler } from '../workers/scheduler.ts';
import type { CalculatorDocument, CalculatorResult, CalculatorDiagnostic } from '../calculator/dependencies.ts';
import type { PlotViewport, SampledCurve } from './sampling/contract.ts';
import { isViewport } from './sampling/contract.ts';
import type { NumericPoint } from '../math/contract.ts';
import { createCurveFitCommand } from './curve-fit-command.ts';
import type { CurveFitSessionOptions } from './curve-fit-command.ts';
import { transformViewport } from './viewport-transform.ts';
import { fitPointViewport, zoomViewport } from './viewport.ts';
import type { ZoomDirection } from './viewport.ts';
import { createViewportLock } from './viewport-lock.ts';
import { createViewportGesture } from './viewport-gesture.ts';
import {createAnalysisScheduler} from '../workers/analysis-scheduler.ts';
import {rowUsesAnalysis} from '../calculator/syntax/analysis-source.ts';
import type {ComputeSnapshot,DocumentVersions} from '../workers/protocol.ts';
import {canPrepareReserve, canReserveEvaluatedDocument, isReserveCandidate, spatialReserveViewport} from '../workers/reserve-protocol.ts';
import type {ShuffleContext} from '../calculator/shuffle-command.ts';

export const EDITOR_CURVE_ID = 'editor-expression';
export interface PlotDisplay {
  elementStyles?:readonly ResolvedPresentation[];
  markerStyles?:readonly ResolvedPresentation[];
  curveVisible?:boolean;pointVisible?:boolean;
  presentationErrors?:ResolvedPresentation['errors'];
  network?: NetworkFrame;
  visible: boolean; style: CurveStyle; pointStyle: PointStyle; pointLabel: PointLabel; curveLabel: CurveLabel;
  phase: 'empty' | 'waiting' | 'ready' | 'partial' | 'domain' | 'error'; message: string;
  viewport?: PlotViewport; curve?: SampledCurve; preview?: PlotPreview; point?: NumericPoint;
  plots?: readonly PlotItemDisplay[];
  calculation?: CalculatorResult<CalculatorDocument>;
  calculationVersions?: DocumentVersions;
  plotErrors?: Readonly<Record<string,CalculatorDiagnostic>>;
  analysisPhase?: 'waiting'|'error'|'cancelled';
}
export interface PlotItemDisplay extends Omit<PlotDisplay,'plots'|'calculation'> { readonly id:string; readonly source:string }
type Scheduler = ReturnType<typeof createComputationScheduler>;
export interface FrameClock { request(callback: () => void): number; cancel(id: number): void }
const frameClock: FrameClock = { request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) };
const defaults={visible:true,style:defaultCurveStyle,pointStyle:defaultPointStyle,pointLabel:defaultPointLabel,curveLabel:defaultCurveLabel};
const presentation=(item:MathItem)=>({visible:item.visible,style:item.curveStyle,pointStyle:item.pointStyle,pointLabel:item.pointLabel,curveLabel:item.curveLabel});
function asPreview(value: NumericPoint | SampledCurve, origin: PlotPreview['origin']): PlotPreview {
  if ('kind' in value) return Object.freeze({kind:'point',point:value,origin});
  const {status,stats,tolerancePx,...shape}=value;
  return Object.freeze({kind:'curve',...shape,partial:status!=='sampled',origin});
}

/** One document, one latest-only scheduler and one atomic accepted publication.
 * A compatible reserve can contribute only to waiting presentation. */
export function createPlotSession(store: DocumentStore, scheduler: Scheduler, display: (state: PlotDisplay) => void,
  clock = frameClock, fitOptions?: CurveFitSessionOptions, viewportLock = createViewportLock(), createReserveWorker?: () => ReserveWorker) {
  let width=0,height=0,wanted='',frame:number|undefined,disposed=false,refreshGeneration=0,acceptanceGeneration=0,submittedKey='';
  let lastDisplay:PlotDisplay|undefined,lastPresentation='';
  const presentationKey=()=>JSON.stringify([plotItems(store.getSnapshot().document.items).map(i=>[i.id,presentation(i)]),store.getSnapshot().session.selectedItemId]);
  let previewBase:{compatibility:string;geometry:ReadonlyMap<string,PlotPreview>}|undefined;
  const reserveLane=createReserveLane(createReserveWorker);
  let reserveBase:ReadonlyMap<string,ReserveEntry>|undefined, reserveAttempt:ComputationPublication['metadata']|undefined;
  let reserveFeatureSignature:string|undefined;
  let transactionActive=false;
  let acceptedPresentation:{compatibility:string;rows:ReadonlyMap<string,EvaluatedRow>}|undefined;
  let accepted:{key:string;publication:ComputationPublication;featureProjection:ReturnType<typeof projectReserveFeatures>}|undefined;
  let staleNetwork:{epoch:number;frame:NetworkFrame;bases:ReadonlyMap<string,PlotPreview>}|undefined;
  let analysisLane:ReturnType<typeof createAnalysisScheduler>|undefined;
  let analysisTarget:{key:string;phase:'waiting'|'current'|'error'|'cancelled';projection:Pick<ComputeSnapshot,'analysis'|'analysisFailure'>}|undefined;
  const modelKeys=new WeakMap<object,number>();let nextModelKey=0;
  const modelKey=(model:object|undefined)=>{if(!model)return null;let key=modelKeys.get(model);if(key===undefined){key=++nextModelKey;modelKeys.set(model,key);}return key;};
  const target=()=>{
    const s=store.getSnapshot(),items=mathItems(s.document),rows=calculatorRows(s.document.items);
    const bindings=items.flatMap(i=>i.binding?[{rowId:i.id,binding:i.binding}]:[]);
    const network:NetworkRequest|undefined=s.document.network||bindings.length?{...(s.document.network?{model:s.document.network}:{}),bindings}:undefined;
    const viewport=planeViewport({...s.document.viewport,width,height}),selected=mathItems(s.document).find(i=>i.id===s.session.selectedItemId);
    const complexMode=s.document.complexMode;
    const base=JSON.stringify([rows,bindings,modelKey(network?.model),s.versions,viewport,complexMode]);
    const analysis=analysisTarget?.key===base?analysisTarget:undefined;
    return {rows,network,hasWork:!!rows.length||!!network,source:selected?.source??'',selected,versions:s.versions,viewport,base,complexMode,analysis,
      key:base+(analysis?.phase??'waiting'),compatibility:JSON.stringify([rows,bindings,modelKey(network?.model),s.versions.documentEpoch,s.versions.mathRevision,s.versions.inputRevision,coordinateSettings(s.document.viewport),width,height,complexMode])};
  };
  const curveFit=createCurveFitCommand(store,currentCurve,fitOptions?.createFitScheduler);
  const viewportGestures=createViewportGesture(store,viewportLock,curveFit.cancel);
  const unsubscribeLock=viewportLock.subscribe(()=>{if(viewportLock.getSnapshot())curveFit.cancel();});
  function show(next:PlotDisplay){
    if(disposed)return;
    const current=target(),byId=new Map(next.plots?.map(p=>[p.id,p])??[]),calculated=next.calculation?.ok?new Map(next.calculation.value.rows.map(row=>[row.id,row])):acceptedPresentation?.compatibility===current.compatibility?acceptedPresentation.rows:undefined;
    const plots=plotItems(store.getSnapshot().document.items).flatMap<PlotItemDisplay>(item=>{
      const old=byId.get(item.id);if(!old)return [];
      const base={...old,elementStyles:undefined,markerStyles:undefined,curveVisible:undefined,pointVisible:undefined,presentationErrors:undefined,...presentation(item)},point=item.binding&&bindingExists(store.getSnapshot().document.network,item.binding)?next.network?.points[item.id]:undefined;
      if(!item.presentation)return point?[base,{...base,id:item.id+':current',curve:undefined,preview:undefined,point}]:[base];
      const resolver=presentationResolver(item,calculated?.get(item.id)),root=resolver.resolve(),shape=old.curve??(old.preview?.kind==='curve'?old.preview:undefined);
      const elementStyles=resolver.hasLists&&(shape?.topology==='points'||shape?.branchKeys)?shape.segments.map((_,i)=>resolver.resolve(shape.elementIndices?.[i]??i,shape.elementPositions?.[i]??shape.elementIndices?.[i]??i)):undefined;
      const markerStyles=resolver.hasLists&&shape?.markers?shape.markers.map(marker=>resolver.resolve(marker.elementIndex??0,marker.elementPosition??marker.elementIndex??0)):undefined;
      const curve={...base,...root,presentationErrors:root.errors,...(elementStyles?{elementStyles}:{}),...(markerStyles?{markerStyles}:{}),visible:elementStyles?item.visible:root.visible&&(!base.point||root.pointVisible)};
      return point?[curve,{...curve,id:item.id+':current',curve:undefined,preview:undefined,point,elementStyles:undefined,markerStyles:undefined,visible:root.visible&&root.pointVisible}]:[curve];
    });
    const selected=plots.find(p=>p.id===current.selected?.id),view=current.selected?presentation(current.selected):defaults;
    const analysisPhase=current.analysis?.phase??(current.rows.some(rowUsesAnalysis)&&isViewport(current.viewport)?'waiting':undefined);
    lastDisplay={...next,...view,curve:selected?.curve,point:selected?.point,preview:selected?.preview,plots,analysisPhase:analysisPhase==='current'?undefined:analysisPhase,
      calculationVersions:next.calculation?current.versions:undefined};
    lastPresentation=presentationKey();display(lastDisplay);
  }
  function revokeReserve(){
    reserveLane.cancel();reserveBase=undefined;reserveAttempt=undefined;reserveFeatureSignature=undefined;
  }
  function revoke(fenceAcceptance=true){
    if(fenceAcceptance)++acceptanceGeneration;
    revokeReserve();
    previewBase=undefined;accepted=undefined;acceptedPresentation=undefined;
  }
  function maybeReserve(current:ReturnType<typeof target>){
    const exact=accepted,state=scheduler.getSnapshot();
    if(!exact||exact.key!==current.key||transactionActive||state.phase!=='current'||state.publication!==exact.publication
      ||reserveAttempt===exact.publication.metadata
      ||!exact.publication.geometry||exact.publication.geometry.diagnostic||current.analysis&&current.analysis.phase!=='current')return;
    const analysis=current.analysis?.projection.analysis, rows=exact.featureProjection?.rows;
    if(!rows||!canPrepareReserve({rows,network:current.network,analysis}))return;
    if(!exact.publication.result.ok||!canReserveEvaluatedDocument(exact.publication.result.value))return;
    const parametric=new Set(exact.publication.result.value.rows.filter(row=>row.kind==='curve'
      &&(row.parameters.includes('t')||row.parameters.includes('theta'))).map(row=>row.id));
    const compatible=new Map<string,ReserveEntry>();
    const families:{id:string;source:string}[]=[];
    const refill=exact.publication.geometry.curves.flatMap(({id,source,result})=>{
      if(parametric.has(id)||!result.ok||'kind' in result.value)return [];
      const old=reserveBase?.get(id),base=old?.preview;
      if(old&&base?.kind==='curve'&&base.origin.source===source&&base.topology===result.value.topology&&sameReserveBranches(base,result.value)){
        compatible.set(id,old);
        if(reserveFitsPreview(base,current.viewport,.25))return [];
      }
      if(!isReserveCandidate(result.value))return [];
      if(result.value.branchKeys){families.push({id,source});return [];}
      return [{id,source}];
    });
    // Expensive families must not consume the whole speculative meter before
    // an independent ordinary curve gets its first chance.
    refill.push(...families);
    if(!refill.length)return;
    reserveAttempt=exact.publication.metadata;
    reserveLane.start({rows,...(current.network?{network:current.network}:{}),
      ...(analysis?{analysis}:{}),...(current.complexMode?{complexMode:true as const}:{}),
      plot:{curves:refill,viewport:current.viewport}},(requestId,geometry)=>{
      const state=scheduler.getSnapshot();
      if(disposed||accepted!==exact||target().key!==current.key
        ||state.phase!=='current'||state.publication!==exact.publication)return;
      const bases=new Map<string,ReserveEntry>();
      for(const row of geometry.curves){
        if(!row.result.ok||'kind' in row.result.value)continue;
        const base=previewBase?.geometry.get(row.id);
        if(base?.kind!=='curve'||base.topology!==row.result.value.topology||!sameReserveBranches(base,row.result.value))continue;
        const reserveFamily=row.result.value.branchKeys?true as const:undefined;
        const viewport=row.result.value.topology&&!reserveFamily?spatialReserveViewport(geometry.viewport):geometry.viewport;
        const certifiedAxisLine=geometry.axisLines?.find(line=>line.id===row.id);
        const origin=Object.freeze({key:exact.publication.metadata.requestId,source:row.source,viewport,requestId,sessionId:requestId,
          ...(reserveFamily?{reserveFamily}:{}),
          ...(certifiedAxisLine?{certifiedAxisLine}:{})});
        bases.set(row.id,reserveEntry(row.id,asPreview(row.result.value,origin),row.result.value.stats.vertices));
      }
      reserveBase=mergeReserveRows(compatible,bases,current.viewport);
      // Never republish or replace accepted display to announce reserve readiness.
    });
  }
  function accept(publication:ComputationPublication,key:string,generation:number){
    const computation=scheduler.getSnapshot(),current=target();
    if(disposed||generation!==acceptanceGeneration||current.key!==key||computation.phase!=='current'||computation.publication!==publication)return;
    const geometry=publication.geometry;
    if(!publication.result.ok){revoke();show({...defaults,phase:'error',message:publication.result.diagnostic.message,viewport:current.viewport,calculation:publication.result});return;}
    if(!geometry||geometry.automatic!==true||JSON.stringify(geometry.viewport)!==JSON.stringify(current.viewport))return;
    const byId=new Map(current.rows.map(r=>[r.id,r.source]));
    if(geometry.curves.some(r=>byId.get(r.id)!==r.source))return;
    const featureProjection=projectReserveFeatures(current.rows,publication.result.value,geometry);
    if(reserveFeatureSignature!==featureProjection?.signature)revokeReserve();
    reserveFeatureSignature=featureProjection?.signature;
    const bases=new Map<string,PlotPreview>(),plots:PlotItemDisplay[]=[];
    for(const row of geometry.curves){
      if(!row.result.ok)continue;
      const value=row.result.value,origin=Object.freeze({key,source:row.source,viewport:current.viewport,requestId:publication.metadata.requestId,sessionId:publication.sessionId});
      const preview=asPreview(value,origin);
      bases.set(row.id,preview);
      const partial=!('kind' in value)&&value.status!=='sampled',domain=!('kind' in value)&&!value.segments.length&&!value.markers?.length&&value.gaps.some(g=>g.reason==='domain');
      plots.push({...defaults,id:row.id,source:row.source,viewport:current.viewport,phase:partial?'partial':domain?'domain':'ready',message:'',...('kind' in value?{point:value}:{curve:value})});
    }
    acceptedPresentation={compatibility:current.compatibility,rows:new Map(publication.result.value.rows.map(row=>[row.id,row]))};
    previewBase={compatibility:current.compatibility,geometry:bases};accepted={key,publication,featureProjection};
    staleNetwork=publication.network?{epoch:current.versions.documentEpoch,frame:publication.network,bases:new Map([...bases].filter(([id])=>current.network?.bindings.some(b=>b.rowId===id)))}:undefined;
    const selected=geometry.curves.find(r=>r.id===current.selected?.id),selectedError=selected&&!selected.result.ok?selected.result.diagnostic:undefined;
    const plotErrors=Object.fromEntries(geometry.curves.flatMap(r=>r.result.ok?[]:[[r.id,r.result.diagnostic]]));
    const failures=publication.result.value.rows.filter(r=>!r.result.ok),partial=plots.some(p=>p.phase==='partial'),domain=plots.length===1&&plots[0].phase==='domain';
    const error=geometry.diagnostic??(plots.length===0?selectedError??failures.find(r=>r.id===current.selected?.id)?.result:undefined);
    const diagnostic=error&&'ok' in error?!error.ok?error.diagnostic:undefined:error;
    const failedPoint=failures.some(row=>row.id===current.selected?.id&&row.kind==='point');
    const selectedPlot=plots.find(plot=>plot.id===current.selected?.id);
    const offscreenPoint=selectedPlot?.point&&!pointInViewport(selectedPlot.point,current.viewport);
    show({...defaults,phase:diagnostic?(diagnostic.code==='domain-error'&&!failedPoint?'domain':'error'):partial||failures.length||Object.keys(plotErrors).length?'partial':domain?'domain':'ready',viewport:current.viewport,plots,calculation:publication.result,plotErrors,network:publication.network,
      message:diagnostic?.message??(offscreenPoint?'Точка поза видимою областю. Оберіть fit точки, щоб побачити її.':partial?'Криву побудовано частково: залишилися неуточнені ділянки або вичерпано бюджет.':domain?'Вираз не визначений у цій області.':plots.length?'Графіки й точки побудовано.':'Обчислення рядків завершено; у видимій області немає побудов.')});
    if(!disposed)maybeReserve(current);
  }
  function submit(){
    frame=undefined;if(disposed)return;const current=target();if(!current.hasWork||!isViewport(current.viewport))return;
    if(!current.analysis&&current.rows.some(rowUsesAnalysis)){
      analysisLane??=createAnalysisScheduler();
      const request={key:current.base,phase:'waiting' as const,projection:{}};
      analysisTarget=request;
      const ticket=analysisLane.submit({rows:current.rows,viewport:current.viewport,...(current.network?.bindings.length?{network:current.network}:{}),...(current.complexMode?{complexMode:true as const}:{})},current.versions);
      void ticket.completion.then(outcome=>{
        if(disposed||analysisTarget!==request||target().base!==request.key)return;
        if(outcome.status==='current'){
          const {entries,diagnostic}=outcome.publication;
          analysisTarget={key:request.key,phase:diagnostic?'error':'current',projection:{analysis:entries,...(diagnostic?{analysisFailure:diagnostic}:{})}};
        }else if(outcome.status==='error'){
          analysisTarget={key:request.key,phase:'error',projection:{analysisFailure:{code:'engine-error',message:outcome.failure.message,reason:outcome.failure.code}}};
        }else return;
        refresh();
      });
    }
    const generation=acceptanceGeneration;submittedKey=current.key;
    const ticket=scheduler.submit({rows:current.rows,...(current.complexMode?{complexMode:true as const}:{}),...current.analysis?.projection,...(current.network?{network:current.network}:{}),plot:{curves:[],automatic:true,viewport:current.viewport}},current.versions);
    void ticket.completion.then(result=>{if(result.status==='current')accept(result.publication,current.key,generation);});
  }
  function refresh(){
    if(disposed)return;const previous=refreshGeneration;curveFit.revalidate();if(disposed||previous!==refreshGeneration)return;
    const current=target();
    const wasActive=transactionActive;
    transactionActive=store.getSnapshot().history.transactionActive;
    // A reservation with no actual viewport change cannot stale this exact
    // origin. Let its in-flight reserve finish; the first new target fences it.
    if(analysisTarget&&analysisTarget.key!==current.base){analysisTarget=undefined;analysisLane?.cancel();}
    if(wanted===current.key){
      if(lastDisplay&&lastPresentation!==presentationKey())show(lastDisplay);
      if(wasActive&&!transactionActive)maybeReserve(current);
      return;
    }
    const generation=++refreshGeneration,live=()=>!disposed&&generation===refreshGeneration;wanted=current.key;
    reserveLane.cancel();
    if(staleNetwork&&(staleNetwork.epoch!==current.versions.documentEpoch||staleNetwork.frame.networkId!==current.network?.model?.id))staleNetwork=undefined;
    if(previewBase?.compatibility!==current.compatibility||!current.hasWork||!isViewport(current.viewport))revoke();
    accepted=undefined;if(frame!==undefined)clock.cancel(frame);frame=undefined;
    if(!current.hasWork){scheduler.cancel();if(live())show({...defaults,phase:'empty',message:'Введіть вираз у панелі «Функції».',viewport:isViewport(current.viewport)?current.viewport:undefined,plots:[]});}
    else if(!isViewport(current.viewport)){scheduler.cancel();if(live())show({...defaults,phase:'error',message:width&&height?'Область графіка або розмір панелі поза допустимими межами.':'Очікування розміру панелі.',plots:[]});}
    else {
      const plots:PlotItemDisplay[]=[];
      let usesReserve=false, usesPartialReserve=false;
      for(const row of current.rows){
        const binding=current.network?.bindings.find(b=>b.rowId===row.id)?.binding, exactBase=previewBase?.geometry.get(row.id);
        const wide=reserveBase?.get(row.id)?.preview;
        const base=wide&&wide.kind==='curve'&&exactBase?.kind==='curve'&&wide.topology===exactBase.topology&&wide.origin.source===row.source
          &&sameReserveBranches(wide,exactBase)
          &&reserveFitsPreview(wide,current.viewport)?wide:
          exactBase??(binding&&bindingExists(current.network?.model,binding)?staleNetwork?.bases.get(row.id):undefined);
        if(base){
          usesReserve||=base===wide;usesPartialReserve||=base===wide&&base.kind==='curve'&&base.partial;
          plots.push({...defaults,...row,phase:'waiting',message:'',viewport:current.viewport,preview:projectPreview(base,current.viewport)});
        }
      }
      show({...defaults,network:staleNetwork?.frame,phase:'waiting',message:usesPartialReserve?
        'Обчислення графіка… Показано попередню геометрію з неуточненими ділянками.':usesReserve?
        'Обчислення графіка… Показано попередню геометрію; точна побудова ще обчислюється.':
        plots.length?'Обчислення графіка… Показано попередню геометрію в поточному виді; нові ділянки ще не побудовано.':current.network?'Оновлюється: попередній кадр мережі не є результатом нових параметрів.':'Обчислення графіка…',viewport:current.viewport,plots});
      if(live())frame=clock.request(submit);
    }
  }
  function currentGeometry(extent:Readonly<{width:number;height:number}>){
    const snapshot=store.getSnapshot(),current=target(),computation=scheduler.getSnapshot();
    if(disposed||viewportLock.getSnapshot()||snapshot.history.transactionActive||!current.selected?.visible||!accepted||accepted.key!==current.key||!isViewport(current.viewport)
      ||extent.width!==width||extent.height!==height||computation.phase!=='current'||computation.publication!==accepted.publication)return;
    const row=accepted.publication.geometry?.curves.find(r=>r.id===current.selected!.id&&r.source===current.selected!.source);
    return row?.result.ok?{current,publication:accepted.publication,value:row.result.value}:undefined;
  }
  function currentCurve(){
    if(!fitOptions||target().selected?.binding)return;const selected=currentGeometry(fitOptions.readExtent());if(!selected||'kind' in selected.value||selected.value.topology)return;
    const {current,publication}=selected;
    const linkedIds=current.network?.bindings.length?new Set(current.network.bindings.map(({rowId})=>rowId)):undefined;
    const network=linkedIds&&current.rows.some(row=>row.featureBinding?.sources.some(id=>linkedIds.has(id)))?current.network:undefined;
    return {key:current.key+'|'+current.selected!.id,publication,versions:current.versions,
      snapshot:{curve:current.rows.find(row=>row.id===current.selected!.id)!,rows:current.rows,...(network?{network}:{}),...(current.complexMode?{complexMode:true as const}:{}),...current.analysis?.projection,viewport:{...store.getSnapshot().document.viewport,xMin:current.viewport.xMin,xMax:current.viewport.xMax,yMin:current.viewport.yMin,yMax:current.viewport.yMax},extent:{width,height},interval:{xMin:current.viewport.xMin,xMax:current.viewport.xMax}}};
  }
  const unsubscribeScheduler=scheduler.subscribe(()=>{
    const previous=refreshGeneration;curveFit.revalidate();if(disposed||previous!==refreshGeneration)return;
    const state=scheduler.getSnapshot(),current=target();
    const lifecycle=state.phase==='idle'||state.phase==='cancelled'||state.phase==='waiting'&&!!state.recovery;
    const failure=state.phase==='error'&&submittedKey===current.key&&(!state.metadata||Object.entries(current.versions).every(([k,v])=>state.metadata![k as keyof typeof current.versions]===v));
    if(!lifecycle&&state.phase!=='error')return;revoke(state.phase!=='waiting');
    if(state.phase==='idle'||state.phase==='cancelled'){submittedKey='';if(frame!==undefined)clock.cancel(frame);frame=undefined;}
    if(current.hasWork&&isViewport(current.viewport))show({...defaults,phase:failure?'error':'waiting',message:failure?'Не вдалося виконати фонові обчислення. Повторіть спробу.':state.phase==='waiting'?'Відновлення фонових обчислень…':'Обчислення графіка…',viewport:current.viewport,plots:[]});
  });
  const unsubscribe=store.subscribe(refresh);refresh();
  return {
    viewportLock,viewportGestures,
    shuffleContext(extent:Readonly<{width:number;height:number}>):ShuffleContext|undefined{
      const current=target(),computation=scheduler.getSnapshot();
      if(disposed||store.getSnapshot().history.transactionActive||extent.width!==width||extent.height!==height||!isViewport(current.viewport)
        ||!accepted||accepted.key!==current.key||computation.phase!=='current'||computation.publication!==accepted.publication
        ||current.rows.some(rowUsesAnalysis)&&(!current.analysis||current.analysis.phase==='waiting'))return;
      return {metadata:accepted.publication.metadata,viewport:current.viewport,...(current.complexMode?{complexMode:true as const}:{}),...current.analysis?.projection};
    },
    inspectionTarget(){
      const current=target(),snapshot=store.getSnapshot(),computation=scheduler.getSnapshot(),extent=fitOptions?.readExtent()??{width,height};
      if(disposed||snapshot.history.transactionActive||!current.selected?.visible||!accepted||accepted.key!==current.key||!isViewport(current.viewport)||extent.width!==width||extent.height!==height||computation.phase!=='current'||computation.publication!==accepted.publication)return;
      const value=accepted.publication.geometry?.curves.find(r=>r.id===current.selected!.id&&r.source===current.selected!.source)?.result;
      if(!value?.ok||'kind'in value.value||value.value.statistic||value.value.topology==='region'||value.value.topology==='points')return;
      return {key:current.key+'|'+current.selected.id,publication:accepted.publication,versions:current.versions,rows:current.rows,network:current.network,viewport:current.viewport,selectedId:current.selected.id,
        ...(current.complexMode?{complexMode:true as const}:{}),...current.analysis?.projection};
    },
    zoom(direction:ZoomDirection,extent:Readonly<{width:number;height:number}>){if(disposed||viewportLock.getSnapshot()||store.getSnapshot().history.transactionActive)return false;return store.dispatch({type:'set-viewport',viewport:zoomViewport(store.getSnapshot().document.viewport,direction,extent)});},
    zoomAxis(axis:'x'|'y',direction:ZoomDirection,extent:Readonly<{width:number;height:number}>){
      if(disposed||viewportLock.getSnapshot()||store.getSnapshot().history.transactionActive)return false;
      return store.dispatch({type:'set-viewport',viewport:transformViewport(store.getSnapshot().document.viewport,{u:.5,v:.5},{u:.5,v:.5},direction==='in'?.5:2,extent,axis)});
    },
    home(){if(disposed||viewportLock.getSnapshot()||store.getSnapshot().history.transactionActive)return false;return store.dispatch({type:'set-viewport',viewport:store.getSnapshot().document.viewport.coordinates?{...defaultViewport,xMin:coordinateSettings(store.getSnapshot().document.viewport).x.scale==='log'?.1:-10,yMin:coordinateSettings(store.getSnapshot().document.viewport).y.scale==='log'?.1:-10,coordinates:store.getSnapshot().document.viewport.coordinates}:defaultViewport});},
    canFitCurve:curveFit.canFit,fitCurve:curveFit.execute,getCurveFitSnapshot:curveFit.getSnapshot,subscribeCurveFit:curveFit.subscribe,cancelCurveFit:curveFit.cancel,
    canFitPoint:(extent:Readonly<{width:number;height:number}>)=>{const g=currentGeometry(extent);return !!g&&'kind' in g.value;},
    fitPoint(extent:Readonly<{width:number;height:number}>){const g=currentGeometry(extent);if(!g||!('kind' in g.value))return false;return store.dispatch({type:'set-viewport',viewport:fitPointViewport(store.getSnapshot().document.viewport,g.value.coordinates,extent)});},
    resize(w:number,h:number){if(disposed)return;if(width!==Math.floor(w)||height!==Math.floor(h))viewportGestures.cancel();if(disposed)return;width=Math.floor(w);height=Math.floor(h);refresh();},
    cancelAnalysis(){
      if(disposed||analysisTarget?.phase!=='waiting')return;
      analysisTarget={key:analysisTarget.key,phase:'cancelled',projection:{analysisFailure:{code:'invalid-input',message:'Фоновий аналіз скасовано.',reason:'analysis-cancelled'}}};
      analysisLane?.cancel();refresh();
    },
    retryAnalysis(){
      if(disposed||!analysisTarget||analysisTarget.phase==='waiting')return;
      revokeReserve();
      analysisTarget=undefined;analysisLane?.restart();refresh();
    },
    retry(){if(disposed)return;const generation=++refreshGeneration;curveFit.restart();if(disposed||generation!==refreshGeneration)return;revoke();scheduler.restart();if(disposed||generation!==refreshGeneration)return;wanted='';refresh();},
    dispose(){if(disposed)return;disposed=true;analysisTarget=undefined;analysisLane?.dispose();staleNetwork=undefined;revoke();viewportGestures.dispose();unsubscribeLock();curveFit.dispose();if(frame!==undefined)clock.cancel(frame);unsubscribe();unsubscribeScheduler();scheduler.dispose();},
  };
}
