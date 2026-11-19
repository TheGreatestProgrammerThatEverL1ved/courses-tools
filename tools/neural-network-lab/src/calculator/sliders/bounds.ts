/** Authored expressions are portable state; resolved numbers are Worker output. */
export interface SliderBounds { readonly min:string; readonly max:string; readonly step:string }
export interface ResolvedSliderBounds { readonly min:number; readonly max:number; readonly step:number }
export const SLIDER_BOUND_KEYS = ['min','max','step'] as const;
export function copySliderBounds(value:SliderBounds):SliderBounds {
  if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).length!==3)throw Error('Межі слайдера потребують min/max/step.');
  const result={} as Record<typeof SLIDER_BOUND_KEYS[number],string>;
  for(const key of SLIDER_BOUND_KEYS){
    const d=Object.getOwnPropertyDescriptor(value,key);
    if(!d||!('value' in d)||typeof d.value!=='string'||!d.value.trim()||d.value.length>1000)throw Error('Кожна межа та крок потребує непорожнього виразу до 1000 символів.');
    result[key]=d.value;
  }
  return Object.freeze(result);
}
export function copyResolvedSliderBounds(value:ResolvedSliderBounds):ResolvedSliderBounds {
  const {min,max,step}=value;
  if(![min,max,step].every(Number.isFinite)||!(min<max)||!(step>0)||!Number.isFinite(max-min)||step>max-min)throw Error('Слайдер потребує скінченних min < max і додатного step у межах діапазону.');
  return Object.freeze({min,max,step});
}
export const sliderBoundsLength=(value:SliderBounds|undefined)=>value?value.min.length+value.max.length+value.step.length:0;
