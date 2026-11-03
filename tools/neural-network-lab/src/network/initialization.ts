export interface RandomSpec { readonly distribution:'uniform'|'normal'; readonly scale:number; readonly offset:number }
export interface RandomSettings { readonly weights:RandomSpec; readonly biases:RandomSpec }
export const defaultRandomSettings:RandomSettings=Object.freeze({weights:Object.freeze({distribution:'uniform',scale:1,offset:0}),biases:Object.freeze({distribution:'uniform',scale:1,offset:0})});
export function copyRandomSettings(settings:RandomSettings):RandomSettings {
  const copy=(spec:RandomSpec):RandomSpec=>{
    if(!spec||!['uniform','normal'].includes(spec.distribution)||!Number.isFinite(spec.scale)||spec.scale<0||!Number.isFinite(spec.offset))throw Error('Ініціалізація потребує distribution, скінченних scale ≥ 0 та offset.');
    return Object.freeze({distribution:spec.distribution,scale:spec.scale,offset:spec.offset});
  };
  return Object.freeze({weights:copy(settings.weights),biases:copy(settings.biases)});
}
