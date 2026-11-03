import { copyNetwork, createNetwork } from './model.ts';
import type { Network, Parameter } from './model.ts';
export interface RandomSpec { readonly distribution:'uniform'|'normal'; readonly scale:number; readonly offset:number }
export interface RandomSettings { readonly weights:RandomSpec; readonly biases:RandomSpec }
export const defaultRandomSettings:RandomSettings={weights:{distribution:'uniform',scale:1,offset:0},biases:{distribution:'uniform',scale:1,offset:0}};
export function randomize(network:Network,settings:RandomSettings,random:()=>number=Math.random):Network{
  for(const spec of [settings.weights,settings.biases])if(!['uniform','normal'].includes(spec.distribution)||!Number.isFinite(spec.scale)||spec.scale<0||!Number.isFinite(spec.offset))throw Error('Розподіл потребує скінченних scale ≥ 0 та offset.');
  const draw=()=>{const value=random();if(!(value>=0&&value<1))throw Error('Некоректне випадкове джерело.');return value;};
  const update=<T extends Parameter>(p:T,spec:RandomSpec):T=>{
    const sample=spec.distribution==='uniform'?2*draw()-1:Math.sqrt(-2*Math.log(1-draw()))*Math.cos(2*Math.PI*draw());
    const value=spec.offset+spec.scale*sample;if(!Number.isFinite(value))throw Error('Переповнення рандомізації.');return {...p,value};
  };
  return copyNetwork({...network,layers:network.layers.map(l=>({...l,neurons:l.neurons.map(n=>({...n,bias:update(n.bias,settings.biases),weights:n.weights.map(w=>update(w,settings.weights))}))}))});
}
export function teachingNetwork():Network{
  const n=createNetwork();return copyNetwork({...n,layers:n.layers.map((l,index)=>({...l,neurons:l.neurons.map((neuron,j)=>({...neuron,
    bias:{...neuron.bias,value:index===0?(j===0?-5:-15):0},weights:neuron.weights.map((w,i)=>({...w,value:index===0?5:i===0?1:-1}))}))}))});
}
