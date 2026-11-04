import { ACTIVATIONS } from '../math/activations.ts';
import type { Result, NumericPoint } from '../math/contract.ts';
import { forward } from './forward.ts';
import type { ForwardFrame } from './forward.ts';
import { bindingExists, bindingFormula } from './bindings.ts';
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
    const value=values!.neurons[binding.neuronId][binding.quantity];
    if(value.ok)points.set(rowId,{kind:'point',coordinates:[n.inputs.find(i=>i.id===n.sweepInputId)!.value,value.value]});
  }
  return {networkId:n?.id??null,forward:values,formulas:Object.fromEntries(formulas),points:Object.fromEntries(points)};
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
  return {
    evaluate(x):Result<number>{const value=forward(n,x).neurons[b.neuronId]?.[b.quantity];return value??{ok:false,diagnostic:{code:'domain-error',message:'missing-source'}};},
    enclose(xMin,xMax):CurveEnclosure{
      const values=new Map<string,{range:SamplingRange;slope:SamplingRange;valid:boolean}>();
      for(const input of n.inputs)values.set(input.id,input.id===n.sweepInputId?{range:[xMin,xMax],slope:[1,1],valid:true}:{range:[input.value,input.value],slope:[0,0],valid:true});
      for(const layer of n.layers)for(const neuron of layer.neurons){
        let range:SamplingRange=[0,0],slope:SamplingRange=[0,0],valid=true;
        for(const w of neuron.weights){const prev=values.get(w.from)!;valid=valid&&prev.valid;range=add(range,scale(prev.range,w.value));slope=add(slope,scale(prev.slope,w.value));}
        range=add(range,[neuron.bias.value,neuron.bias.value]);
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
        if(neuron.id===b.neuronId)return {range,slope,domain:valid?'valid':'uncertain'};
        values.set(neuron.id,{range,slope,valid});
      }
      return {range:unknown,slope:unknown,domain:'uncertain'};
    },
  };
}
