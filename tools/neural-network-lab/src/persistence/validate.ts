import {copyPresentationSources} from '../plot/presentation/model.ts';
import {hasColorSource} from '../math/colors/source.ts';
import {copyTable,tableEntityIds} from '../calculator/tables/model.ts';
import {isFeatureBinding,featureSource} from '../math/analysis/feature-binding.ts';
import {hasGeneratorSource} from '../calculator/syntax/generator-keyword.ts';
import { copyDocument } from '../state/document.ts';
import type { LabDocument } from '../state/document.ts';
import { copyWorkspaceLayout } from '../state/workspace.ts';
import type { WorkspaceLayout } from '../state/workspace.ts';
import type { EditorSession } from '../state/store.ts';
import type { NetworkBinding } from '../network/bindings.ts';
import { bindingExists, bindingSource, isNetworkBinding } from '../network/bindings.ts';
import { parameters } from '../network/model.ts';
import { copyWork, copySelection } from './work.ts';
import type { WorkMetadata } from './work.ts';
import { assertPortableData, exact, FILE_FORMAT, SCHEMA_VERSION, MATH_SEMANTICS_VERSION, STATISTICS_MATH_VERSION, CAPABILITIES, FILE_LIMITS, STATISTICS_CAPABILITY, RANDOM_SAMPLES_CAPABILITY, IMAGE_CAPABILITY, RASTER_CAPABILITY, INTERACTION_CAPABILITY } from './schema.ts';
import type { PortableWork } from './schema.ts';
import {mathCapabilities,requiresExtendedMath} from './math-capability.ts';
import {isImageMediaType} from '../resources/images.ts';
import { hasToneBinding } from '../interaction/model.ts';
import { TONE_BINDING_CAPABILITY } from './schema.ts';
import { CLICK_ACTION_CAPABILITY } from './schema.ts';
import { plotItems } from '../calculator/tables/projection.ts';

/** Structural validation deliberately does not require source to parse: invalid
 * mathematical drafts are data and receive isolated runtime diagnostics later. */
