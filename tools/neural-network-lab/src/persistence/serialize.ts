import { copyAssets } from '../resources/store.ts';
import { bindingExists, bindingSource } from '../network/bindings.ts';
import { copyDocument } from '../state/document.ts';
import { copyWorkspaceLayout } from '../state/workspace.ts';
import { copySelection, copyWork } from './work.ts';
import { decodeResource, toBase64 } from '../resources/bytes.ts';
import type { ImageDecoder } from '../resources/bytes.ts';
import { createSnapshotEvaluator } from '../workers/evaluate.ts';
import { FILE_FORMAT, SCHEMA_VERSION, MATH_SEMANTICS_VERSION, CAPABILITIES, FILE_LIMITS } from './schema.ts';
import type { PortableWork, PreparedWork, ResourceRecord } from './schema.ts';
import { validateStructure } from './validate.ts';
import { migrateReleased } from './migrate.ts';
export function portableState(work:PreparedWork,resources:readonly ResourceRecord[]):PortableWork {
 const {document:d}=work;
 const document={entities:d.entities,items:d.items,viewport:d.viewport,initialization:d.initialization,...(d.network?{network:d.network}:{})};
 return {format:FILE_FORMAT,schemaVersion:SCHEMA_VERSION,mathSemanticsVersion:MATH_SEMANTICS_VERSION,requiredCapabilities:CAPABILITIES.filter(c=>c!=='network.parameter-slice.v1'||d.items.some(i=>i.kind==='math'&&i.binding?.parameterId)),metadata:work.work,document:document as typeof d,selection:work.selection,workspace:work.workspace,
  bindingStates:d.items.flatMap(i=>i.kind==='math'&&i.binding?[{itemId:i.id,status:bindingExists(d.network,i.binding)?'live' as const:'missing-source' as const}]:[]),resourceIds:work.resources.map(r=>r.id),resources};
}
const check=(cancelled:()=>boolean)=>{if(cancelled())throw new DOMException('Операцію скасовано.','AbortError');};
export async function preparePortable(input:unknown,cancelled:()=>boolean=()=>false,decode?:ImageDecoder):Promise<PreparedWork>{
 check(cancelled);const data=validateStructure(migrateReleased(input)),resources=[];
 for(const asset of data.resources){resources.push(await decodeResource(asset,cancelled,decode));check(cancelled);}
 const document=copyDocument(data.document),selection=copySelection(document,data.selection),workspace=copyWorkspaceLayout(data.workspace),work=copyWork(data.metadata);
 const rows=document.items.flatMap(i=>i.kind==='math'&&(i.binding||i.source.trim())?[{id:i.id,source:i.binding?bindingSource(i.binding):i.source}]:[]);
 const bindings=document.items.flatMap(i=>i.kind==='math'&&i.binding?[{rowId:i.id,binding:i.binding}]:[]);
 // Candidate-only CE scopes and forward, without plot sampling/current jobs.
 const trial=await createSnapshotEvaluator()({rows,...(document.network||bindings.length?{network:{...(document.network?{model:document.network}:{}),bindings}}:{})},cancelled);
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
 check(cancelled);const resources:ResourceRecord[]=[];
 for(const asset of copyAssets(work.resources)){const bytes=new Uint8Array(await asset.blob.arrayBuffer());check(cancelled);
  const record:ResourceRecord={id:asset.id,mediaType:asset.mediaType,byteLength:asset.byteLength,sha256:asset.sha256,encoding:'base64',data:toBase64(bytes)};
  await decodeResource(record,cancelled,decode);resources.push(record);
 }
 const data=portableState(work,resources);validateStructure(data);check(cancelled);
 const file=new Blob([JSON.stringify(data)],{type:'application/json'});if(file.size>FILE_LIMITS.maxFileBytes)throw Error('Експорт перевищує ліміт 32 MiB.');return file;
}
