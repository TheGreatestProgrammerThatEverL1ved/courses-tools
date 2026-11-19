import type { Point } from '../sampling/contract.ts';
/** Join only identical endpoints of degree two. Crossings/saddles remain
 * separate, and no interpolation or new edge is introduced. */
export function connectPaths(paths:readonly (readonly Point[])[]):readonly (readonly Point[])[]{
 const ends=new Map<string,number[]>(),key=(p:Point)=>p.join(',');
 paths.forEach((p,i)=>{for(const end of [p[0],p.at(-1)!]){const k=key(end),indices=ends.get(k)??[];indices.push(i);ends.set(k,indices);}});
 const used=new Set<number>(),out:Point[][]=[];
 for(let i=0;i<paths.length;i++){
  if(used.has(i))continue;used.add(i);let path=[...paths[i]];
  for(let side=0;side<2;side++){
   while(true){const end=key(path.at(-1)!),indices=ends.get(end);if(indices?.length!==2)break;
    const next=indices.find(j=>!used.has(j));if(next===undefined)break;used.add(next);
    const p=paths[next],tail=key(p[0])===end?p:[...p].reverse();path.push(...tail.slice(1));
   }
   if(side===0)path.reverse();
  }
  out.push(path);
 }
 return out;
}
