import { ACTIVATIONS } from '../math/activations.ts';
import type { Result, NumericPoint } from '../math/contract.ts';
import { forward } from './forward.ts';
import type { ForwardFrame } from './forward.ts';
import { bindingExists, bindingFormula, parameterEntries } from './bindings.ts';
import type { NetworkBinding } from './bindings.ts';
import type { Network } from './model.ts';
import type { NumericalCurve, SamplingRange, CurveEnclosure } from '../plot/sampling/contract.ts';

export interface NetworkRequest { readonly model?:Network; readonly bindings:readonly {readonly rowId:string; readonly binding:NetworkBinding}[] }
export interface NetworkFrame { readonly networkId:string|null; readonly forward:ForwardFrame|null; readonly formulas:Readonly<Record<string,string>>; readonly points:Readonly<Record<string,NumericPoint>> }
export function computeNetwork(request:NetworkRequest):NetworkFrame{
  const n=request.model,values=n?forward(n):null,formulas=new Map<string,string>(),points=new Map<string,NumericPoint>();
  for(const {rowId,binding} of request.bindings){
    if(!n||!bindingExists(n,binding)){formulas.set(rowId,'missing-source: джерело мережі видалено.');continue;}
    formulas.set(rowId,bindingFormula(n,binding));
    const value=bindingValue(values!,binding);
    if(value.ok)points.set(rowId,{kind:'point',coordinates:[binding.parameterId?parameterEntries(n).find(e=>e.parameter.id===binding.parameterId)!.parameter.value:n.inputs.find(i=>i.id===n.sweepInputId)!.value,value.value]});
  }
  return {networkId:n?.id??null,forward:values,formulas:Object.fromEntries(formulas),points:Object.fromEntries(points)};
}
export function bindingValue(frame:ForwardFrame,b:NetworkBinding):Result<number>{
  if(b.quantity!=='loss')return frame.neurons[b.neuronId]?.[b.quantity]??{ok:false,diagnostic:{code:'domain-error',message:'missing-source'}};
  let mse=0;
  for(const target of b.targets){const value=frame.neurons[target.neuronId]?.a;if(!value?.ok)return value??{ok:false,diagnostic:{code:'domain-error',message:'missing-source'}};
    // Divide before multiplying: r² may overflow while its mean is finite.
    const residual=value.value-target.value;mse+=(residual/b.targets.length)*residual;
  }
  return Number.isFinite(mse)?{ok:true,value:mse}:{ok:false,diagnostic:{code:'nonfinite-result',message:'Переповнення MSE.'}};
}
const unknown:SamplingRange=[-Infinity,Infinity];
const widen=(lo:number,hi:number):SamplingRange=>{
  if(!Number.isFinite(lo)||!Number.isFinite(hi))return unknown;
  if(lo===0&&hi===0)return [0,0];const error=Math.max(Number.MIN_VALUE,Math.max(Math.abs(lo),Math.abs(hi))*Number.EPSILON*8);
  return [lo-error,hi+error];
};
const add=(a:SamplingRange,b:SamplingRange):SamplingRange=>widen(a[0]+b[0],a[1]+b[1]);
const scale=(a:SamplingRange,w:number):SamplingRange=>w===0?[0,0]:w>0?widen(a[0]*w,a[1]*w):widen(a[1]*w,a[0]*w);
const product=(a:SamplingRange,b:SamplingRange):SamplingRange=>{
  if(a[0]===0&&a[1]===0||b[0]===0&&b[1]===0)return [0,0];
  const terms=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return terms.some(Number.isNaN)?unknown:widen(Math.min(...terms),Math.max(...terms));
};
/** Interval value + secant slope propagation through the feed-forward DAG.
 * Used by the same adaptive sampler as ordinary curves; no expanded helpers
 * occupy drawable slots and no source text becomes executable JS. */
export function networkCurve(n:Network,b:NetworkBinding):NumericalCurve{
  const validBinding=bindingExists(n,b);
  return {
    evaluate(x):Result<number>{if(!validBinding)return {ok:false,diagnostic:{code:'domain-error',message:'missing-source'}};return bindingValue(forward(n,b.parameterId?undefined:x,b.parameterId?{id:b.parameterId,value:x}:undefined),b);},
    enclose(xMin,xMax):CurveEnclosure{
      const values=new Map<string,{range:SamplingRange;slope:SamplingRange;valid:boolean}>();
      for(const input of n.inputs)values.set(input.id,!b.parameterId&&input.id===n.sweepInputId?{range:[xMin,xMax],slope:[1,1],valid:true}:{range:[input.value,input.value],slope:[0,0],valid:true});
      for(const layer of n.layers)for(const neuron of layer.neurons){
        let range:SamplingRange=[0,0],slope:SamplingRange=[0,0],valid=true;
        for(const w of neuron.weights){const prev=values.get(w.from)!;valid=valid&&prev.valid;if(w.id===b.parameterId){range=add(range,product(prev.range,[xMin,xMax]));slope=add(slope,add(prev.range,product(prev.slope,[xMin,xMax])));}else{range=add(range,scale(prev.range,w.value));slope=add(slope,scale(prev.slope,w.value));}}
        range=add(range,neuron.bias.id===b.parameterId?[xMin,xMax]:[neuron.bias.value,neuron.bias.value]);
        if(neuron.bias.id===b.parameterId)slope=add(slope,[1,1]);
        if(!range.every(Number.isFinite))valid=false;
        if(neuron.id===b.neuronId&&b.quantity==='z')return {range,slope,domain:valid?'valid':'uncertain'};
        if(layer.activation==='relu'){
          slope=product(slope,range[1]<=0?[0,0]:range[0]>=0?[1,1]:[0,1]);range=[Math.max(0,range[0]),Math.max(0,range[1])];
        }else if(layer.activation==='sigmoid'){
          const sigmoid=ACTIVATIONS.sigmoid.evaluate;
          const derivative=(z:number)=>{const tail=Math.exp(-Math.abs(z));return tail/((1+tail)*(1+tail));};
          const low=Math.min(derivative(range[0]),derivative(range[1])),high=range[0]<=0&&range[1]>=0?0.25:Math.max(derivative(range[0]),derivative(range[1]));
          slope=product(slope,widen(low,high));range=widen(sigmoid(range[0]),sigmoid(range[1]));
        }
        if(b.quantity!=='loss'&&neuron.id===b.neuronId)return {range,slope,domain:valid?'valid':'uncertain'};
        values.set(neuron.id,{range,slope,valid});
      }
      if(b.quantity==='loss'){
        let range:SamplingRange=[0,0],slope:SamplingRange=[0,0],valid=true;
        for(const t of b.targets){const value=values.get(t.neuronId);if(!value)return {range:unknown,slope:unknown,domain:'uncertain'};
          valid=valid&&value.valid;const residual=add(value.range,[-t.value,-t.value]);
          const squareMean=(r:number)=>(r/b.targets.length)*r;
          const ends=residual.map(squareMean);
          const squared:SamplingRange=residual[0]<=0&&residual[1]>=0?[0,Math.max(...ends)]:[Math.min(...ends),Math.max(...ends)];
          range=add(range,widen(...squared));slope=add(slope,product(scale(residual,2/b.targets.length),value.slope));
        }
        return {range,slope,domain:valid&&range.every(Number.isFinite)?'valid':'uncertain'};
      }
      return {range:unknown,slope:unknown,domain:'uncertain'};
    },
  };
}
