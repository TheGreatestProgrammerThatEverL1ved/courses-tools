export const VIEWPORT_SYMBOLS=Object.freeze(['width','height'] as const);
export type ViewportDimensions=Readonly<{width:number;height:number}>;
export function copyViewportDimensions(value:ViewportDimensions):ViewportDimensions {
 if(!value||Object.keys(value).sort().join(',')!=='height,width'||!VIEWPORT_SYMBOLS.every(k=>Number.isSafeInteger(value[k])&&value[k]>0&&value[k]<=16384))throw new RangeError('Розміри площини мають бути додатними цілими CSS-пікселями в межах renderer.');
 return Object.freeze({width:value.width,height:value.height});
}
