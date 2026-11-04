import { exportPortable, readPortable } from '../persistence/serialize.ts';
import type { PreparedWork } from '../persistence/schema.ts';
const scope=self as DedicatedWorkerGlobalScope;
let busy=false;
scope.addEventListener('message',async(event:MessageEvent<unknown>)=>{
 const message=event.data as {type?:unknown;requestId?:unknown;file?:unknown;work?:unknown};
 if(!message||typeof message.requestId!=='string'||message.requestId.length>128||!['import','export'].includes(message.type as string)||busy)return;
 busy=true;const {requestId}=message;
 try{
  if(message.type==='import'){if(!(message.file instanceof Blob))throw Error('Потрібний файл.');const work=await readPortable(message.file);scope.postMessage({type:'prepared',requestId,work});}
  else{const file=await exportPortable(message.work as PreparedWork);scope.postMessage({type:'exported',requestId,file});}
 }catch(error){scope.postMessage({type:'error',requestId,error:(error as Error).message.slice(0,2000)});}
 finally{busy=false;}
});
