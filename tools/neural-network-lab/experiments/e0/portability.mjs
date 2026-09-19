import { limits } from './persistence.mjs';
import { network } from './network-fixture.mjs';
const worker=new Worker(new URL('./persistence.worker.mjs',import.meta.url),{type:'module'});
let current=null,epoch=0,generation=0,historyCount=0,id=0,urls=[],readyResolve,lastMetrics=null;
const pending=new Map(),ready=new Promise(resolve=>readyResolve=resolve),status=document.querySelector('#status');
const counters={created:0,revoked:0,commits:0,workers:1};
const create=blob=>{counters.created++;return URL.createObjectURL(blob);};
const revoke=url=>{counters.revoked++;URL.revokeObjectURL(url);};
worker.onmessage=({data})=>{if(data.kind==='ready'){readyResolve(data);return;}const call=pending.get(data.requestId);pending.delete(data.requestId);if(call)data.error?call.reject(Error(data.error)):call.resolve(data);};
async function request(data){await ready;return new Promise((resolve,reject)=>{pending.set(++id,{resolve,reject});worker.postMessage({...data,requestId:id});});}
function presentation(candidate){const d=candidate.document,w=d.network.parameters.find(p=>p.id==='w1').value;
  return {w,source:d.items.find(i=>i.id==='f').source,summary:JSON.stringify({title:candidate.metadata.title,weight:w,y:network(2,{weight:w}).y,random:d.stochasticValues,note:d.items.find(i=>i.id==='note').text,paused:!d.interaction.toneSettings.playing})};
}
function render(view=presentation(current)){
  document.querySelector('#weight').value=view.w;document.querySelector('#source').value=view.source;
  document.querySelector('#summary').textContent=view.summary;
  for(const selector of ['#export','#weight','#source'])document.querySelector(selector).disabled=false;
}
async function importFile(file){
  if(!file)return {cancelled:true};
  const ticket=++generation,candidateURLs=[];status.textContent='Перевірка';
  try{
    if(file.size>limits.file)throw Error('file:size');
    const result=await request({kind:'import',file}),images=[],view=presentation(result.candidate);
    for(const r of result.decoded){const url=create(new Blob([r.buffer],{type:'image/png'}));candidateURLs.push(url);
      const image=new Image();image.src=url;image.alt=`Ресурс ${r.id}`;await image.decode();images.push(image);}
    if(ticket!==generation)throw Error('stale-import');
    // Єдина синхронна заміна після всіх перевірок і декодування; помилка до цього місця не змінює current.
    const previousURLs=urls;current=result.candidate;urls=candidateURLs;lastMetrics=result.metrics;epoch++;historyCount=1;counters.commits++;
    document.querySelector('#images').replaceChildren(...images);render(view);previousURLs.forEach(revoke);status.textContent='Імпортовано';
    return result.metrics;
  }catch(error){candidateURLs.forEach(revoke);status.textContent=error.message;throw error;}
}
document.querySelector('#import').onchange=async event=>{try{await importFile(event.target.files[0]);}catch{}event.target.value='';};
document.querySelector('#weight').oninput=event=>{const value=Number(event.target.value);if(!Number.isFinite(value))return;generation++;historyCount++;current.document.network.parameters.find(p=>p.id==='w1').value=value;render();};
document.querySelector('#source').oninput=event=>{generation++;historyCount++;current.document.items.find(i=>i.id==='f').source=event.target.value;};
document.querySelector('#export').onclick=async()=>{
  try{const {file}=await request({kind:'export',candidate:current}),url=create(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>revoke(url),0);}
  catch(error){status.textContent=error.message;}
};
window.portability={ready,importFile,snapshot:()=>({current,epoch,historyCount,lastMetrics,counters:{...counters,liveURLs:counters.created-counters.revoked},pending:pending.size}),
  async exportFile(){return(await request({kind:'export',candidate:current})).file;},
  dispose(){worker.terminate();counters.workers=0;urls.forEach(revoke);urls=[];document.querySelector('#images').replaceChildren();current=null;}};
