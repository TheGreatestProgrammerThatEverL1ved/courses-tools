import {deeplyFrozenData} from '../state/immutable-data.ts';
import { createUuid } from '../ids.ts';
import { isActivationName } from '../math/activations.ts';
import type { ActivationName } from '../math/activations.ts';
import { copySlider } from '../state/items.ts';
import type { SliderSettings } from '../state/items.ts';

export interface Parameter { readonly id:string; readonly value:number; readonly slider:SliderSettings }
export interface NetworkInput extends Parameter {}
export interface Weight extends Parameter { readonly from:string }
export interface Neuron { readonly id:string; readonly bias:Parameter; readonly weights:readonly Weight[] }
export interface Layer { readonly id:string; readonly activation:ActivationName; readonly neurons:readonly Neuron[] }
export interface Network { readonly id:string; readonly inputs:readonly NetworkInput[]; readonly layers:readonly Layer[]; readonly sweepInputId:string }
const id=()=>createUuid();
const parameter=(value:number):Parameter=>({id:id(),value,slider:{min:-10,max:10,step:0.1}});
// Only copies created and deeply frozen here are trusted. Externally frozen
// objects still cross the full validator; viewport/history can reuse ours.
const ownedNetworks=new WeakSet<Network>();
export const isOwnedNetwork=(value:unknown):value is Network=>typeof value==='object'&&value!==null&&ownedNetworks.has(value as Network);
// Internal work guard, not a settled O-04 performance guarantee.
export const NETWORK_LIMITS=Object.freeze({maxInputs:32,maxLayers:12,maxNeurons:64,maxParameters:20_000});
export function validateShape(inputs:number,hidden:readonly number[],outputs:number){
  if(!Number.isSafeInteger(inputs)||inputs<1||inputs>NETWORK_LIMITS.maxInputs||!Array.isArray(hidden)||hidden.length>NETWORK_LIMITS.maxLayers-1
    ||[...hidden,outputs].some(n=>!Number.isSafeInteger(n)||n<1||n>NETWORK_LIMITS.maxNeurons))throw Error('Архітектура: 1–32 входи, 0–11 прихованих шарів, 1–64 нейрони в шарі.');
  const sizes=[inputs,...hidden,outputs];if(sizes.slice(1).reduce((sum,n,i)=>sum+n*(sizes[i]+1),0)>NETWORK_LIMITS.maxParameters)throw Error('Архітектура перевищує запобіжник 20 000 параметрів.');
}
export function createNetwork(inputs=1,hidden:readonly number[]=[2],outputs=1):Network {
  const empty={id:id(),inputs:[],layers:[],sweepInputId:''};return resizeNetwork(empty,inputs,hidden,outputs);
}
/** Retain inputs, hidden layer prefix and the output layer independently.
 * Resize within a layer retains the neuron prefix. Edges survive only when both
 * endpoints remain adjacent; removed IDs are never recycled (also after undo). */
