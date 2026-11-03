import '../plot-fixture/main.tsx';
import { createMathItem, createTextItem } from '../../../src/state/index.ts';
import { teachingNetwork } from '../../../src/network/presets.ts';
import { resizeNetwork,setNetworkValue } from '../../../src/network/model.ts';
import { bindingSource } from '../../../src/network/bindings.ts';
import { exportPortable } from '../../../src/persistence/serialize.ts';
import { createFileController } from '../../../src/persistence/controller.ts';
import { sha256,toBase64,decodeResource } from '../../../src/resources/bytes.ts';
import type { ResourceRecord } from '../../../src/persistence/schema.ts';
const store=window.__plot.store;
const api={
 mixed(){
  let network=teachingNetwork();network=setNetworkValue(network,network.inputs[0].id,2);
  const extra=resizeNetwork(network,1,[3],1).layers[0].neurons[2].id;
  const live={networkId:network.id,neuronId:network.layers[1].neurons[0].id,quantity:'a' as const},missing={...live,neuronId:extra};
  const folder=createTextItem('folder','Сцена P3'),note=createTextItem('note','<img src=x onerror=alert(1)>');
  const f={...createMathItem('f(x)=x^2'),visible:false,curveStyle:{color:'#336699' as const,width:4,opacity:.65,line:'dashed' as const},curveLabel:{text:'Квадрат',visible:true}};
  const linked={...createMathItem(bindingSource(live)),binding:live};
  const items=[folder,{...createMathItem('a=2'),slider:{min:-5,max:8,step:.25},parentId:folder.id},f,createMathItem('g(x)=f(x)+a'),{...createMathItem('(a,a^2)'),pointStyle:{color:'#a03388' as const,size:6,opacity:.8,marker:'open' as const},pointLabel:{text:'A',visible:true}},linked,{...createMathItem(bindingSource(missing)),binding:missing},createMathItem('1+'),note];
  store.dispatch({type:'batch',commands:[{type:'set-network',network},{type:'network-initialization',settings:{weights:{distribution:'normal',scale:2.5,offset:-3},biases:{distribution:'uniform',scale:0,offset:4}}},{type:'delete-item',id:store.getSnapshot().document.items[0].id},{type:'add-items',items}]});
  store.setWorkTitle('Урок P3');store.setWorkspaceLayout({columns:[.3,.4,.3],networkRatio:.5});store.selectNetwork(network.layers[0].neurons[0].weights[0].id);
  return store.getSnapshot();
 },
 async file(){const s=store.getSnapshot();return await(await exportPortable({document:s.document,selection:s.session,work:s.work,workspace:s.workspace,resources:s.resources})).text();},
 async resource(record:ResourceRecord){const asset=await decodeResource(record);const s=store.getSnapshot();store.replaceWork({document:s.document,selection:s.session,work:s.work,workspace:s.workspace,resources:[asset]});return {width:asset.width,height:asset.height,bytes:asset.byteLength};},
 async roundtripResource(record:ResourceRecord){
  const s=store.getSnapshot(),worker=new Worker(new URL('./resources.worker.ts',import.meta.url),{type:'module'});
  return await new Promise<unknown>((resolve,reject)=>{const timer=setTimeout(()=>{worker.terminate();reject(Error('Resource fixture timeout'));},10000);
   worker.onmessage=e=>{clearTimeout(timer);worker.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data);};worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error('Resource Worker error'));};
   worker.postMessage({record,work:{document:s.document,selection:s.session,work:s.work,workspace:s.workspace,resources:[]}});
  });
 },
 async generatedResource(size=768){const canvas=new OffscreenCanvas(size,size),ctx=canvas.getContext('2d')!,image=ctx.createImageData(size,size);let seed=987654321;
  for(let i=0;i<image.data.length;i+=4){for(let j=0;j<3;j++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;image.data[i+j]=seed>>>24;}image.data[i+3]=255;}
  ctx.putImageData(image,0,0);const blob=await canvas.convertToBlob({type:'image/png'}),bytes=new Uint8Array(await blob.arrayBuffer());return {id:'generated-image',mediaType:'image/png',encoding:'base64',byteLength:bytes.length,sha256:await sha256(bytes),data:toBase64(bytes)} satisfies ResourceRecord;
 },
 leases(){const controller=createFileController(store);const id=store.getSnapshot().resources[0].id,url=controller.resourceUrl(id),count=controller.resourceLeaseCount();store.replaceDocument(store.getSnapshot().document);const after=controller.resourceLeaseCount();controller.dispose();return {url,count,after};},
};
declare global {interface Window {__files:typeof api}}
window.__files=api;
