import type {RealAst} from './contract.ts';
/** Remove boolean grouping and push negation to primitive boundaries, keeping
 * strict/inclusive complements and the semantics of chained comparisons. */
export function regionCondition(ast:RealAst,negated=false):RealAst{
 if(!Array.isArray(ast))return negated?['Not',ast]:ast;
 const [op,...args]=ast;
 if(op==='Delimiter')return regionCondition(args[0],negated);
 if(op==='Not')return regionCondition(args[0],!negated);
 if(op==='And'||op==='Or')return [negated?op==='And'?'Or':'And':op,...args.map(a=>regionCondition(a,negated))];
 if(['Less','LessEqual','Greater','GreaterEqual'].includes(op)){
  if(args.length>2)return regionCondition(['And',...args.slice(1).map((b,i)=>[op,args[i],b] as RealAst)],negated);
  const inverse:Record<string,string>={Less:'GreaterEqual',LessEqual:'Greater',Greater:'LessEqual',GreaterEqual:'Less'};
  return [negated?inverse[op]:op,...args];
 }
 return negated?['Not',ast]:ast;
}
export function isRegionCondition(ast:unknown):boolean{const value=regionCondition(ast as RealAst);return Array.isArray(value)&&['Less','LessEqual','Greater','GreaterEqual','And','Or'].includes(value[0]);}