export function resizeNetwork(network:Network,inputs:number,hidden:readonly number[],outputs:number):Network {
  validateShape(inputs,hidden,outputs);
  const nextInputs=Array.from({length:inputs},(_,i)=>network.inputs[i]??parameter(0));
  let previous:readonly {id:string}[]=nextInputs;
  const oldHidden=network.layers.slice(0,-1),oldOutput=network.layers.at(-1);
  const layers=[...hidden,outputs].map((size,index)=>{
    const old=index===hidden.length?oldOutput:oldHidden[index];
    const neurons=Array.from({length:size},(_,j)=>{
      const prior=old?.neurons[j];return {id:prior?.id??id(),bias:prior?.bias??parameter(0),
        weights:previous.map(input=>prior?.weights.find(w=>w.from===input.id)??{...parameter(1),from:input.id})};
    });previous=neurons;
    return {id:old?.id??id(),activation:old?.activation??(index===hidden.length?'identity':'sigmoid'),neurons};
  });
  return copyNetwork({id:network.id,inputs:nextInputs,layers,sweepInputId:nextInputs.some(i=>i.id===network.sweepInputId)?network.sweepInputId:nextInputs[0].id});
}
export function parameters(network:Network):readonly Parameter[]{return [...network.inputs,...network.layers.flatMap(l=>l.neurons.flatMap(n=>[n.bias,...n.weights]))];}
export function hasNetworkEntity(network:Network,id:string):boolean{return network.id===id||network.inputs.some(i=>i.id===id)||network.layers.some(l=>l.id===id||l.neurons.some(n=>n.id===id||n.bias.id===id||n.weights.some(w=>w.id===id)));}
export function setNetworkValue(network:Network,id:string,value:number):Network{
  if(!Number.isFinite(value)||!parameters(network).some(p=>p.id===id))throw Error('Потрібний чинний параметр і скінченне число.');
  const update=<T extends Parameter>(p:T):T=>p.id===id?{...p,value}:p;
  return copyNetwork({...network,inputs:network.inputs.map(update),layers:network.layers.map(l=>({...l,neurons:l.neurons.map(n=>({...n,bias:update(n.bias),weights:n.weights.map(update)}))}))});
}
export function setNetworkSlider(network:Network,id:string,slider:SliderSettings):Network{
  copySlider(slider);if(!parameters(network).some(p=>p.id===id))throw Error('Параметр відсутній.');
  const update=<T extends Parameter>(p:T):T=>p.id===id?{...p,slider}:p;
  return copyNetwork({...network,inputs:network.inputs.map(update),layers:network.layers.map(l=>({...l,neurons:l.neurons.map(n=>({...n,bias:update(n.bias),weights:n.weights.map(update)}))}))});
}
export function copyNetwork(n:Network):Network{
  if(ownedNetworks.has(n))return n;
  validateShape(n.inputs.length,n.layers.slice(0,-1).map(l=>l.neurons.length),n.layers.at(-1)?.neurons.length??0);
  const ids=new Set<string>();const unique=(id:string)=>{if(typeof id!=='string'||!id.length||id.length>128||ids.has(id))throw Error('Неунікальний ID мережі.');ids.add(id);};
  const param=<T extends Parameter>(p:T):T=>{const result=Object.freeze({...p,slider:copySlider(p.slider)});unique(result.id);if(!Number.isFinite(result.value))throw Error('Параметр має бути скінченним.');return result;};
  const networkId=n.id;unique(networkId);const inputs=Array.from(n.inputs,param);let previous=inputs.map(i=>i.id);
  const layers=Array.from(n.layers,l=>{const layerId=l.id;unique(layerId);const activation=l.activation;if(!isActivationName(activation))throw Error('Невідома активація.');
    const neurons=Array.from(l.neurons,neuron=>{const neuronId=neuron.id;unique(neuronId);const bias=param(neuron.bias);
      if(neuron.weights.length!==previous.length)throw Error('Некоректні зв’язки сусідніх шарів.');
      const weights=Array.from(neuron.weights,(w,i)=>{const result=param(w);if(result.from!==previous[i])throw Error('Некоректні зв’язки сусідніх шарів.');return result;});
      return Object.freeze({id:neuronId,bias,weights:Object.freeze(weights)});
    });previous=neurons.map(neuron=>neuron.id);return Object.freeze({id:layerId,activation,neurons:Object.freeze(neurons)});
  });
  validateShape(inputs.length,layers.slice(0,-1).map(l=>l.neurons.length),layers.at(-1)?.neurons.length??0);
  const sweepInputId=n.sweepInputId;if(!inputs.some(i=>i.id===sweepInputId))throw Error('Змінний вхід відсутній.');
  const result=Object.freeze({id:networkId,inputs:Object.freeze(inputs),layers:Object.freeze(layers),sweepInputId});
  if(deeplyFrozenData(result))ownedNetworks.add(result);return result;
}
export function isNetwork(value:unknown):value is Network {try{copyNetwork(value as Network);return true;}catch{return false;}}
