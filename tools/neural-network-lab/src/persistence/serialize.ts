import {hasColorSource} from '../math/colors/source.ts';
import {copyRandomSamples} from '../math/analysis/random-state.ts';
import type {RandomSamples} from '../math/analysis/random-state.ts';
import {copyTable} from '../calculator/tables/model.ts';
import {calculatorRows} from '../calculator/tables/projection.ts';
import {hasGeneratorSource} from '../calculator/syntax/generator-keyword.ts';
import { mathCapabilities, preservePreStatistics, requiresExtendedMath } from './math-capability.ts';
import { assertPlacedPixelBudget,copyAssets } from '../resources/store.ts';
import { bindingExists } from '../network/bindings.ts';
import { copyDocument } from '../state/document.ts';
import type { LabDocument } from '../state/document.ts';
import { copyWorkspaceLayout } from '../state/workspace.ts';
import { copySelection, copyWork } from './work.ts';
import { decodeResource, toBase64 } from '../resources/bytes.ts';
import type { ImageDecoder } from '../resources/bytes.ts';
import { createSnapshotEvaluator } from '../workers/evaluate.ts';
import { FILE_FORMAT, SCHEMA_VERSION, MATH_SEMANTICS_VERSION, STATISTICS_MATH_VERSION, CAPABILITIES as ALL_CAPABILITIES, FILE_LIMITS, STATISTICS_CAPABILITY, RANDOM_SAMPLES_CAPABILITY, IMAGE_CAPABILITY, RASTER_CAPABILITY, INTERACTION_CAPABILITY } from './schema.ts';
import type { PortableWork, PreparedWork, ResourceRecord } from './schema.ts';
import { validateStructure } from './validate.ts';
import { migrateReleased } from './migrate.ts';
import { hasToneBinding } from '../interaction/model.ts';
import { TONE_BINDING_CAPABILITY } from './schema.ts';
import { CLICK_ACTION_CAPABILITY } from './schema.ts';

