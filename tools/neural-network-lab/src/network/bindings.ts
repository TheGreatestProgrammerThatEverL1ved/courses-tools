import { scalarSource } from '../calculator/scalar-literal.ts';
import type { Network } from './model.ts';
import { REAL_LIMITS } from '../math/contract.ts';
export interface NetworkBinding { readonly networkId:string; readonly neuronId:string; readonly quantity:'z'|'a' }
export const bindingSource=(b:NetworkBinding)=>`network:${b.networkId}:${b.neuronId}:${b.quantity}`;
export function bindingExists(n:Network|undefined,b:NetworkBinding):boolean{return n?.id===b.networkId&&n.layers.some(l=>l.neurons.some(neuron=>neuron.id===b.neuronId));}
export function neuronLabel(n:Network,id:string):string{
  const input=n.inputs.findIndex(i=>i.id===id);if(input>=0)return `x${input+1}`;
  for(const [l,layer] of n.layers.entries()){const j=layer.neurons.findIndex(neuron=>neuron.id===id);if(j>=0)return `${l===n.layers.length-1?'y':`h${l+1},`}${j+1}`;}
  return id;
}
/** Compact live equation has explicit local dependencies; independent copies
 * expand these dependencies with the current slice's fixed inputs. */
export function bindingFormula(n:Network,b:NetworkBinding,expanded=false):string{
  if(!bindingExists(n,b))throw Error('missing-source: джерело мережі видалено.');
  const literal=(value:number)=>expanded?scalarSource('',value).slice(1):String(value);
  const expressions=new Map<string,string>(n.inputs.map(i=>[i.id,i.id===n.sweepInputId?'x':`(${literal(i.value)})`]));
  for(const layer of n.layers)for(const neuron of layer.neurons){
    let z='';
    for(const w of neuron.weights){const term=`(${literal(w.value)})*(${expanded?expressions.get(w.from)!:neuronLabel(n,w.from)})`;
      if(z.length+term.length+2>REAL_LIMITS.maxSourceLength-2)throw Error('Розгорнута копія перевищує чинний source budget.');
      z+=(z?'+':'')+term;
    }
    z+=`+(${literal(neuron.bias.value)})`;
    const a=layer.activation==='identity'?`(${z})`:`${layer.activation}(${z})`;
    if(z.length>REAL_LIMITS.maxSourceLength-2||a.length>REAL_LIMITS.maxSourceLength-2)throw Error('Розгорнута копія перевищує чинний source budget.');
    if(neuron.id===b.neuronId)return b.quantity==='z'?z:a;
    expressions.set(neuron.id,a);
  }
  throw Error('missing-source');
}
