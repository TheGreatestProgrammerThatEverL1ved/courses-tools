import type { LabDocument } from '../state/document.ts';
import type { EditorSession } from '../state/store.ts';
import type { WorkspaceLayout } from '../state/workspace.ts';
import type { WorkMetadata } from './work.ts';
import type { ResourceAsset } from '../resources/store.ts';
import type { ImageMediaType } from '../resources/images.ts';
export const FILE_FORMAT='courses-tools/neural-network-lab';
export const SCHEMA_VERSION=1;
export const MATH_SEMANTICS_VERSION=1;
export const STATISTICS_MATH_VERSION=2;
export const STATISTICS_CAPABILITY='calculator.statistics.v1';
export const RANDOM_SAMPLES_CAPABILITY='calculator.random-samples.v1';
export const IMAGE_CAPABILITY='plot.images.v1', RASTER_CAPABILITY='resources.raster.v1', INTERACTION_CAPABILITY='calculator.interaction.v1';
export const TONE_BINDING_CAPABILITY='calculator.tone-binding.v1';
export const CLICK_ACTION_CAPABILITY='plot.click-actions.v1';
export const CAPABILITIES=Object.freeze(['calculator.items.v1','network.feedforward.v1','initialization.v1','resources.png.v1','network.parameter-slice.v1','plane.coordinates.v1','calculator.extended-real.v1','plot.parameter-bounds.v1','calculator.slider-bounds.v1','calculator.values.v1','calculator.generators.v1','calculator.shuffle.v1','plot.point-connections.v1','plot.live-features.v1','plot.parameter-features.v1','plot.network-features.v1','plot.family-features.v1','plot.implicit-features.v1','plot.paired-features.v1','calculator.tables.v1','calculator.colors.v1','plot.dependent-presentation.v1','calculator.analysis.v1','calculator.complex.v1',STATISTICS_CAPABILITY,RANDOM_SAMPLES_CAPABILITY,IMAGE_CAPABILITY,RASTER_CAPABILITY,INTERACTION_CAPABILITY,TONE_BINDING_CAPABILITY,CLICK_ACTION_CAPABILITY]);
export const FILE_LIMITS=Object.freeze({maxFileBytes:32*1024*1024,maxResourceBytes:8*1024*1024,maxTotalResourceBytes:20*1024*1024,maxPixels:16_000_000,maxResources:128,maxNodes:400_000,maxDepth:96});
export interface ResourceRecord {readonly id:string;readonly mediaType:ImageMediaType;readonly byteLength:number;readonly sha256:string;readonly encoding:'base64';readonly data:string}
export interface PortableWork {
  readonly format:typeof FILE_FORMAT;readonly schemaVersion:1;readonly mathSemanticsVersion:1|2;readonly requiredCapabilities:readonly string[];
 readonly metadata:WorkMetadata;readonly document:LabDocument;readonly selection:EditorSession;readonly workspace:WorkspaceLayout;
 readonly bindingStates:readonly {readonly itemId:string;readonly status:'live'|'missing-source'}[];
 readonly resourceIds:readonly string[];readonly resources:readonly ResourceRecord[];
}
export interface PreparedWork {readonly document:LabDocument;readonly selection:EditorSession;readonly workspace:WorkspaceLayout;readonly work:WorkMetadata;readonly resources:readonly ResourceAsset[]}
export const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
export function exact(v:unknown,required:readonly string[],optional:readonly string[]=[]):asserts v is Record<string,unknown>{
 if(!record(v)||required.some(k=>!Object.hasOwn(v,k))||Object.keys(v).some(k=>!required.includes(k)&&!optional.includes(k)))throw Error(`Некоректні поля: очікується ${required.join(', ')}.`);
}
/** Independent portable-data guard: media bytes may exceed interactive wire cap.
 * Accessors/prototypes/cycles/sparse arrays never reach validation helpers. */
export function assertPortableData(value:unknown):void{
 const stack=[{value,depth:0}],seen=new Set<object>();let nodes=0,units=0;
 while(stack.length){const {value:v,depth}=stack.pop()!;if(++nodes>FILE_LIMITS.maxNodes||depth>FILE_LIMITS.maxDepth)throw Error('Перевищено складність файла.');
  if(typeof v==='number'){if(!Number.isFinite(v))throw Error('Файл містить нескінченне число.');}
  else if(typeof v==='string'){units+=v.length;if(units>FILE_LIMITS.maxFileBytes)throw Error('Завеликий текст файла.');}
  else if(v&&typeof v==='object'){
   if(seen.has(v))throw Error('Повторне або циклічне посилання.');seen.add(v);
   const array=Array.isArray(v);if(Object.getPrototypeOf(v)!==(array?Array.prototype:Object.prototype))throw Error('Потрібні звичайні JSON-дані.');
   const keys=Reflect.ownKeys(v);if(keys.length>FILE_LIMITS.maxNodes)throw Error('Завеликий масив або об’єкт.');if(array&&keys.length!==v.length+1)throw Error('Розріджений масив.');
   for(const k of keys){if(array&&k==='length')continue;if(typeof k!=='string'||['__proto__','prototype','constructor'].includes(k))throw Error('Некоректне поле.');const d=Object.getOwnPropertyDescriptor(v,k)!;if(!d.enumerable||!('value' in d))throw Error('Некоректне поле.');stack.push({value:d.value,depth:depth+1});}
  }else if(v!==null&&typeof v!=='boolean')throw Error('Непереносне значення файла.');
 }
}
