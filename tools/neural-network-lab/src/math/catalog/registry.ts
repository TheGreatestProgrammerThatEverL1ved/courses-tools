/** Shared whitelist for parser, evaluator, dependency resolution and wire AST. */
export const SCALAR_FUNCTIONS = Object.freeze({
  Round:[1,2], Arccot:[1,1], Abs:[1,1], Exp:[1,1], Ln:[1,1], Log:[1,2], Floor:[1,1], Ceil:[1,1], Sign:[1,1],
  Sin:[1,1], Cos:[1,1], Tan:[1,1], Csc:[1,1], Sec:[1,1], Cot:[1,1],
  Arcsin:[1,1], Arccos:[1,1], Arctan:[1,1], Arccsc:[1,1], Arcsec:[1,1],
  Sinh:[1,1], Cosh:[1,1], Tanh:[1,1], Csch:[1,1], Sech:[1,1], Coth:[1,1],
  Arsinh:[1,1], Arcosh:[1,1], Artanh:[1,1], Arcsch:[1,1], Arsech:[1,1], Arcoth:[1,1],
  Factorial:[1,1], Permutation:[2,2], Binomial:[2,2], GCD:[2,1000], LCM:[2,1000], Mod:[2,2],
} as const);
export const SCALAR_NAMES:Readonly<Record<string,keyof typeof SCALAR_FUNCTIONS|'Sqrt'|'Root'>>=Object.freeze({
  sqrt:'Sqrt',root:'Root',round:'Round',arccot:'Arccot',abs:'Abs',exp:'Exp',ln:'Ln',log:'Log',floor:'Floor',ceil:'Ceil',sign:'Sign',
  sin:'Sin',cos:'Cos',tan:'Tan',csc:'Csc',sec:'Sec',cot:'Cot',arcsin:'Arcsin',arccos:'Arccos',arctan:'Arctan',arccsc:'Arccsc',arcsec:'Arcsec',
  sinh:'Sinh',cosh:'Cosh',tanh:'Tanh',csch:'Csch',sech:'Sech',coth:'Coth',arsinh:'Arsinh',arcosh:'Arcosh',artanh:'Artanh',arcsch:'Arcsch',arsech:'Arsech',arcoth:'Arcoth',
  arcsinh:'Arsinh',arccosh:'Arcosh',arctanh:'Artanh',arccsch:'Arcsch',arcsech:'Arsech',arccoth:'Arcoth',
  factorial:'Factorial',nPr:'Permutation',nCr:'Binomial',gcd:'GCD',lcm:'LCM',mod:'Mod',
});
export const isScalarFunction=(name:unknown):name is keyof typeof SCALAR_FUNCTIONS=>typeof name==='string'&&Object.hasOwn(SCALAR_FUNCTIONS,name);