// Duplicates may share verified immutable samples in memory. The portable
// tree has a distinct data occurrence for each owner and each sampled value.
function portableSamples(input:RandomSamples):RandomSamples{
 return copyRandomSamples(input).map(({site,recipe,scalar,values})=>({site,recipe,scalar,
  values:values.map(v=>typeof v==='number'?v:v.kind==='point'
   ?{kind:'point',coordinates:[...v.coordinates] as const}:{kind:'color',rgb:[...v.rgb] as const})}));
}
export function portableState(work:PreparedWork,resources:readonly ResourceRecord[]):PortableWork {
 const {document:d}=work;
 const items:LabDocument['items']=d.items.map(item=>{
  if(item.kind==='math'&&item.randomSamples!==undefined)return {...item,randomSamples:portableSamples(item.randomSamples)};
  if(item.kind==='table'&&item.randomSamples!==undefined)return {...item,
   randomSamples:copyTable(item).randomSamples?.map(({rowId,samples})=>({rowId,samples:portableSamples(samples)}))??[]};
  return item;
 });
  const document={entities:d.entities,items,viewport:d.viewport,initialization:d.initialization,...(d.network?{network:d.network}:{}),...(d.complexMode?{complexMode:d.complexMode}:{}),
   ...(d.images?.length?{images:d.images}:{}),...(d.interaction?{interaction:d.interaction}:{})};
 const math=mathCapabilities(d),CAPABILITIES=ALL_CAPABILITIES.filter(c=>(c!=='calculator.analysis.v1'||math.analysis)&&(c!=='calculator.complex.v1'||math.complex)
   &&(c!==STATISTICS_CAPABILITY||math.statistics||math.preStatistics)&&(c!==RANDOM_SAMPLES_CAPABILITY||math.randomSamples));
 const sources=(check:(s:string)=>boolean)=>d.items.some(i=>i.kind==='table'
  ?i.columns.some(c=>[c.formula,...c.cells.map(cell=>cell.source),...Object.values(c.presentation??{})].some(s=>s&&check(s)))
  :i.kind==='math'&&[...(!i.legacySyntax?[i.source,i.parameterBounds?.min,i.parameterBounds?.max,i.sliderBounds?.min,i.sliderBounds?.max,i.sliderBounds?.step]:[]),...Object.values(i.presentation??{})].some(s=>s&&check(s)));
 const requiredCapabilities=CAPABILITIES.filter(c=>{
   switch(c){
    case IMAGE_CAPABILITY:return !!d.images?.length;
    case RASTER_CAPABILITY:return resources.some(asset=>asset.mediaType!=='image/png');
    case INTERACTION_CAPABILITY:return !!d.interaction;
    case TONE_BINDING_CAPABILITY:return hasToneBinding(d.interaction?.tone);
    case CLICK_ACTION_CAPABILITY:return !!d.interaction?.actions.some(action=>action.clickSource);
   case 'plot.paired-features.v1':return d.items.some(i=>i.kind==='math'&&i.featureBinding?.secondInterval);
   case 'plot.implicit-features.v1':return d.items.some(i=>i.kind==='math'&&i.featureBinding?.spatial);
   case 'plot.family-features.v1':return d.items.some(i=>i.kind==='math'&&i.featureBinding?.branches);
   case 'plot.dependent-presentation.v1':return d.items.some(i=>i.kind==='math'?i.presentation!==undefined:i.kind==='table'&&i.columns.some(c=>c.presentation!==undefined));
   case 'calculator.colors.v1':return sources(hasColorSource);
   case 'calculator.tables.v1':return d.items.some(i=>i.kind==='table');
   case 'plot.network-features.v1':return d.items.some(i=>i.kind==='math'&&i.featureBinding?.sources.some(id=>d.items.some(source=>source.kind==='math'&&source.id===id&&source.binding)));
   case 'plot.parameter-features.v1':return d.items.some(i=>i.kind==='math'&&i.featureBinding?.parameter);
   case 'plot.live-features.v1':return d.items.some(i=>i.kind==='math'&&i.featureBinding);
   case 'network.parameter-slice.v1':return d.items.some(i=>i.kind==='math'&&i.binding?.parameterId);
   case 'plane.coordinates.v1':return !!d.viewport.coordinates;
   case 'calculator.extended-real.v1':return requiresExtendedMath(d);
   case 'calculator.generators.v1':return sources(hasGeneratorSource);
   case 'calculator.values.v1':return d.items.some(i=>i.kind==='table'||i.kind==='math'&&!i.legacySyntax);
   case 'plot.point-connections.v1':return d.items.some(i=>i.kind==='math'&&i.connectPoints);
   case 'calculator.shuffle.v1':return d.items.some(i=>i.kind==='math'?!!i.shuffleOrders:i.kind==='table'&&!!i.shuffleOrders);
   case 'calculator.slider-bounds.v1':return d.items.some(i=>i.kind==='math'&&i.sliderBounds);
   case 'plot.parameter-bounds.v1':return d.items.some(i=>i.kind==='math'&&i.parameterBounds);
   default:return true;
  }
 });
 return {format:FILE_FORMAT,schemaVersion:SCHEMA_VERSION,mathSemanticsVersion:math.statistics||math.randomSamples||math.preStatistics?STATISTICS_MATH_VERSION:MATH_SEMANTICS_VERSION,requiredCapabilities,metadata:work.work,document:document as typeof d,selection:work.selection,workspace:work.workspace,
  bindingStates:d.items.flatMap(i=>i.kind==='math'&&i.binding?[{itemId:i.id,status:bindingExists(d.network,i.binding)?'live' as const:'missing-source' as const}]:[]),resourceIds:work.resources.map(r=>r.id),resources};
}
const check=(cancelled:()=>boolean)=>{if(cancelled())throw new DOMException('Операцію скасовано.','AbortError');};
export async function preparePortable(input:unknown,cancelled:()=>boolean=()=>false,decode?:ImageDecoder):Promise<PreparedWork>{
 check(cancelled);const data=validateStructure(migrateReleased(input)),resources=[];
 for(const asset of data.resources){resources.push(await decodeResource(asset,cancelled,decode));check(cancelled);}
 assertPlacedPixelBudget(data.document.images,resources);
 const oldSyntax=!data.requiredCapabilities.includes('calculator.extended-real.v1');
  const items=oldSyntax?data.document.items.map(i=>i.kind==='math'?{...i,legacySyntax:true as const}:i):data.document.items;
  const document=copyDocument({...data.document,items:data.mathSemanticsVersion===MATH_SEMANTICS_VERSION?preservePreStatistics(items):items}),selection=copySelection(document,data.selection),workspace=copyWorkspaceLayout(data.workspace),work=copyWork(data.metadata);
 const rows=calculatorRows(document.items);
 const bindings=document.items.flatMap(i=>i.kind==='math'&&i.binding?[{rowId:i.id,binding:i.binding}]:[]);
 // Candidate-only CE scopes and forward, without plot sampling/current jobs.
 const trial=await createSnapshotEvaluator()({rows,...(document.complexMode?{complexMode:true as const}:{}),...(document.network||bindings.length?{network:{...(document.network?{model:document.network}:{}),bindings}}:{})},cancelled);
 check(cancelled);if(!trial)throw Error('Пробне обчислення скасовано.');
 return {document,selection,workspace,work,resources};
}
export async function readPortable(file:Blob,cancelled:()=>boolean=()=>false,decode?:ImageDecoder):Promise<PreparedWork>{
 if(!(file instanceof Blob)||file.size<1||file.size>FILE_LIMITS.maxFileBytes)throw Error('Файл має бути непорожнім і не більшим за 32 MiB.');
 check(cancelled);const text=await file.text();check(cancelled);
 let input:unknown;try{input=JSON.parse(text);}catch{throw Error('Файл не є коректним JSON.');}
 return preparePortable(input,cancelled,decode);
}
export async function exportPortable(work:PreparedWork,cancelled:()=>boolean=()=>false,decode?:ImageDecoder):Promise<Blob>{
 check(cancelled);const resources:ResourceRecord[]=[],verified:PreparedWork['resources'][number][]=[];
 for(const asset of copyAssets(work.resources)){const bytes=new Uint8Array(await asset.blob.arrayBuffer());check(cancelled);
  const record:ResourceRecord={id:asset.id,mediaType:asset.mediaType,byteLength:asset.byteLength,sha256:asset.sha256,encoding:'base64',data:toBase64(bytes)};
   verified.push(await decodeResource(record,cancelled,decode));resources.push(record);
 }
 assertPlacedPixelBudget(work.document.images,verified);
 const data=portableState(work,resources);validateStructure(data);check(cancelled);
 const file=new Blob([JSON.stringify(data)],{type:'application/json'});if(file.size>FILE_LIMITS.maxFileBytes)throw Error('Експорт перевищує ліміт 32 MiB.');return file;
}
