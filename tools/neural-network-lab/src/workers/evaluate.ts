import {tableSymbol} from '../calculator/tables/projection.ts';
import {definitionEqual} from '../calculator/syntax/conditions.ts';
import {featureInputRows,featureStyleCarriers,inspectCurve,resolveFeatureRows} from './feature-evaluate.ts';
import type {ResolvedFeatureRows,InspectionOutcome} from '../math/analysis/inspection.ts';
import {sampleGeneratedCurve} from '../plot/sampling/generated.ts';
import {displayPoint,displayViewport,worldPoint} from '../plot/coordinates/transform.ts';
import {sampleCurveFamily} from '../plot/sampling/curve-family.ts';
import { isWireData } from './protocol.ts';
import { samplePointSet } from '../plot/sampling/point-set.ts';
import { samplePolygon } from '../plot/sampling/polygon.ts';
import { sampleParametric } from '../plot/sampling/parametric.ts';
import { sampleImplicit } from '../plot/sampling/implicit.ts';
import { computeNetwork, networkCurve } from '../network/compute.ts';
import { bindingExists } from '../network/bindings.ts';
import type { CalculatorResult, CalculatorDocument, EvaluatedRow } from '../calculator/dependencies.ts';
import { sampleNumericalCurve } from '../plot/sampling/explicit.ts';
import { drawableRows } from '../calculator/drawable.ts';
import { createCalculatorRuntime } from '../calculator/dependencies.ts';
import { DOCUMENT_LIMITS } from '../calculator/limits.ts';
import { REAL_LIMITS } from '../math/contract.ts';
import { createSamplingMeter, sampleExplicitCurve } from '../plot/sampling/explicit.ts';
import { PLOT_LIMITS, SAMPLING_POLICY } from '../plot/sampling/contract.ts';
import type { PlotViewport } from '../plot/sampling/contract.ts';
import type { ComputeSnapshot, PlotGeometry } from './protocol.ts';
import {readAnalysis} from '../math/analysis/memo.ts';
import {sampleStatisticPlot} from '../plot/sampling/statistical.ts';
import {closedDistribution,isDiscrete,literalDistribution,sampleDiscreteLaw} from '../plot/sampling/distribution.ts';
import {symbolsIn} from '../math/engine-adapter.ts';
import {canReserveEvaluatedDocument,spatialReserveViewport} from './reserve-protocol.ts';
import {axisLineSegments,proveReserveAxisLine} from '../plot/reserve-axis-line.ts';
import type {ReserveAxisLine} from '../plot/reserve-axis-line.ts';

type ReserveSampling = { viewport: PlotViewport; axisLines: Map<string,ReserveAxisLine> };

