/** Lower mode-dependent functions once, before dependency expansion/sampling.
 * Hyperbolic functions always take dimensionless arguments. */
export function lowerAngleMode(ast:unknown,mode:'radians'|'degrees'):unknown {
  if(!Array.isArray(ast))return ast;
  const [op,...args]=ast,children=args.map(a=>lowerAngleMode(a,mode));
  if(mode==='degrees'){
    if(['Sin','Cos','Tan','Csc','Sec','Cot'].includes(op))return [op,['Multiply',children[0],['Divide','Pi',180]]];
    if(['Arcsin','Arccos','Arctan','Arccsc','Arcsec','Arccot'].includes(op))return ['Multiply',[op,...children],['Divide',180,'Pi']];
  }
  return [op,...children];
}
