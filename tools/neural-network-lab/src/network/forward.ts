import { ACTIVATIONS } from '../math/activations.ts';
import type { Network } from './model.ts';
import type { Result } from '../math/contract.ts';
export interface NeuronValue { readonly z:Result<number>; readonly a:Result<number> }
export interface ForwardFrame { readonly inputs:Readonly<Record<string,number>>; readonly neurons:Readonly<Record<string,NeuronValue>> }
const invalid=():Result<number>=>({ok:false,diagnostic:{code:'nonfinite-result',message:'Переповнення або недоступний вхід нейрона.'}});
export function forward(network:Network,sweep?:number,parameter?:Readonly<{id:string;value:number}>):ForwardFrame{
  const inputs=Object.fromEntries(network.inputs.map(i=>[i.id,i.id===network.sweepInputId&&sweep!==undefined?sweep:i.value]));
  const values=new Map<string,Result<number>>(Object.entries(inputs).map(([id,value])=>[id,Number.isFinite(value)?{ok:true,value}:invalid()]));
  const neurons=new Map<string,NeuronValue>();
  for(const layer of network.layers)for(const neuron of layer.neurons){
    let sum=0,valid=true;
    for(const weight of neuron.weights){const input=values.get(weight.from);if(!input?.ok){valid=false;break;}const product=(weight.id===parameter?.id?parameter.value:weight.value)*input.value;sum+=product;if(!Number.isFinite(product)||!Number.isFinite(sum)){valid=false;break;}}
    sum+=neuron.bias.id===parameter?.id?parameter.value:neuron.bias.value;
    const z:Result<number>=valid&&Number.isFinite(sum)?{ok:true,value:sum}:invalid();
    const output=z.ok?ACTIVATIONS[layer.activation].evaluate(z.value):NaN;
    const a:Result<number>=z.ok&&Number.isFinite(output)?{ok:true,value:output}:invalid();
    neurons.set(neuron.id,{z,a});values.set(neuron.id,a);
  }
  return {inputs,neurons:Object.fromEntries(neurons)};
}
