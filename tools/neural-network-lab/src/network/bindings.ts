import { scalarSource } from '../calculator/scalar-literal.ts';
import type { Network,Parameter } from './model.ts';
import { REAL_LIMITS } from '../math/contract.ts';
export type LossTarget=Readonly<{neuronId:string;value:number}>;
export type NetworkBinding = Readonly<{networkId:string}> & (
  {readonly neuronId:string;readonly quantity:'z'|'a';readonly parameterId?:undefined;readonly targets?:undefined} |
  {readonly neuronId:string;readonly quantity:'a';readonly parameterId:string;readonly targets?:undefined} |
  {readonly neuronId?:undefined;readonly quantity:'loss';readonly parameterId:string;readonly targets:readonly LossTarget[]}
);
export function isNetworkBinding(value:unknown):value is NetworkBinding {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const b=value as Record<string,unknown>,id=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=128;
  if(!id(b.networkId))return false;
  const required=b.quantity==='loss'?['networkId','quantity','parameterId','targets']:['networkId','neuronId','quantity',...(b.parameterId===undefined?[]:['parameterId'])];
  if(Object.keys(b).length!==required.length||required.some(k=>!Object.hasOwn(b,k)))return false;
  if(b.quantity==='loss')return id(b.parameterId)&&Array.isArray(b.targets)&&b.targets.length>0&&b.targets.length<=64
    &&new Set(b.targets.map(t=>t?.neuronId)).size===b.targets.length&&b.targets.every(t=>t&&typeof t==='object'&&Object.keys(t).sort().join(',')==='neuronId,value'&&id(t.neuronId)&&typeof t.value==='number'&&Number.isFinite(t.value));
  return id(b.neuronId)&&['z','a'].includes(b.quantity as string)&&(b.parameterId===undefined||b.quantity==='a'&&id(b.parameterId));
}
export function copyBinding(b:NetworkBinding):NetworkBinding {
  if(!isNetworkBinding(b))throw Error('Некоректна прив’язка мережі.');
  const result=Object.freeze({...b,...(b.quantity==='loss'?{targets:Object.freeze(b.targets.map(t=>Object.freeze({...t})))}:{})});
  if(!isNetworkBinding(result))throw Error('Некоректна прив’язка мережі.');
  return result as NetworkBinding;
}
export function bindingSource(b:NetworkBinding):string {
  if(!b.parameterId)return `network:${b.networkId}:${b.neuronId}:${b.quantity}`;
  return `network-parameter:${b.networkId}:${b.parameterId}:${b.quantity}:${b.quantity==='loss'?JSON.stringify(b.targets):b.neuronId}`;
}
export function parameterEntries(n:Network){return n.layers.flatMap(l=>l.neurons.flatMap(neuron=>[
  {parameter:neuron.bias,label:`bias ${neuronLabel(n,neuron.id)}`},
  ...neuron.weights.map(w=>({parameter:w,label:`weight ${neuronLabel(n,w.from)} → ${neuronLabel(n,neuron.id)}`})),
]));}
/** Numeric/validation paths need no labels or all-parameter allocations. */
export function parameterInNetwork(n:Network,id:string):Parameter|undefined {
  for(const layer of n.layers)for(const neuron of layer.neurons){if(neuron.bias.id===id)return neuron.bias;for(const w of neuron.weights)if(w.id===id)return w;}
}
function parameterLabel(n:Network,id:string):string {
  for(const layer of n.layers)for(const neuron of layer.neurons){if(neuron.bias.id===id)return `bias ${neuronLabel(n,neuron.id)}`;for(const w of neuron.weights)if(w.id===id)return `weight ${neuronLabel(n,w.from)} → ${neuronLabel(n,neuron.id)}`;}
  return 'missing-source';
}
export function bindingExists(n:Network|undefined,b:NetworkBinding):boolean {
  if(n?.id!==b.networkId)return false;
  if(b.parameterId&&!parameterInNetwork(n,b.parameterId))return false;
  if(b.quantity==='loss'){
    const outputs=n.layers.at(-1)!.neurons;
    return outputs.length===b.targets.length&&outputs.every(o=>b.targets.some(t=>t.neuronId===o.id));
  }
  return n.layers.some(l=>l.neurons.some(neuron=>neuron.id===b.neuronId));
}
export function bindingLabel(n:Network,b:NetworkBinding):string {
  const output=b.quantity==='loss'?'MSE':`${b.quantity==='z'?'z · ':''}${neuronLabel(n,b.neuronId)}`;
  const argument=b.parameterId?parameterLabel(n,b.parameterId):'x';
  return `${output}(${argument})`;
}
export function neuronLabel(n:Network,id:string):string{
  const input=n.inputs.findIndex(i=>i.id===id);if(input>=0)return `x${input+1}`;
  for(const [l,layer] of n.layers.entries()){const j=layer.neurons.findIndex(neuron=>neuron.id===id);if(j>=0)return `${l===n.layers.length-1?'y':`h${l+1},`}${j+1}`;}
  return id;
}
/** Compact live equation has explicit local dependencies; independent copies
 * expand these dependencies with the current slice's fixed inputs. */
export function bindingFormula(n:Network,b:NetworkBinding,expanded=false):string{
  if(!bindingExists(n,b))throw Error('missing-source: джерело мережі видалено.');
  if(b.quantity==='loss'&&!expanded)return `(${b.targets.map(t=>`(${neuronLabel(n,t.neuronId)}-(${t.value}))^2`).join('+')})/${b.targets.length}`;
  const literal=(value:number)=>expanded?scalarSource('',value).slice(1):String(value);
  const expressions=new Map<string,string>(n.inputs.map(i=>[i.id,!b.parameterId&&i.id===n.sweepInputId?'x':`(${literal(i.value)})`]));
  for(const layer of n.layers)for(const neuron of layer.neurons){
    let z='';
    for(const w of neuron.weights){const term=`(${w.id===b.parameterId?'x':literal(w.value)})*(${expanded?expressions.get(w.from)!:neuronLabel(n,w.from)})`;
      if(z.length+term.length+2>REAL_LIMITS.maxSourceLength-2)throw Error('Розгорнута копія перевищує чинний source budget.');
      z+=(z?'+':'')+term;
    }
    z+=`+(${neuron.bias.id===b.parameterId?'x':literal(neuron.bias.value)})`;
    const a=layer.activation==='identity'?`(${z})`:`${layer.activation}(${z})`;
    if(z.length>REAL_LIMITS.maxSourceLength-2||a.length>REAL_LIMITS.maxSourceLength-2)throw Error('Розгорнута копія перевищує чинний source budget.');
    if(b.quantity!=='loss'&&neuron.id===b.neuronId)return b.quantity==='z'?z:a;
    expressions.set(neuron.id,a);
  }
  if(b.quantity==='loss'){
    // Keep the raw arithmetic order of the live evaluator. Squaring first
    // can overflow for a finite all-output mean (e.g. (1.5e154)² / 2).
    const terms=b.targets.map(t=>{const r=`((${expressions.get(t.neuronId)!})-(${literal(t.value)}))`;return `((${r}/${b.targets.length})*${r})`;});
    const loss=`(${terms.join('+')})`;
    if(loss.length>REAL_LIMITS.maxSourceLength-2)throw Error('Розгорнута копія перевищує чинний source budget.');
    return loss;
  }
  throw Error('missing-source');
}
