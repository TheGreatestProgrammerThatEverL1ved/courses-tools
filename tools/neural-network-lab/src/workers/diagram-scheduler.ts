import type {Network} from '../network/model.ts';
import type {DiagramEdge} from '../network/diagram-layout.ts';
import {DIAGRAM_PIXEL_LIMIT,diagramExtent} from '../network/diagram-layout.ts';
export interface DiagramRequest{model:Network;color:string;background:string}
export interface DiagramResult{blob:Blob;edges:readonly DiagramEdge[];width:number;height:number;pixels:number}
export interface DiagramWorker{postMessage(data:unknown):void;terminate():void;addEventListener(type:string,listener:(event:any)=>void):void;removeEventListener(type:string,listener:(event:any)=>void):void}
/** One worker, one active job, one replaceable pending job. Replies never own
 * document state. The desired request identity fences layout/theme/epoch. */
export function createDiagramScheduler(factory:()=>DiagramWorker,publish:(request:DiagramRequest,result:DiagramResult|Error)=>void,timeoutMs=10000){
 let worker:DiagramWorker|undefined,active:{id:number;request:DiagramRequest}|undefined,pending:DiagramRequest|undefined,desired:DiagramRequest|undefined,sequence=0,generation=0,detach:(()=>void)|undefined,disposed=false,timer:ReturnType<typeof setTimeout>|undefined;
 function retire(){generation++;if(timer!==undefined)clearTimeout(timer);timer=undefined;const old=worker,off=detach;worker=undefined;detach=undefined;active=undefined;off?.();old?.terminate();}
 function fail(reason:Error){const request=desired,owner=generation;retire();if(disposed||generation!==owner+1||desired!==request)return;pending=undefined;if(request)publish(request,reason);}
 function error(){if(!active&&!pending){retire();return;}fail(Error('Не вдалося підготувати схему. Спробуйте оновити її.'));}
 function valid(r:any,request:DiagramRequest):r is DiagramResult{
  const extent=diagramExtent(request.model);
  if(!(r?.blob instanceof Blob)||r.blob.type!=='image/png'||r.blob.size>20_000_000||r.width!==extent.width||r.height!==extent.height||!Number.isInteger(r.pixels)||r.pixels<=0||r.pixels>DIAGRAM_PIXEL_LIMIT||!Array.isArray(r.edges)||r.edges.length>20000)return false;
  let i=0;for(const l of request.model.layers)for(const neuron of l.neurons)for(const w of neuron.weights){const e=r.edges[i++];if(!e||e.id!==w.id||e.from!==w.from||e.to!==neuron.id||e.value!==w.value||![e.x1,e.y1,e.x2,e.y2].every(Number.isFinite))return false;}
  return i===r.edges.length;
 }
 function message(event:{data:any}){if(disposed||!active||event.data?.id!==active.id)return;const job=active;if(timer!==undefined)clearTimeout(timer);timer=undefined;active=undefined;
  if(job.request===desired){if(event.data.error)publish(job.request,Error(String(event.data.error)));else if(valid(event.data,job.request))publish(job.request,event.data);else {fail(Error('Некоректна відповідь підготовки схеми.'));return;}}
  pump();
 }
 function pump(){if(disposed||active||!pending)return;const request=pending;pending=undefined;
  try{
   if(!worker){const instance=factory(),owner=++generation;worker=instance;
    const onMessage=(event:any)=>{if(!disposed&&worker===instance&&generation===owner)message(event);};
    const onError=()=>{if(!disposed&&worker===instance&&generation===owner)error();};
    detach=()=>{instance.removeEventListener('message',onMessage);instance.removeEventListener('error',onError);instance.removeEventListener('messageerror',onError);};
    instance.addEventListener('message',onMessage);instance.addEventListener('error',onError);instance.addEventListener('messageerror',onError);
    if(disposed||worker!==instance||generation!==owner)return;
   }
   const job={id:++sequence,request},owner=generation;active=job;
   timer=setTimeout(()=>{if(!disposed&&active===job&&generation===owner)fail(Error('Підготовка схеми перевищила час очікування.'));},timeoutMs);
   worker.postMessage({id:job.id,...request});
  }catch(e){fail(e instanceof Error?e:Error(String(e)));}
 }
 return {submit(request:DiagramRequest){if(disposed)return;desired=request;pending=request;pump();},dispose(){if(disposed)return;disposed=true;desired=undefined;pending=undefined;retire();}};
}
