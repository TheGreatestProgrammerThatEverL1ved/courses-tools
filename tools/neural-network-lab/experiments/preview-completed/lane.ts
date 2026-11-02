import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { now } from './controller.ts';

// Observations only. Metrics are stripped BEFORE the production protocol guard.
export function observedLane() {
  const trace=[],workers=[],receipts=new Map(),messages=[],records=[],failures=[];
  const scheduler=createComputationScheduler({createWorker(){
    const worker=new Worker(new URL('../../src/workers/compute.worker.ts',import.meta.url),{type:'module'});
    const life={created:now(),ready:null,terminated:null,callbacks:[],errors:[]};workers.push(life);
    const wrappers=new Map();
    return {
      postMessage(data){trace.push({event:data.type,at:now(),requestId:data.requestId,sessionId:data.sessionId,viewport:data.snapshot?.plot?.viewport});worker.postMessage(data);},
      addEventListener(type,listener){
        if(type!=='message'){if(type==='error')life.errors.push(listener);worker.addEventListener(type,listener);return;}
        const receive=event=>{
          const receipt=now(),{__experiment:metrics,...data}=event.data;
          const record={receipt,handlerEnd:null,metrics,type:data.type,requestId:data.requestId};
          records.push(record);
          if(data.type==='ready')life.ready=receipt;
          if(data.requestId)receipts.set(data.requestId,record);
          messages.push({data,life,receive});trace.push({event:data.type==='result'?'receipt':data.type,at:receipt,requestId:data.requestId});
          listener(new MessageEvent('message',{data}));record.handlerEnd=now();
        };
        life.callbacks.push(receive);wrappers.set(listener,receive);worker.addEventListener(type,receive);
      },
      removeEventListener(type,listener){worker.removeEventListener(type,wrappers.get(listener)??listener);wrappers.delete(listener);},
      terminate(){life.terminated=now();trace.push({event:'terminate',at:life.terminated});worker.terminate();},
    };
  }});
  scheduler.subscribe(()=>{const s=scheduler.getSnapshot();if(s.phase==='error'||(s.phase==='waiting'&&s.recovery))failures.push({at:now(),phase:s.phase,failure:s.failure??s.recovery});});
  return {scheduler,trace,workers,receipts,messages,records,failures,
    replay(message,data=message.data){message.receive(new MessageEvent('message',{data}));},
    fault(){for(const f of workers.at(-1).errors)f(new ErrorEvent('error',{cancelable:true,message:'test-only fault'}));},
  };
}
