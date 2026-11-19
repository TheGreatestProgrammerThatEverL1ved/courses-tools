export interface ParameterBounds {readonly min:string;readonly max:string}
export function copyParameterBounds(v:ParameterBounds):ParameterBounds {
 if(!v||typeof v!=='object'||Object.keys(v).sort().join(',')!=='max,min')throw Error('Межі параметра потребують min/max.');
 const min=Object.getOwnPropertyDescriptor(v,'min'),max=Object.getOwnPropertyDescriptor(v,'max');
 if(!min||!max||!('value' in min)||!('value' in max)||![min.value,max.value].every(s=>typeof s==='string'&&s.trim().length>0&&s.length<=1000))throw Error('Межі параметра потребують двох непорожніх виразів до 1000 символів.');
 return Object.freeze({min:min.value as string,max:max.value as string});
}