export function validateStructure(input:unknown):PortableWork {
 assertPortableData(input);
 exact(input,['format','schemaVersion','mathSemanticsVersion','requiredCapabilities','metadata','document','selection','workspace','bindingStates','resourceIds','resources']);
 if(input.format!==FILE_FORMAT)throw Error('Невідомий формат файла.');
 if(input.schemaVersion!==SCHEMA_VERSION)throw Error(`Непідтримувана schemaVersion: ${String(input.schemaVersion)}.`);
 const statisticsVersion=input.mathSemanticsVersion===STATISTICS_MATH_VERSION;
 if(!statisticsVersion&&input.mathSemanticsVersion!==MATH_SEMANTICS_VERSION)throw Error('Непідтримувана mathSemanticsVersion.');
 if(!Array.isArray(input.requiredCapabilities)||input.requiredCapabilities.some(c=>typeof c!=='string'||!CAPABILITIES.includes(c))||new Set(input.requiredCapabilities).size!==input.requiredCapabilities.length)throw Error('Невідома або повторена обов’язкова capability.');
 const need=(c:string)=>{if(!(input.requiredCapabilities as string[]).includes(c))throw Error(`Відсутня обов’язкова capability ${c}.`);};
 need('calculator.items.v1');need('initialization.v1');
 exact(input.metadata,['documentId','title']);copyWork(input.metadata as unknown as WorkMetadata);
   exact(input.document,['entities','items','viewport','initialization'],['network','complexMode','images','interaction']);
  const d=input.document;
  if(Object.hasOwn(d,'images')){need(IMAGE_CAPABILITY);if(!Array.isArray(d.images)||!d.images.length)throw Error('Потрібен непорожній список зображень.');}
  if(Object.hasOwn(d,'interaction'))need(INTERACTION_CAPABILITY);
 if(!Array.isArray(d.entities)||!Array.isArray(d.items))throw Error('Потрібні entities та items.');
 exact(d.viewport,['xMin','xMax','yMin','yMax'],['coordinates']);if(d.viewport.coordinates!==undefined)need('plane.coordinates.v1');exact(d.initialization,['weights','biases']);
 for(const s of [d.initialization.weights,d.initialization.biases])exact(s,['distribution','scale','offset']);
 for(const entity of d.entities)exact(entity,['id','kind','label','value','visible']);
 for(const item of d.items){
  if(!item||typeof item!=='object')throw Error('Некоректний item.');
  if((item.kind==='math'||item.kind==='table')&&Object.hasOwn(item,'randomSamples'))need(RANDOM_SAMPLES_CAPABILITY);
  if(item.kind==='math'){
    exact(item,['id','kind','parentId','source','visible','curveStyle','pointStyle','curveLabel','pointLabel'],['binding','slider','legacySyntax','preStatistics','parameterBounds','sliderBounds','shuffleOrders','randomSamples','connectPoints','featureBinding','presentation']);if(item.featureBinding!==undefined){if(!isFeatureBinding(item.featureBinding)||item.source!==featureSource(item.featureBinding))throw Error('Некоректне джерело live feature.');need('plot.live-features.v1');if((item.featureBinding as {secondInterval?:unknown}).secondInterval)need('plot.paired-features.v1');if((item.featureBinding as {spatial?:unknown}).spatial)need('plot.implicit-features.v1');if((item.featureBinding as {branches?:unknown}).branches)need('plot.family-features.v1');if((item.featureBinding as {sources:readonly string[]}).sources.some(id=>(d.items as Record<string,unknown>[]).some(source=>source.id===id&&source.binding!==undefined)))need('plot.network-features.v1');if((item.featureBinding as {parameter?:unknown}).parameter)need('plot.parameter-features.v1');}if(item.parameterBounds!==undefined){exact(item.parameterBounds,['min','max']);need('plot.parameter-bounds.v1');}if(item.legacySyntax!==undefined){if(item.legacySyntax!==true)throw Error('Невідомий синтаксичний профіль.');need('calculator.extended-real.v1');}
   if((input.requiredCapabilities as string[]).includes('calculator.extended-real.v1')&&item.legacySyntax!==true)need('calculator.values.v1');
   if((input.requiredCapabilities as string[]).includes('calculator.extended-real.v1')&&item.legacySyntax!==true&&[item.source,(item.parameterBounds as {min:string;max:string}|undefined)?.min,(item.parameterBounds as {min:string;max:string}|undefined)?.max,(item.sliderBounds as {min:string;max:string;step:string}|undefined)?.min,(item.sliderBounds as {min:string;max:string;step:string}|undefined)?.max,(item.sliderBounds as {min:string;max:string;step:string}|undefined)?.step].some(s=>typeof s==='string'&&hasGeneratorSource(s)))need('calculator.generators.v1');
   if(item.legacySyntax!==true&&[item.source,(item.parameterBounds as {min:string;max:string}|undefined)?.min,(item.parameterBounds as {min:string;max:string}|undefined)?.max,(item.sliderBounds as {min:string;max:string;step:string}|undefined)?.min,(item.sliderBounds as {min:string;max:string;step:string}|undefined)?.max,(item.sliderBounds as {min:string;max:string;step:string}|undefined)?.step].some(s=>typeof s==='string'&&hasColorSource(s)))need('calculator.colors.v1');
   if(item.presentation!==undefined){const sources=copyPresentationSources(item.presentation);need('plot.dependent-presentation.v1');if(Object.values(sources).some(hasColorSource))need('calculator.colors.v1');if(Object.values(sources).some(hasGeneratorSource))need('calculator.generators.v1');}
   exact(item.curveStyle,['color','width','opacity','line']);exact(item.pointStyle,['color','size','opacity','marker']);
   exact(item.curveLabel,['text','visible']);exact(item.pointLabel,['text','visible']);
   if(item.slider!==undefined)exact(item.slider,['min','max','step']);
   if(item.connectPoints!==undefined){if(item.connectPoints!==true)throw Error('Некоректне з’єднання точок.');need('plot.point-connections.v1');}
   if(item.shuffleOrders!==undefined)need('calculator.shuffle.v1');
   if(item.sliderBounds!==undefined){exact(item.sliderBounds,['min','max','step']);need('calculator.slider-bounds.v1');}
   if(item.binding!==undefined){if(!isNetworkBinding(item.binding))throw Error('Некоректна прив’язка мережі.');need('network.feedforward.v1');if(item.binding.parameterId)need('network.parameter-slice.v1');if(item.source!==bindingSource(item.binding as unknown as NetworkBinding))throw Error('Source linked-рядка не відповідає binding.');}
  }else if(item.kind==='table'){need('calculator.tables.v1');need('calculator.extended-real.v1');need('calculator.values.v1');const table=copyTable(item);if(table.shuffleOrders)need('calculator.shuffle.v1');if(table.columns.some(c=>c.presentation!==undefined))need('plot.dependent-presentation.v1');if(table.columns.some(c=>[c.formula,...c.cells.map(cell=>cell.source),...Object.values(c.presentation??{})].some(s=>s&&hasColorSource(s))))need('calculator.colors.v1');if(table.columns.some(c=>[c.formula,...c.cells.map(cell=>cell.source),...Object.values(c.presentation??{})].some(s=>s&&hasGeneratorSource(s))))need('calculator.generators.v1');
  }else if(item.kind==='folder')exact(item,['id','kind','parentId','text','collapsed']);
  else if(item.kind==='note')exact(item,['id','kind','parentId','text']);
  else throw Error('Непідтримуваний тип item.');
 }
 if(d.network!==undefined){
  need('network.feedforward.v1');exact(d.network,['id','inputs','layers','sweepInputId']);
  if(!Array.isArray(d.network.inputs)||!Array.isArray(d.network.layers))throw Error('Некоректна мережа.');
  const parameter=(p:unknown,weight=false)=>{exact(p,weight?['id','value','slider','from']:['id','value','slider']);exact(p.slider,['min','max','step']);};
  d.network.inputs.forEach(p=>parameter(p));
  for(const layer of d.network.layers){exact(layer,['id','activation','neurons']);if(!Array.isArray(layer.neurons))throw Error('Потрібні нейрони.');for(const n of layer.neurons){exact(n,['id','bias','weights']);parameter(n.bias);if(!Array.isArray(n.weights))throw Error('Потрібні ваги.');n.weights.forEach(w=>parameter(w,true));}}
 }
  const document=copyDocument(d as unknown as LabDocument);
  if(hasToneBinding(document.interaction?.tone))need(TONE_BINDING_CAPABILITY);
  const math=mathCapabilities(document);
  const declared=input.requiredCapabilities as string[];
  if(!statisticsVersion&&(math.randomSamples||math.preStatistics||declared.includes(STATISTICS_CAPABILITY)||declared.includes(RANDOM_SAMPLES_CAPABILITY)))
    throw Error('Вибірки й статистичний профіль потребують mathSemanticsVersion 2.');
  if(statisticsVersion||requiresExtendedMath(document)&&(math.analysis||math.complex||declared.includes('calculator.analysis.v1')||declared.includes('calculator.complex.v1')))
    need('calculator.extended-real.v1');
  if(math.analysis)need('calculator.analysis.v1');
  if(math.complex)need('calculator.complex.v1');
  if(statisticsVersion&&(math.statistics||math.preStatistics||!math.randomSamples))need(STATISTICS_CAPABILITY);
 exact(input.workspace,['columns','networkRatio']);copyWorkspaceLayout(input.workspace as unknown as WorkspaceLayout);
 exact(input.selection,['selectedEntityId','selectedItemId','selectedNetworkId','numericDraft']);
 if(input.selection.numericDraft!==null)exact(input.selection.numericDraft,['entityId','text']);
 copySelection(document,input.selection as unknown as EditorSession);
 const ids=new Set<string>();const unique=(id:unknown)=>{if(typeof id!=='string'||!id.trim()||id.length>128||ids.has(id))throw Error('ID мають бути непорожніми й унікальними.');ids.add(id);};
 document.entities.forEach(e=>unique(e.id));document.items.forEach(i=>{unique(i.id);if(i.kind==='table')tableEntityIds(i).slice(1).forEach(unique);});
  if(document.network){const n=document.network;unique(n.id);parameters(n).forEach(p=>unique(p.id));for(const l of n.layers){unique(l.id);l.neurons.forEach(neuron=>unique(neuron.id));}}
  document.images?.forEach(image=>unique(image.id));
  document.interaction?.actions.forEach(action=>unique(action.id));
 if(!Array.isArray(input.bindingStates))throw Error('Потрібний стан bindings.');
 const states=new Map<string,string>();for(const state of input.bindingStates){exact(state,['itemId','status']);if(typeof state.itemId!=='string'||states.has(state.itemId)||!['live','missing-source'].includes(state.status as string))throw Error('Некоректний стан binding.');states.set(state.itemId,state.status as string);}
 const linked=document.items.filter(i=>i.kind==='math'&&i.binding);
 if(states.size!==linked.length||linked.some(i=>i.kind==='math'&&states.get(i.id)!==(bindingExists(document.network,i.binding!)?'live':'missing-source')))throw Error('Binding відсутній без явного missing-source або status не відповідає джерелу.');
 if(!Array.isArray(input.resourceIds)||!Array.isArray(input.resources)||input.resources.length>FILE_LIMITS.maxResources||input.resourceIds.length!==input.resources.length)throw Error('Некоректний manifest ресурсів.');
 const resourceIds=new Set<string>();let bytes=0;
 for(const asset of input.resources){exact(asset,['id','mediaType','byteLength','sha256','encoding','data']);unique(asset.id);
   if(!isImageMediaType(asset.mediaType)||asset.encoding!=='base64'||typeof asset.data!=='string'||!Number.isSafeInteger(asset.byteLength)||!(Number(asset.byteLength)>0&&Number(asset.byteLength)<=FILE_LIMITS.maxResourceBytes)||typeof asset.sha256!=='string'||!/^[a-f0-9]{64}$/.test(asset.sha256))throw Error('Непідтримуваний або пошкоджений растровий ресурс.');
   if(asset.mediaType!=='image/png')need(RASTER_CAPABILITY);
  resourceIds.add(asset.id as string);bytes+=asset.byteLength as number;
 }
 if(bytes>FILE_LIMITS.maxTotalResourceBytes||new Set(input.resourceIds).size!==input.resourceIds.length||input.resourceIds.some(id=>typeof id!=='string'||!resourceIds.has(id)))throw Error('Відсутній ресурс або перевищено сумарний бюджет байтів.');
  if(input.resources.length)need('resources.png.v1');
  if(document.images?.some(image=>!resourceIds.has(image.resourceId)))throw Error('Ресурс зображення відсутній.');
  const clickSources=document.interaction?.actions.flatMap(action=>action.clickSource?[action.clickSource]:[])??[];
  if(clickSources.length){
    need(CLICK_ACTION_CAPABILITY);
    const plots=new Set(plotItems(document.items).map(item=>item.id));
    const images=new Set(document.images?.map(image=>image.id));
    // Missing IDs remain inert after deletion; existing IDs must be of the
    // declared kind. Mathematical drafts are not parsed at this boundary.
    if(clickSources.some(({kind,id})=>ids.has(id)&&!(kind==='plot'?plots:images).has(id)))
      throw Error('ID джерела натискання не відповідає типу об’єкта графіка.');
  }
 return input as unknown as PortableWork;
}
