import type {Network} from './model.ts';
import type {NetworkBinding} from './bindings.ts';
import type {Result} from '../math/contract.ts';
import {ACTIVATIONS} from '../math/activations.ts';
const invalid=():Result<number>=>({ok:false,diagnostic:{code:'nonfinite-result',message:'Переповнення або недоступний вхід нейрона.'}});
/** Worker-local numeric plan. Immutable coefficients and private scratch arrays
 * remove per-point Maps/Result objects without changing operation order or the
 * intermediate finite checks of forward(). Never mutates the model. */
export function compileNetworkCurve(n:Network,b:NetworkBinding){
 const nodes=n.layers.flatMap(l=>l.neurons.map(neuron=>({neuron,activation:ACTIVATIONS[l.activation].evaluate}))),ids=new Map([...n.inputs.map(i=>i.id),...nodes.map(({neuron})=>neuron.id)].map((id,i)=>[id,i]));
 const values=new Float64Array(ids.size),zValues=new Float64Array(ids.size),inputs=Float64Array.from(n.inputs.map(i=>i.value)),sweep=ids.get(n.sweepInputId)!;
 const plan=nodes.map(({neuron,activation})=>({index:ids.get(neuron.id)!,bias:neuron.bias.value,variableBias:neuron.bias.id===b.parameterId,activation,
  sources:Int32Array.from(neuron.weights.map(w=>ids.get(w.from)!)),weights:Float64Array.from(neuron.weights.map(w=>w.value)),variableWeight:neuron.weights.findIndex(w=>w.id===b.parameterId)}));
 const target=b.quantity==='loss'?undefined:ids.get(b.neuronId)!;
 const targets=b.quantity==='loss'?b.targets.map(t=>({index:ids.get(t.neuronId)!,value:t.value})):[];
 return (x:number):Result<number>=>{
  values.set(inputs);if(!b.parameterId)values[sweep]=x;
  for(const node of plan){let sum=0,valid=true;
   for(let j=0;j<node.weights.length;j++){const input=values[node.sources[j]];if(!Number.isFinite(input)){valid=false;break;}const product=(j===node.variableWeight?x:node.weights[j])*input;sum+=product;if(!Number.isFinite(product)||!Number.isFinite(sum)){valid=false;break;}}
   sum+=node.variableBias?x:node.bias;const z=valid&&Number.isFinite(sum)?sum:NaN;zValues[node.index]=z;const a=Number.isFinite(z)?node.activation(z):NaN;values[node.index]=Number.isFinite(a)?a:NaN;
  }
  if(b.quantity!=='loss'){const value=b.quantity==='z'?zValues[target!]:values[target!];return Number.isFinite(value)?{ok:true,value}:invalid();}
  let mse=0;for(const t of targets){const a=values[t.index];if(!Number.isFinite(a))return invalid();const r=a-t.value;mse+=(r/targets.length)*r;}
  return Number.isFinite(mse)?{ok:true,value:mse}:{ok:false,diagnostic:{code:'nonfinite-result',message:'Переповнення MSE.'}};
 };
}
