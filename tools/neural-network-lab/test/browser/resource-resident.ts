import {execFileSync} from 'node:child_process';
export function chromeResidentBytes():number{
 const rows=execFileSync('ps',['-eo','pid,ppid,rss,args'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').slice(1).map(line=>{const [pid,ppid,rss,...args]=line.trim().split(/\s+/);return {pid:Number(pid),ppid:Number(ppid),rss:Number(rss)*1024,args:args.join(' ')};});
 const descendants=new Set([process.pid]);for(let changed=true;changed;){changed=false;for(const row of rows)if(descendants.has(row.ppid)&&!descendants.has(row.pid)){descendants.add(row.pid);changed=true;}}
 return rows.filter(r=>descendants.has(r.pid)&&/chrome/.test(r.args)).reduce((sum,r)=>sum+r.rss,0);
}
// OS instrumentation must not prevent the actual Worker/hash/decode assertions.
type ResidentMeasurement={available:false;reason:string;instrumentationFailure?:true}|{available:true;before:number;observedMax:number;after:number;scope:string};
export async function withResidentMeasurement<T>(job:()=>Promise<T>,{enabled=false,read=chromeResidentBytes,intervalMs=50}:{enabled?:boolean;read?:()=>number;intervalMs?:number}={}):Promise<{value:T;resident:ResidentMeasurement}>{
 if(!enabled)return {value:await job(),resident:{available:false,reason:'not requested; opt in with NNLAB_RESOURCE_RSS=1'}};
 let reason:string|undefined,before:number|undefined,observedMax:number|undefined,timer:ReturnType<typeof setInterval>|undefined;
 const sample=()=>{if(reason)return;try{const value=read();if(!Number.isFinite(value)||value<=0)throw Error('No valid Chrome RSS sample');observedMax=Math.max(observedMax??value,value);return value;}catch(error){reason=String((error as Error).message).slice(0,1200);clearInterval(timer);}};
 before=sample();if(!reason)timer=setInterval(sample,intervalMs);
 let value:T;try{value=await job();}finally{clearInterval(timer);}
 const after=sample();
 return {value,resident:reason?{available:false,reason,instrumentationFailure:true}:{available:true,before:before!,observedMax:observedMax!,after:after!,scope:'sum of this test Chrome descendant RSS; shared pages counted per process; interval samples, not guaranteed peak'}};
}
