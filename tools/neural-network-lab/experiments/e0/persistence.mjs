// Вузький R5-кандидат: не релізна схема і не реалізація E5.
export const limits={file:32*2**20,totalResources:20*2**20,resource:8*2**20,pixels:16_000_000};
export const capabilities=['expressions.v1','network.v1','bindings.v1','images.png.v1','interaction.v1'];
const requireThat=(ok,message)=>{if(!ok)throw Error(message);};
const finite=(x)=>typeof x==='number'&&Number.isFinite(x);
const unique=(rows,label)=>{
  requireThat(Array.isArray(rows),`schema:${label}`);
  const ids=new Set();for(const row of rows){requireThat(typeof row.id==='string'&&!ids.has(row.id),`id:${label}`);ids.add(row.id);}return ids;
};
export const digest=async(bytes)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
export function decodeBase64(data) {
  requireThat(typeof data==='string'&&data.length<=Math.ceil(limits.resource/3)*4&&data.length%4===0&&!/[^A-Za-z0-9+/=]/.test(data),'resource:base64');
  const padding=data.indexOf('=');requireThat(padding<0||/^={1,2}$/.test(data.slice(padding)),'resource:base64');
  const binary=atob(data),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
export function pngSize(bytes) {
  requireThat(bytes.length>=33&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)&&String.fromCharCode(...bytes.slice(12,16))==='IHDR','resource:png-header');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),width=view.getUint32(16),height=view.getUint32(20);
  requireThat(width>0&&height>0&&width*height<=limits.pixels,'resource:pixels');return {width,height};
}
export async function validateFile(file,{decodeImage}={}) {
  requireThat(file.size<=limits.file,'file:size');
  const started=performance.now(),measurements=[{stage:'before-read',...globalThis.process?.memoryUsage?.()}];
  const text=await file.text(); measurements.push({stage:'text',...globalThis.process?.memoryUsage?.()});
  const candidate=JSON.parse(text);measurements.push({stage:'parsed',...globalThis.process?.memoryUsage?.()});
  requireThat(candidate.format==='courses-tools/neural-network-lab','format');
  requireThat(candidate.schemaVersion===1,'schemaVersion');requireThat(candidate.mathSemanticsVersion===1,'mathSemanticsVersion');
  requireThat(Array.isArray(candidate.requiredCapabilities),'capabilities');
  for(const cap of candidate.requiredCapabilities)requireThat(capabilities.includes(cap),`capability:${cap}`);
  // Обмежений обхід даних; жодне поле не виконується як код.
  let nodes=0;function walk(value,depth=0){requireThat(++nodes<=300_000&&depth<=64,'schema:budget');
    if(typeof value==='number')requireThat(finite(value),'schema:nonfinite');
    if(value&&typeof value==='object')for(const [key,child]of Object.entries(value)){requireThat(!['__proto__','constructor','prototype'].includes(key),'schema:key');walk(child,depth+1);}}
  walk(candidate);
  const d=candidate.document,n=d.network,items=unique(d.items,'items'),resourceIds=unique(candidate.resources,'resources');
  requireThat(typeof candidate.metadata.title==='string','metadata');
  requireThat(d.itemOrder.length===items.size&&new Set(d.itemOrder).size===items.size&&d.itemOrder.every(id=>items.has(id)),'itemOrder');
  for(const item of d.items){requireThat(['expression','linked-expression','image','note','folder','table'].includes(item.kind),'item:kind');
    if(item.folderId)requireThat(d.items.some(x=>x.id===item.folderId&&x.kind==='folder'),'item:folder');
    if(item.kind==='expression')requireThat(typeof item.source==='string'&&item.source.length<=20_000,'item:source');
    if(item.kind==='image')requireThat(resourceIds.has(item.resourceId)&&!item.url,'resource:reference');}
  unique(n.layers,'layers');const neurons=unique(n.neurons,'neurons'),parameters=unique(n.parameters,'parameters');unique(n.edges,'edges');
  requireThat(n.layers.length>=2&&n.layers[0].kind==='input'&&n.layers.at(-1).kind==='output','network:layers');
  const layerOf=new Map(),usedParameters=new Set();
  const useParameter=id=>{requireThat(parameters.has(id)&&!usedParameters.has(id),'network:parameter');usedParameters.add(id);};
  n.layers.forEach((layer,index)=>{requireThat(layer.neuronIds.length>0,'network:empty-layer');
    for(const id of layer.neuronIds){requireThat(neurons.has(id)&&!layerOf.has(id),'network:neuron');layerOf.set(id,index);
      const neuron=n.neurons.find(x=>x.id===id);requireThat(neuron.layerId===layer.id,'network:layer-reference');
      if(index)useParameter(neuron.biasParameterId);else requireThat(!neuron.biasParameterId,'network:input-bias');}});
  requireThat(layerOf.size===neurons.size,'network:orphan-neuron');
  const pairs=new Set();for(const edge of n.edges){requireThat(layerOf.has(edge.fromNeuronId)&&layerOf.get(edge.toNeuronId)===layerOf.get(edge.fromNeuronId)+1,'network:edge');
    const pair=JSON.stringify([edge.fromNeuronId,edge.toNeuronId]);requireThat(!pairs.has(pair),'network:duplicate-edge');pairs.add(pair);useParameter(edge.weightParameterId);}
  requireThat(n.edges.length===n.layers.slice(1).reduce((sum,l,i)=>sum+l.neuronIds.length*n.layers[i].neuronIds.length,0),'network:matrix-shape');
  requireThat(usedParameters.size===parameters.size&&n.parameters.every(p=>finite(p.value)),'network:parameters');
  requireThat(n.currentInputs.length===n.layers[0].neuronIds.length&&new Set(n.currentInputs.map(x=>x.inputId)).size===n.currentInputs.length&&n.currentInputs.every(x=>layerOf.get(x.inputId)===0&&finite(x.value)),'network:inputs');
  unique(d.bindings,'bindings');for(const binding of d.bindings)requireThat(items.has(binding.itemId)&&binding.networkId===n.id&&neurons.has(binding.targetId)&&['z','h','y'].includes(binding.quantity),'binding:reference');
  requireThat(d.plot.viewport.length===4&&d.plot.viewport.every(finite)&&d.plot.viewport[0]<d.plot.viewport[2]&&d.plot.viewport[3]<d.plot.viewport[1],'plot:bounds');
  requireThat(d.plot.slice.inputId===n.currentInputs[0].inputId&&d.plot.visibleOutputs.every(id=>layerOf.get(id)===n.layers.length-1),'plot:slice');
  requireThat(parameters.has(d.selection.entityId),'selection');
  requireThat(d.sliders.every(s=>finite(s.value)&&finite(s.min)&&finite(s.max)&&s.min<s.max&&s.step>0),'slider:bounds');
  let total=0;const decoded=[];
  for(const resource of candidate.resources){requireThat(resource.encoding==='base64'&&resource.mediaType==='image/png','resource:type');
    const bytes=decodeBase64(resource.data);requireThat(bytes.length===resource.byteLength&&bytes.length<=limits.resource,'resource:byteLength');
    total+=bytes.length;requireThat(total<=limits.totalResources,'resource:total');
    requireThat(await digest(bytes)===resource.sha256,'resource:sha256');const size=pngSize(bytes);
    if(decodeImage)await decodeImage(bytes,size);
    decoded.push({id:resource.id,buffer:bytes.buffer,...size});
  }
  // Дозволені playback-поля цього кандидата відомі явно, значення/seed не перегенеровуються.
  for(const slider of d.sliders)slider.animation.playing=false;
  d.interaction.ticker.playing=false;d.interaction.toneSettings.playing=false;d.interaction.animationSettings.playing=false;
  measurements.push({stage:'validated',...globalThis.process?.memoryUsage?.()});
  return {candidate,decoded,metrics:{fileBytes:file.size,resourceBytes:total,elapsedMs:performance.now()-started,measurements}};
}
