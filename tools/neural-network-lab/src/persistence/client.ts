import type { PreparedWork } from './schema.ts';
export interface FileWorker {postMessage(message:unknown):void;terminate():void;addEventListener(type:string,listener:EventListener):void;removeEventListener(type:string,listener:EventListener):void}
export interface PersistenceClient {prepare(file:Blob):Promise<PreparedWork>;export(work:PreparedWork):Promise<Blob>;cancel():void;dispose():void}
export function createPersistenceClient(factory:()=>FileWorker=()=>new Worker(new URL('../workers/persistence.worker.ts',import.meta.url),{type:'module'}),watchdogMs=10_000):PersistenceClient{
 if(!Number.isSafeInteger(watchdogMs)||watchdogMs<1)throw Error('Некоректний watchdog.');
 let sequence=0,disposed=false,active:{cancel():void}|undefined;
 function run(type:'import',payload:{file:Blob}):Promise<PreparedWork>;
 function run(type:'export',payload:{work:PreparedWork}):Promise<Blob>;
 function run(type:'import'|'export',payload:object):Promise<PreparedWork|Blob>{
  active?.cancel();if(disposed)return Promise.reject(new DOMException('Сесію закрито.','AbortError'));
  const requestId=`file-${++sequence}`;
  return new Promise((resolve,reject)=>{
   let worker:FileWorker|undefined,timer:ReturnType<typeof setTimeout>|undefined,done=false;
   const finish=(error?:Error,result?:PreparedWork|Blob)=>{if(done)return;done=true;clearTimeout(timer);if(worker){for(const kind of ['message','error','messageerror'])worker.removeEventListener(kind,kind==='message'?onMessage:onError);worker.terminate();}if(active===job)active=undefined;if(error)reject(error);else resolve(result!);};
   const job={cancel:()=>finish(new DOMException('Операцію скасовано.','AbortError'))};active=job;
   const onError:EventListener=event=>{event.preventDefault();finish(Error('Помилка Worker перевірки файла. Чинна робота збережена.'));};
   const onMessage:EventListener=event=>{
    const data=(event as MessageEvent).data;if(done||!data||data.requestId!==requestId)return;
    if(data.type==='error'&&typeof data.error==='string'){finish(Error(data.error));return;}
    if(type==='import'&&data.type==='prepared'&&data.work&&typeof data.work==='object'){finish(undefined,data.work as PreparedWork);return;}
    if(type==='export'&&data.type==='exported'&&data.file instanceof Blob){finish(undefined,data.file);return;}
    finish(Error('Некоректна відповідь Worker файла.'));
   };
   try{worker=factory();for(const kind of ['message','error','messageerror'])worker.addEventListener(kind,kind==='message'?onMessage:onError);timer=setTimeout(()=>finish(Error('Перевірка файла перевищила час. Повторіть або зменште роботу.')),watchdogMs);worker.postMessage({type,requestId,...payload});}catch(error){finish(error as Error);}
  });
 }
 return {prepare:file=>run('import',{file}),export:work=>run('export',{work}),cancel(){active?.cancel();},dispose(){if(disposed)return;disposed=true;active?.cancel();}};
}
