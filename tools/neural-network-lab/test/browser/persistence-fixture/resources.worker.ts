import { decodeResource } from '../../../src/resources/bytes.ts';
import { exportPortable, readPortable } from '../../../src/persistence/serialize.ts';
import type { ResourceRecord, PreparedWork } from '../../../src/persistence/schema.ts';
const scope=self as DedicatedWorkerGlobalScope;
scope.addEventListener('message',async(event:MessageEvent<{record:ResourceRecord;work:PreparedWork}>)=>{
 let creates=0,closes=0;const started=performance.now();
 const decode=async(blob:Blob)=>{const bitmap=await createImageBitmap(blob);creates++;return {width:bitmap.width,height:bitmap.height,close(){closes++;bitmap.close();}};};
 try{const {record,work}=event.data,asset=await decodeResource(record,()=>false,decode),file=await exportPortable({...work,resources:[asset]},()=>false,decode),result=await readPortable(file,()=>false,decode);
 scope.postMessage({creates,closes,elapsedMs:performance.now()-started,fileBytes:file.size,rawBytes:record.byteLength,resourceBytes:result.resources[0].byteLength,hash:result.resources[0].sha256,scope:'dedicated-worker; decoded handles explicitly closed; native/OS peak memory not measured'});
 }catch(error){scope.postMessage({error:(error as Error).message,creates,closes});}
});