/** Worker-owned runtime. No preparation cache outlives its authoritative request. */
export function createSnapshotEvaluator() {
  const radians=createCalculatorRuntime();let degrees:ReturnType<typeof createCalculatorRuntime>|undefined,featureCache:{key:string;value:ResolvedFeatureRows}|undefined;

  return async (snapshot: ComputeSnapshot, cancelled: () => boolean,
    reserve?: ReserveSampling):Promise<{result:CalculatorResult<CalculatorDocument>;geometry?:PlotGeometry;network?:import('../network/compute.ts').NetworkFrame;inspection?:InspectionOutcome}|undefined> => {
    const reserveViewport=reserve?.viewport;
    const environment=snapshot.plot?.viewport??snapshot.environment??snapshot.inspection?.viewport;
    const calculator=environment?.coordinates?.angle==='degrees'?(degrees??=createCalculatorRuntime('degrees')):radians;
    calculator.setMode({
      ...(snapshot.complexMode?{complexMode:true as const}:{}),
      ...(snapshot.analysis||snapshot.analysisFailure?{analysis:readAnalysis(snapshot.analysis??[],snapshot.analysisFailure&&{
        code:'invalid-input',message:snapshot.analysisFailure.message,reason:snapshot.analysisFailure.reason??snapshot.analysisFailure.code,
      })}:{}),
    });
    calculator.setViewportDimensions(environment?{width:environment.width,height:environment.height}:undefined);
    const probes=snapshot.realizeShuffle&&environment?[.5,.25,.75].map(u=>{const d=displayViewport(environment),point=worldPoint([d.xMin*(1-u)+d.xMax*u,d.yMin*(1-u)+d.yMax*u],environment);return {x:point[0],y:point[1]};}):undefined;
    const meter = snapshot.plot||snapshot.inspection||snapshot.rows.some(r=>r.featureBinding)?createSamplingMeter(snapshot.plot?.budget??snapshot.inspection?.budget):undefined;
    const budget = (remaining: number) => ({ ...snapshot.budget,
      maxTimeMs: Math.min(snapshot.budget?.maxTimeMs ?? REAL_LIMITS.maxTimeMs, Math.max(1, remaining)),
      maxDocumentTimeMs: Math.min(snapshot.budget?.maxDocumentTimeMs ?? DOCUMENT_LIMITS.maxDocumentTimeMs, Math.max(1, remaining)) });
    const network=snapshot.network?computeNetwork(snapshot.network):undefined;
    const bindings=new Map(snapshot.network?.bindings.map(b=>[b.rowId,b.binding]));
    const {baseRows,networkRows}=featureInputRows(snapshot.rows,snapshot.network),hasFeatures=baseRows.some(r=>r.featureBinding);
    const featureKey=hasFeatures?JSON.stringify([baseRows,snapshot.network,environment?.width,environment?.height,environment?.coordinates?.angle??'radians',snapshot.budget,snapshot.complexMode,snapshot.analysis,snapshot.analysisFailure]):'';
    const resolved=hasFeatures?(featureCache?.key===featureKey?featureCache.value:await resolveFeatureRows(calculator,baseRows,meter!,cancelled,budget(meter!.limits.maxTimeMs-(performance.now()-meter!.start)),snapshot.network,networkRows)):{rows:baseRows,failures:new Map()};
    if(!hasFeatures)featureCache=undefined;
    else if(resolved&&!resolved.failures.size&&!cancelled())featureCache={key:featureKey,value:{rows:structuredClone(resolved.rows),failures:new Map()}};
    if(!resolved||cancelled())return;
    const ordinary=calculator.evaluate([...resolved.rows,...featureStyleCarriers(networkRows)],meter?budget(meter.limits.maxTimeMs):snapshot.budget,snapshot.realizeShuffle,probes,snapshot.realizeRandom);
    const evaluated=new Map(ordinary.ok?ordinary.value.rows.map(r=>[r.id,r]):[]);
    const result:CalculatorResult<CalculatorDocument>=ordinary.ok?{ok:true,value:{...ordinary.value,symbols:ordinary.value.symbols,rows:snapshot.rows.map(row=>{
      const binding=bindings.get(row.id);if(!binding){const evaluatedRow=evaluated.get(row.id)!;return {...evaluatedRow,...(row.featureBinding?{source:row.source,featureBinding:row.featureBinding}:{}),...(row.featureBinding?{dependencies:[...new Set([...evaluatedRow.dependencies,...row.featureBinding.sources])]}:{}),...(resolved.failures.has(row.id)?{result:{ok:false as const,diagnostic:resolved.failures.get(row.id)!}}:{})};}
      const exists=bindingExists(snapshot.network?.model,binding);
      const carrier=evaluated.get(row.id);
      return {...row,...(row.presentation?{presentationResult:carrier?.presentationResult,presentationDependencies:carrier?.presentationDependencies,...(carrier?.presentationHasShuffle?{presentationHasShuffle:true as const}:{})}:{}),kind:'curve',parameters:[],dependencies:[],result:exists?{ok:true,value:{kind:'function',symbol:'y',parameters:['x']}}:{ok:false,diagnostic:{code:'dependency-error',message:'missing-source: джерело мережі видалено.'}}} as EvaluatedRow;
    })}}:ordinary;
    if(reserveViewport&&(!result.ok||!canReserveEvaluatedDocument(result.value)))return;
    // Typed collections may be copied through many variables even when source
    // ASTs are small. Check the complete transport envelope before publication;
    // a resource refusal must not masquerade as a malformed Worker response.
    // Scalar/NN-only frames retain their established fast path.
    const tableExpressions=new Map<string,string>();
    if(result.ok)for(const row of result.value.rows)if(!bindings.has(row.id)&&!row.featureBinding&&!row.tableCell&&!row.tableColumn&&row.kind==='variable'&&row.symbol&&row.result.ok&&row.result.value.kind==='scalar')tableExpressions.set(row.id,tableSymbol(row.symbol));
    type Outcome={result:CalculatorResult<CalculatorDocument>;geometry?:PlotGeometry;network?:import('../network/compute.ts').NetworkFrame;inspection?:InspectionOutcome};
    const seal=(outcome:Outcome):Outcome=>{
      if(tableExpressions.size&&outcome.result.ok)outcome={...outcome,result:{ok:true,value:{...outcome.result.value,rows:outcome.result.value.rows.map(row=>tableExpressions.has(row.id)?{...row,tableExpression:tableExpressions.get(row.id)}:row)}}};
      if(!outcome.result.ok||!outcome.result.value.shuffleProposal&&!outcome.result.value.randomProposal&&!outcome.result.value.rows.some(r=>r.tableExpression||r.presentationResult||r.result.ok&&['polygon','list','regression','distribution','statistics','test-result','confidence','statistic-plot'].includes(r.result.value.kind)))return outcome;
      const reserved={type:'result',sessionId:'s'.repeat(128),requestId:'r'.repeat(128),documentEpoch:Number.MAX_SAFE_INTEGER,mathRevision:Number.MAX_SAFE_INTEGER,inputRevision:Number.MAX_SAFE_INTEGER,viewportRevision:Number.MAX_SAFE_INTEGER};
      if(isWireData({...reserved,...outcome}))return outcome;
      const failure:CalculatorResult<never>={ok:false,diagnostic:{code:'document-budget',message:'Обчислені значення документа перевищують бюджет передачі. Зменште кількість або розмір типізованих значень.'}};
      return {result:failure,...(snapshot.inspection?{inspection:failure}:{}),...(network?{network}:{}),...(snapshot.plot?{geometry:{...(snapshot.plot.automatic?{automatic:true as const}:{}),viewport:snapshot.plot.viewport,limits:meter!.limits,
        curves:snapshot.plot.automatic?[]:snapshot.plot.curves.map(({id,source})=>({id,source,result:failure}))}}:{})};
    };
    if(snapshot.inspection){const inspection=result.ok?await inspectCurve(calculator,[...resolved.rows,...networkRows],snapshot.inspection,meter!,cancelled,snapshot.budget,snapshot.network):{ok:false as const,diagnostic:result.diagnostic};if(!inspection||cancelled())return;return seal({result,inspection,...(network?{network}:{})});}
    if (!snapshot.plot) return seal({ result, ...(network?{network}:{}) });
    // Speculative screen density must not change the width/height seen by
    // calculator preparation above. Exact uses the original viewport for both.
    const viewport = reserveViewport ?? snapshot.plot.viewport;
    const curves: PlotGeometry['curves'][number][] = [];
    const candidates=snapshot.plot.automatic&&result.ok?drawableRows(result.value):snapshot.plot.curves;
    if(snapshot.plot.automatic&&candidates.length>PLOT_LIMITS.maxCurves)return seal({result,...(network?{network}:{}),geometry:{automatic:true as const,viewport:snapshot.plot.viewport,limits:meter!.limits,curves:[],diagnostic:{code:'operation-budget' as const,message:'Перевищено чинний ліміт 8 одночасних побудов. Зменште кількість графічних рядків.'}}});
    for (const candidate of candidates) {
        const row={id:candidate.id,source:candidate.source};
        if (cancelled()) return undefined;
        const authored=evaluated.get(row.id)?.result;
        if(authored?.ok&&authored.value.kind==='statistic-plot'){
          if(reserveViewport)continue;
          curves.push({...row,result:sampleStatisticPlot(authored.value,snapshot.plot.viewport,meter!,cancelled)});continue;
        }
      const remaining = Math.floor(meter!.limits.maxTimeMs - (performance.now() - meter!.start));
      if (remaining < 1) {
        if(reserveViewport)break;
        if('kind' in candidate&&candidate.kind==='point'){curves.push({...row,result:{ok:false,diagnostic:{code:'operation-budget',message:'Вичерпано часовий бюджет побудови точки.'}}});continue;}
        curves.push({ ...row, result: { ok: true, value: { status: 'budget-exhausted', segments: [],
          gaps: [{ xMin: snapshot.plot.viewport.xMin, xMax: snapshot.plot.viewport.xMax, reason: 'time' }], diagnostics: [],
          stats: { evaluations: 0, vertices: 0, depth: 0, yields: 0, elapsedMs: 0 }, tolerancePx: 0.5 } } });
        continue;
      }
      // Exactly once per curve/request, with the current authoritative sources.
      const binding=bindings.get(row.id),model=snapshot.network?.model;
      if(binding&&model){
        curves.push({...row,result:{ok:true,value:await sampleNumericalCurve(networkCurve(model,binding),viewport,meter!,{cancelled})}});
        if(cancelled())return undefined;
        continue;
      }
      const prepared = calculator.preparePlot(resolved.rows.find(r=>r.id===row.id)??row, resolved.rows, budget(remaining));
      if (reserveViewport && (!prepared.ok || !['explicit-curve','curve-family','implicit-curve','inequality'].includes(prepared.value.kind))) continue;
      let sampled: PlotGeometry['curves'][number]['result'];
    if (prepared.ok && prepared.value.kind === 'point') {
        const evaluatedPoint=evaluated.get(row.id)?.result;
        if(evaluatedPoint?.ok&&evaluatedPoint.value.kind==='complex'&&!displayPoint(prepared.value.coordinates,snapshot.plot.viewport).every(Number.isFinite)){
          sampled={ok:false,diagnostic:{code:'domain-error',message:'Ці комплексні координати не можна показати на логарифмічній осі.',reason:'complex-log-axis'}};
        } else if (performance.now() - meter!.start >= meter!.limits.maxTimeMs
          || meter!.evaluations >= meter!.limits.maxEvaluations || meter!.vertices >= meter!.limits.maxVertices) {
          sampled = { ok: false, diagnostic: { code: 'operation-budget', message: 'Вичерпано бюджет побудови точки.' } };
        } else {
          meter!.evaluations++; meter!.vertices++;
          sampled = { ok: true, value: { kind: 'point', coordinates: prepared.value.coordinates } };
        }
      } else if(prepared.ok&&prepared.value.kind==='list'){sampled=await samplePointSet(prepared.value,snapshot.plot.viewport,meter!,cancelled);
      } else if(prepared.ok&&prepared.value.kind==='polygon'){sampled={ok:true,value:await samplePolygon(prepared.value,snapshot.plot.viewport,meter!,{cancelled})};
      } else if(prepared.ok&&prepared.value.kind==='generated-curve'){sampled={ok:true,value:await sampleGeneratedCurve(prepared.value,snapshot.plot.viewport,meter!,{cancelled})};
       } else if(prepared.ok&&prepared.value.kind==='curve-family'){sampled={ok:true,value:await sampleCurveFamily(prepared.value,viewport,meter!,{cancelled})};
       } else if (prepared.ok && prepared.value.kind === 'explicit-curve') {
         let ast=prepared.value.rawAst;
         while(Array.isArray(ast)&&ast[0]==='Delimiter')ast=ast[1];
         if(Array.isArray(ast)&&(ast[0]==='pdf'||ast[0]==='pmf'||ast[0]==='cdf')&&ast.length===3&&ast[2]==='x'&&!symbolsIn(ast[1]).length){
           const dist=literalDistribution(ast[1])??closedDistribution(ast[1],prepared.value.limits);
           if(dist&&isDiscrete(dist)){
             if(reserveViewport)continue;
             curves.push({...row,result:sampleDiscreteLaw(dist,ast[0]==='cdf'?'cdf':'mass',snapshot.plot.viewport,meter!,cancelled)});continue;
           }
         }
        const original=snapshot.rows.find(r=>r.id===row.id),evaluatedRow=evaluated.get(row.id);
         if(original&&!original.featureBinding&&!original.legacySyntax&&!original.preStatistics&&evaluatedRow){
          const equal=definitionEqual(original.source),expression=evaluatedRow.kind==='function'&&evaluatedRow.symbol?tableSymbol(evaluatedRow.symbol)+'(x)':equal>=0?original.source.slice(equal+1):original.source;
          tableExpressions.set(row.id,expression);
        }
        sampled = { ok: true, value: await sampleExplicitCurve(prepared.value,
          viewport, snapshot.plot.budget, { cancelled }, meter) };
      } else if(prepared.ok&&(prepared.value.kind==='parametric-curve'||prepared.value.kind==='polar-curve')){sampled={ok:true,value:await sampleParametric(prepared.value,snapshot.plot.viewport,meter!,{cancelled})};
      } else if(prepared.ok&&(prepared.value.kind==='implicit-curve'||prepared.value.kind==='inequality')){
        const line=reserve&&proveReserveAxisLine(prepared.value),segments=line&&axisLineSegments(line,viewport);
        if(line&&segments&&meter!.vertices+segments.length*2<=meter!.limits.maxVertices){
          const vertices=segments.length*2;
          meter!.vertices+=vertices;reserve!.axisLines.set(row.id,line);
          sampled={ok:true,value:{status:'sampled',topology:'path',segments,gaps:[],diagnostics:[],tolerancePx:SAMPLING_POLICY.tolerancePx,
            stats:{evaluations:0,vertices,depth:0,yields:0,elapsedMs:0}}};
        }else sampled={ok:true,value:await sampleImplicit(prepared.value,reserveViewport?spatialReserveViewport(viewport):viewport,meter!,{cancelled})};
      } else if (!prepared.ok) sampled = prepared;
      else throw new Error('Невідомий тип побудови.');
      if (cancelled()) return undefined;
      curves.push({ ...row, result: sampled });
    }
    const geometry: PlotGeometry = { ...(snapshot.plot.automatic?{automatic:true as const}:{}), viewport, limits: meter!.limits, curves };
    if (JSON.stringify(geometry).length * 2 > PLOT_LIMITS.maxGeometryBytes) {
      for (let i = 0; i < curves.length; i++) {
        const row = curves[i];
        if (!row.result.ok) continue;
        if ('kind' in row.result.value) {
          curves[i] = { ...row, result: { ok: false, diagnostic: { code: 'operation-budget', message: 'Перевищено розмір геометрії.' } } };
          continue;
        }
        curves[i] = { ...row, result: { ok: true, value: { ...row.result.value, status: 'budget-exhausted', segments: [],...(row.result.value.elementIndices?{elementIndices:[]}:{}),...(row.result.value.elementPositions?{elementPositions:[]}:{}),...(row.result.value.connectionPairs?{connectionPairs:[]}:{}),...(row.result.value.topology==='region'?{boundarySegments:[],boundaryKinds:[]}:{}),...(row.result.value.topology==='points'?{elementKeys:[]}:{}),...(row.result.value.branchKeys?{branchKeys:[]}:{}),...(row.result.value.connectionSegments?{connectionSegments:[]}:{}),...(row.result.value.markers?{markers:[]}:{}),
          gaps: [{ xMin: viewport.xMin, xMax: viewport.xMax, reason: 'message' }],
          stats: { ...row.result.value.stats, vertices: 0 } } } };
      }
    }
    return seal({ result, geometry, ...(network?{network}:{}) });
  };
}
