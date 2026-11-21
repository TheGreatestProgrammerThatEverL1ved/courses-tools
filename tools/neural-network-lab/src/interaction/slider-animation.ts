import type { SliderSettings } from '../state/items.ts';
import type { SliderAnimation } from './model.ts';

export function animationStep(value:number,bounds:SliderSettings,mode:SliderAnimation['mode'],direction:1|-1){
  const {min,max,step}=bounds;
  if(value<min||value>max)return {value:Math.min(max,Math.max(min,value)),direction,finished:false};
  if(value===max&&direction===1){
    if(mode==='once')return {value,direction,finished:true};
    if(mode==='loop')return {value:min,direction,finished:false};
    direction=-1;
  }
  if(value===min&&direction===-1)direction=1;
  const next=Math.min(max,Math.max(min,value+step*direction));
  if(next===value)throw Error('Крок анімації не змінює число у цих межах.');
  return {value:next,direction,finished:mode==='once'&&next===max};
}
