import type {RealAst} from '../contract.ts';
/** Runtime traces use x as the shared continuous probe. Preserve a surviving
 * comprehension's lexical x binder when projecting that probe onto native t. */
export function parameterizeX(ast:RealAst):RealAst{
 const walk=(node:RealAst,bound=false):RealAst=>{
  if(typeof node==='string')return node==='x'&&!bound?'t':node;
  if(!Array.isArray(node))return node;
  if(node[0]==='For'||node[0]==='KeyedFor'){
   const offset=node[0]==='KeyedFor'?1:0;let local=bound;
   const bindings=(node as readonly RealAst[]).slice(offset+2).map(binding=>{const b=binding as readonly RealAst[],source=walk(b[2],local);if(b[1]==='x')local=true;return [b[0],b[1],source] as RealAst;});
   return [node[0],...(offset?[node[1]]:[]),walk(node[offset+1],local),...bindings];
  }
  return [node[0],...(node as readonly RealAst[]).slice(1).map(child=>walk(child,bound))];
 };
 return walk(ast);
}
