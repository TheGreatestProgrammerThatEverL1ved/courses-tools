import type {EvaluatedRow} from './dependencies.ts';
/** Classification of accepted inert ASTs, without parsing or evaluating on UI. */
export function rowsWithShuffle(rows:readonly EvaluatedRow[]):ReadonlySet<string>{
 const output=new Set<string>(),dependents=new Map<string,string[]>(),pending:string[]=[];
 for(const row of rows){
  if(row.presentationHasShuffle)pending.push(row.id);
  const nodes:unknown[]=[row.ast];while(nodes.length){const node=nodes.pop();if(!Array.isArray(node))continue;if(node[0]==='Shuffle'){pending.push(row.id);break;}nodes.push(...node.slice(1));}
  for(const id of [...row.dependencies,...Object.values(row.presentationDependencies??{}).flatMap(ids=>ids??[])]){const list=dependents.get(id)??[];list.push(row.id);dependents.set(id,list);}
 }
 while(pending.length){const id=pending.pop()!;if(output.has(id))continue;output.add(id);pending.push(...dependents.get(id)??[]);}
 return output;
}
