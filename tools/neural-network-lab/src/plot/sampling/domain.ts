import {isCollectionOperator} from '../../math/collections-operators.ts';
import { scalarEnclosure } from './scalar-enclosure.ts';
import {isScalarFunction} from '../../math/catalog/registry.ts';
import { REAL_CONSTANTS } from '../../math/contract.ts';
import type { Limits, RealAst } from '../../math/contract.ts';
import { createExponentProof } from '../../math/exact-exponent.ts';
import { createRealRuntime } from '../../math/runtime.ts';
import { symbolsIn } from '../../math/engine-adapter.ts';
import type { DomainAnalysis, DomainInterval, DomainPiece, NumericalCurve, PlotViewport, RawCurveEnclosure, SamplingRange } from './contract.ts';
import { ACTIVATIONS } from '../../math/activations.ts';
import {closedDistribution,distributionRange,isDiscrete,literalDistribution} from './distribution.ts';
import type {Distribution} from '../../math/analysis/distributions/index.ts';

type Range = SamplingRange;
type Enclosure = RawCurveEnclosure;
// Лише тотожне x, без алгебраїчного спрощення чи пошуку коренів.
interface NodeEnclosure extends Enclosure { readonly parameter?: boolean }
const unknown: Range = [-Infinity, Infinity];
const containsZero = ([lo, hi]: Range) => lo <= 0 && hi >= 0;
// Widened Float64 estimates, not certified interval arithmetic or f(x).
// Widen finite arithmetic bounds to avoid treating a rounded zero as a proof.
const widen = (lo: number, hi: number): Range => Number.isFinite(lo) && Number.isFinite(hi)
  ? [lo - Math.max(Number.MIN_VALUE, Math.abs(lo) * Number.EPSILON * 8), hi + Math.max(Number.MIN_VALUE, Math.abs(hi) * Number.EPSILON * 8)] : unknown;
const product = (a: Range, b: Range): Range => {
  const values = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
  return values.some(Number.isNaN) ? unknown : widen(Math.min(...values), Math.max(...values));
};
const add = (a: Range, b: Range): Range => widen(a[0] + b[0], a[1] + b[1]);
const negate = (a: Range): Range => [-a[1], -a[0]];
const reciprocal = (a: Range): Range => containsZero(a) ? unknown : widen(1 / a[1], 1 / a[0]);

// For a fixed real power on an already checked domain, derivative extrema
// occur at endpoints or zero. Singular derivatives retain unknown bounds.
function powerSlope(a: Range, n: number, power: (x: number) => number): Range {
  if (n === 0) return [0, 0];
  // Float64 n may round to 1 while the exact exponent still selects the
  // positive |x| branch on negative x; retain the proven power's sign.
  if (n === 1) {
    const negative = a[0] < 0 ? -power(-1) : 1;
    return a[1] <= 0 ? [negative, negative] : [Math.min(negative, 1), 1];
  }
  if (n < 1 && containsZero(a)) return unknown;
  const derivative = (x: number) => x === 0 ? 0 : n * power(x) / x;
  const ends = [derivative(a[0]), derivative(a[1])];
  if (containsZero(a)) ends.push(0);
  return widen(Math.min(...ends), Math.max(...ends));
}

/** Conservative raw-AST domain enclosure, not an alternate scalar evaluator.
 * Every authored child participates, including WithArguments and cancelled
 * factors. Unsupported bounds stay uncertain and cannot certify a bridge.
 */
export function createDomainAnalysis(ast: RealAst, check: (work?: 'enclosure') => void, limits: Limits, bindings:Readonly<Record<string,SamplingRange>>={},parameterSymbol='x',complexMode?:true): DomainAnalysis {
  let runtime: ReturnType<typeof createRealRuntime> | undefined;
  const localLowerings=new Map<RealAst,RealAst|undefined>();
  const distributions=new Map<RealAst,Distribution|undefined>();
  let usesCollections=false;const pending=[ast];while(pending.length){const node=pending.pop()!;if(Array.isArray(node)){if(isCollectionOperator(node[0])){usesCollections=true;break;}pending.push(...(node as readonly RealAst[]).slice(1));}}
  const constantExpression=(node:RealAst)=>({source:'',rawAst:node,symbols:[],...(complexMode?{complexMode}:{})});
  const typedConstants=new Map<RealAst,NodeEnclosure>();
  const numericExponents = new Map<RealAst, Enclosure | undefined>();
  // A constant exponent must use the same operation order/rounding and raw
  // domain gates as point evaluation. Cache E2.3's result, never the exact p/q
  // or a second arithmetic implementation. WithArguments is evaluated too.
  const numericExponent = (node: RealAst): Enclosure | undefined => {
    if(typeof node==='number')return {range:[node,node],slope:[0,0],domain:'valid'};
    if(!Array.isArray(node)&&node&&typeof node==='object'){const n=Number((node as {num:string}).num);if(Number.isFinite(n))return {range:[n,n],slope:[0,0],domain:'valid'};}
    if (numericExponents.has(node)) return numericExponents.get(node);
    let enclosed: Enclosure | undefined;
    if (symbolsIn(node).length === 0) {
      check();
      runtime ??= createRealRuntime();
      const result = runtime.evaluate(constantExpression(node), {}, limits);
      check();
      enclosed = result.ok ? { range: [result.value, result.value], slope: [0, 0], domain: 'valid' }
        : { range: unknown, slope: unknown, domain: result.diagnostic.code === 'domain-error' ? 'invalid' : 'uncertain' };
    }
    numericExponents.set(node, enclosed); return enclosed;
  };
  const exponents = new Map<RealAst, { value: number; oddDenominator: boolean; oddNumerator: boolean } | undefined>();
  const constantExponent = (node: RealAst) => {
    if (exponents.has(node)) return exponents.get(node);
    let exponent;
    if (symbolsIn(node).length === 0) {
      check();
      try {
        const proof = createExponentProof(limits, performance.now() + limits.maxTimeMs);
        const rational = proof.get(node, new Map());
        if (rational && (rational.numerator < 0n ? -rational.numerator : rational.numerator)
          <= rational.denominator * BigInt(limits.maxAbsExponent)) exponent = { value: proof.toFloat64(rational), oddDenominator: rational.denominator % 2n !== 0n,
          oddNumerator: rational.numerator % 2n !== 0n };
      } catch { /* Unproved/budget-limited bounds stay uncertain; actual points retain typed diagnostics. */ }
      check();
    }
    exponents.set(node, exponent); return exponent;
  };
  const inspect = (interval: DomainInterval) => {
    const { xMin, xMax, xMinClosed, xMaxClosed } = interval;
    if (![xMin, xMax].every(Number.isFinite) || xMin > xMax
      || typeof xMinClosed !== 'boolean' || typeof xMaxClosed !== 'boolean'
      || (xMin === xMax && (!xMinClosed || !xMaxClosed))) throw new RangeError('Некоректний domain-інтервал.');
    // Caller can meter every actual AST pass, including partition's parts.
    check('enclosure');
    let zeroBoundary = false;
    let restrictedY:NodeEnclosure|undefined;
    function truth(node:RealAst):boolean|undefined {
      check();if(node==='True')return true;if(node==='False')return false;
      if(!Array.isArray(node))return;
      const [op,...args]=node;
      if(op==='Not'){const t=truth(args[0]);return t===undefined?undefined:!t;}
      if(op==='And'||op==='Or'){
        let uncertain=false;
        for(const arg of args){const t=truth(arg);if(op==='And'&&t===false)return false;if(op==='Or'&&t===true)return true;if(t===undefined)uncertain=true;}
        return uncertain?undefined:op==='And';
      }
      const children=args.map(walk);if(children.some(c=>c.domain!=='valid'))return;
      let uncertain=false;
      for(let i=1;i<children.length;i++){
        const a=children[i-1].range,b=children[i].range;
        // Only the unchanged parameter carries endpoint openness. Arithmetic
        // enclosures are widened and cannot inherit this exact boundary fact.
        const left=children[i-1],right=children[i],openLess=(a[1]===b[0])&&
          (left.parameter&&!xMaxClosed||right.parameter&&!xMinClosed),
          openGreater=(a[0]===b[1])&&(left.parameter&&!xMinClosed||right.parameter&&!xMaxClosed);
        const t=op==='Less'?a[1]<b[0]||openLess?true:a[0]>=b[1]?false:undefined
          :op==='LessEqual'?a[1]<=b[0]?true:a[0]>b[1]||openGreater?false:undefined
          :op==='Greater'?a[0]>b[1]||openGreater?true:a[1]<=b[0]?false:undefined
          :op==='GreaterEqual'?a[0]>=b[1]?true:a[1]<b[0]||openLess?false:undefined
          :op==='Equal'?a[0]===a[1]&&b[0]===b[1]&&a[0]===b[0]?true:a[1]<b[0]||b[1]<a[0]||openLess||openGreater?false:undefined
          :op==='NotEqual'?a[1]<b[0]||b[1]<a[0]||openLess||openGreater?true:a[0]===a[1]&&a[0]===b[0]&&b[0]===b[1]?false:undefined:undefined;
        if(t===false)return false;if(t===undefined)uncertain=true;
      }
      return uncertain?undefined:true;
    }
    const combine=(children:readonly NodeEnclosure[]):Enclosure['domain']=>children.some(c=>c.domain==='invalid')?'invalid':children.some(c=>c.domain==='uncertain')?'uncertain':'valid';
    const uncertain=():NodeEnclosure=>({domain:'uncertain',range:unknown,slope:unknown});
    function typedDomain(node:RealAst):NodeEnclosure {
      check();
      const p=pointBounds(node);if(p)return {...p[0],domain:combine(p)};
      if(Array.isArray(node)&&(node[0]==='List'||node[0]==='KeyedList'))return {domain:combine((node as readonly RealAst[]).slice(node[0]==='KeyedList'?2:1).map(typedDomain)),range:[0,0],slope:[0,0]};
      if(Array.isArray(node)&&node[0]==='Polygon')return {domain:combine((node as readonly RealAst[]).slice(1).map(typedDomain)),range:[0,0],slope:[0,0]};
      if(Array.isArray(node)&&isCollectionOperator(node[0])&&symbolsIn(node).length===0){
        const old=typedConstants.get(node);if(old)return old;runtime??=createRealRuntime();const value=runtime.evaluateValue(constantExpression(node),{},limits);
        const result:NodeEnclosure={domain:value.ok?'valid':value.diagnostic.code==='domain-error'?'invalid':'uncertain',range:[0,0],slope:[0,0]};typedConstants.set(node,result);return result;
      }
      return walk(node);
    }
    function pointBounds(node:RealAst):readonly [NodeEnclosure,NodeEnclosure]|undefined {
      check();if(!Array.isArray(node))return;
      if(node[0]==='Point')return [walk(node[1]),walk(node[2])];
      if(node[0]==='Delimiter')return pointBounds(node[1]);
      if(node[0]==='Which'){
        for(let i=1;i<node.length;i+=2){const t=truth(node[i]);if(t===true)return pointBounds(node[i+1]);if(t===undefined)return;}
        return;
      }
      if(node[0]==='WithArguments'){
        const p=pointBounds(node.at(-1)!);if(!p)return;
        const domain=combine((node as readonly RealAst[]).slice(1,-1).map(typedDomain).concat([...p]));return p.map(c=>({...c,domain})) as unknown as readonly [NodeEnclosure,NodeEnclosure];
      }
      if(node[0]==='Midpoint'){
        const a=pointBounds(node[1]),b=pointBounds(node[2]);if(!a||!b)return;
        const mean=(a:number,b:number)=>Math.sign(a)===Math.sign(b)?a+(b-a)/2:a/2+b/2,domain=combine([...a,...b]);
        return [0,1].map(i=>({domain,range:widen(mean(a[i].range[0],b[i].range[0]),mean(a[i].range[1],b[i].range[1])),slope:widen(mean(a[i].slope[0],b[i].slope[0]),mean(a[i].slope[1],b[i].slope[1]))})) as unknown as readonly [NodeEnclosure,NodeEnclosure];
      }
    }
    function walk(node: RealAst): NodeEnclosure {
      check();
      if (typeof node === 'number') return { range: [node, node], slope: [0, 0], domain: 'valid' };
      if(node==='y'&&restrictedY)return restrictedY;
      if(typeof node==='string'&&Object.hasOwn(bindings,node))return {range:bindings[node],slope:[0,0],domain:'valid'};
      if (typeof node === 'string') return node === parameterSymbol ? { range: [xMin, xMax], slope: [1, 1], domain: 'valid', parameter: true }
        : Object.hasOwn(REAL_CONSTANTS, node) ? { range: [REAL_CONSTANTS[node], REAL_CONSTANTS[node]], slope: [0, 0], domain: 'valid' }
        : { range: unknown, slope: unknown, domain: 'uncertain' };
      if (!Array.isArray(node)) { const n = Number((node as { num: string }).num); return { range: [n, n], slope: [0, 0], domain: 'valid' }; }
       const [op, ...args] = node;
       if(op==='AnalysisFault')return {domain:'invalid',range:unknown,slope:unknown};
       if(op==='randomkeyed')return numericExponent(node)??uncertain();
       if(op==='pdf'||op==='pmf'||op==='cdf'||op==='inversecdf'){
         if(!distributions.has(args[0]))distributions.set(args[0],symbolsIn(args[0]).length?undefined:literalDistribution(args[0])??closedDistribution(args[0],limits));
         const dist=distributions.get(args[0]);
         if(!dist)return uncertain();
         const values=args.slice(1).map(walk),domain=combine(values);
         if(domain!=='valid')return {domain,range:unknown,slope:unknown};
         const r=distributionRange(dist,op,values[0].range,values[1]?.range,check);
         if(!r||!r.every(Number.isFinite))return uncertain();
         if(r[0]!==r[1]&&(isDiscrete(dist)||dist.name==='uniformdist'&&(op==='pdf'||op==='pmf')))return uncertain();
         return {domain,range:widen(Math.min(...r),Math.max(...r)),slope:unknown};
       }
      // A real-only enclosure of the operand cannot diagnose a complex
      // projection. Closed projections can use the actual typed runtime;
      // otherwise no interval proof is available here.
      if(complexMode&&['Re','Im','Argument','Conjugate'].includes(op))return numericExponent(node)??uncertain();
      if(op==='Differentiate'||op==='ScopedWith'){
        if(!localLowerings.has(node)){
          let work=0;
          const charge=()=>{check();if(++work>limits.maxNodes)throw new RangeError('Бюджет побудови локального виразу.');};
          const name=args[0] as string,at=args[2]??name;
          try{
            const body=substituteLocal(args[1],name,at,charge);
            const derivative=op==='Differentiate'?symbolicDerivative(args[1],name,charge):undefined;
            const lowered=op==='ScopedWith'?['WithArguments',at,body] as const:
              derivative===undefined?undefined:['WithArguments',at,body,substituteLocal(derivative,name,at,charge)] as const;
            localLowerings.set(node,lowered);
          }catch(error){if(!(error instanceof RangeError))throw error;localLowerings.set(node,undefined);}
        }
        const lowered=localLowerings.get(node);
        return lowered===undefined?uncertain():walk(lowered);
      }
      if(isScalarFunction(op)){const constant=numericExponent(node);if(constant)return constant;}
      if(usesCollections){const constant=numericExponent(node);if(constant&&constant.domain!=='uncertain')return constant;}
      if(op==='Coordinate'){const pair=pointBounds(args[0]),axis=numericExponent(args[1]);return pair&&axis&&axis.range[0]===axis.range[1]&&(axis.range[0]===0||axis.range[0]===1)?pair[axis.range[0]]:uncertain();}
      if(op==='ProgressionTerm')return walk(['Add',args[0],['Multiply',args[1],args[2]]]);
      if(op==='Restrict'){
        const value=walk(args[0]),old=restrictedY;restrictedY=value;
        try{const t=truth(args[1]);return {...value,domain:t===false?'invalid':t===true?value.domain:'uncertain'};}finally{restrictedY=old;}
      }
      if(op==='Which'){
        for(let i=0;i<args.length;i+=2){const t=truth(args[i]);if(t===true)return walk(args[i+1]);if(t===undefined)return {domain:'uncertain',range:unknown,slope:unknown};}
        return {domain:'invalid',range:unknown,slope:unknown};
      }
      if(op==='At'){
        const constant=numericExponent(node);if(constant)return constant;
        const selected=numericExponent(args[1]),list=args[0];
        if(selected?.domain==='valid'&&selected.range[0]===selected.range[1]&&Number.isSafeInteger(selected.range[0])&&Array.isArray(list)&&(list[0]==='List'||list[0]==='KeyedList')){
          const i=selected.range[0]+(list[0]==='KeyedList'?1:0),first=list[0]==='KeyedList'?2:1;if(i<first||i>=list.length)return {domain:'invalid',range:unknown,slope:unknown};
          const value=walk(list[i]),others=(list as readonly RealAst[]).slice(list[0]==='KeyedList'?2:1).map(typedDomain);return {...value,domain:combine([value,...others])};
        }
        return uncertain();
      }
      if(op==='Distance'){
        const a=pointBounds(args[0]),b=pointBounds(args[1]);if(!a||!b)return uncertain();
        let domain=combine([...a,...b]);
        const differences=a.map((c,i)=>({range:add(c.range,negate(b[i].range)),slope:add(c.slope,negate(b[i].slope))}));
        const minAbs=(r:Range)=>containsZero(r)?0:Math.min(Math.abs(r[0]),Math.abs(r[1])),maxAbs=(r:Range)=>Math.max(Math.abs(r[0]),Math.abs(r[1]));
        const lo=Math.hypot(...differences.map(c=>minAbs(c.range))),hi=Math.hypot(...differences.map(c=>maxAbs(c.range))),slopeMax=Math.hypot(...differences.map(c=>maxAbs(c.slope)));
        if(!Number.isFinite(hi))domain=domain==='invalid'?'invalid':'uncertain';
        const range=widen(lo,hi);return {domain,range:[Math.max(0,range[0]),range[1]],slope:widen(-slopeMax,slopeMax)};
      }
      if(op==='WithArguments'){
        const last=walk(args.at(-1)!),others=args.slice(0,-1).map(typedDomain);return {...last,domain:combine([...others,last])};
      }
      const children: NodeEnclosure[] = args.map((arg, i) => op === 'Power' && i === 1 ? numericExponent(arg) ?? walk(arg) : walk(arg));
      let domain: Enclosure['domain'] = children.some(c => c.domain === 'invalid') ? 'invalid'
        : children.some(c => c.domain === 'uncertain') ? 'uncertain' : 'valid';
      const ranges = children.map(c => c.range), [a, b] = ranges;
      const slopes = children.map(c => c.slope), [da, db] = slopes;
      if(complexMode&&(['Sqrt','Root','Power','Ln','Log'].includes(op)&&a[0]<0||op==='Log'&&b&&b[0]<0))return uncertain();
      if(domain==='valid'&&(op==='Multiply'&&children.some(c=>c.range[0]===0&&c.range[1]===0&&c.slope[0]===0&&c.slope[1]===0)||['Add','Subtract','Negate'].includes(op)&&ranges.every(r=>r[0]===0&&r[1]===0)&&slopes.every(s=>s[0]===0&&s[1]===0)))return {domain:'valid',range:[0,0],slope:[0,0]};
      let range: Range = unknown, slope: Range = unknown;
      if (op === 'Delimiter' || op === 'identity') { range = a; slope = da; }
      else if (op === 'WithArguments') { range = ranges.at(-1)!; slope = slopes.at(-1)!; }
      else if (op === 'relu') {
        range = [Math.max(0, a[0]), Math.max(0, a[1])];
        slope = a[1] <= 0 ? [0, 0] : a[0] >= 0 ? da : product([0, 1], da);
      } else if (op === 'sigmoid') {
        range = widen(ACTIVATIONS.sigmoid.evaluate(a[0]), ACTIVATIONS.sigmoid.evaluate(a[1]));
        // Use the stable tail even when sigmoid itself rounds to exactly 1.
        const derivative = (x: number) => { const e = Math.exp(-Math.abs(x)); return e / (1 + e) ** 2; };
        const ends = [derivative(a[0]), derivative(a[1])];
        slope = product(widen(Math.min(...ends), containsZero(a) ? 0.25 : Math.max(...ends)), da);
      } else if (op === 'Negate') { range = negate(a); slope = negate(da); }
      else if (op === 'Add' || op === 'Subtract') {
        range = ranges.slice(1).reduce<Range>((sum, r) => op === 'Add'
          ? widen(sum[0] + r[0], sum[1] + r[1]) : widen(sum[0] - r[1], sum[1] - r[0]), a);
        slope = slopes.slice(1).reduce<Range>((sum, r) => add(sum, op === 'Add' ? r : negate(r)), da);
      } else if (op === 'Multiply') {
        range = a; slope = da;
        for (let i = 1; i < ranges.length; i++) {
          slope = add(product(slope, ranges[i]), product(range, slopes[i]));
          range = product(range, ranges[i]);
        }
      }
      else if (op === 'Divide') {
        if (containsZero(b)) domain = b[0] === 0 && b[1] === 0 ? 'invalid' : domain === 'invalid' ? domain : 'uncertain';
        else {
          const inverse = reciprocal(b);
          range = product(a, inverse);
          slope = product(add(da, negate(product(range, db))), inverse);
        }
      } else if (op === 'Sqrt') {
        if (children[0].parameter) zeroBoundary = true;
        // Supremum 0 на відкритій правій межі не є допустимим x=0.
        if (a[1] < 0 || (children[0].parameter && xMax === 0 && !xMaxClosed)) domain = 'invalid';
        else if (a[0] < 0) domain = domain === 'invalid' ? domain : 'uncertain';
        else {
          range = widen(Math.sqrt(a[0]), Math.sqrt(a[1]));
          slope = product(powerSlope(a, 0.5, Math.sqrt), da);
        }
      } else if (op === 'Root' && b[0] === b[1] && Number.isInteger(b[0]) && b[0] !== 0) {
        const n = b[0];
        if ((n % 2 === 0 && a[1] < 0) || (n < 0 && a[0] === 0 && a[1] === 0)) domain = 'invalid';
        else if ((n % 2 === 0 && a[0] < 0) || (n < 0 && containsZero(a))) domain = domain === 'invalid' ? domain : 'uncertain';
        else {
          const root = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1 / n);
          range = widen(Math.min(root(a[0]), root(a[1])), Math.max(root(a[0]), root(a[1])));
          slope = product(powerSlope(a, 1 / n, root), da);
        }
      } else if (op === 'Power') {
        const uncertain = () => { if (domain !== 'invalid') domain = 'uncertain'; };
        const fixedPower = (n: number, power: (x: number) => number) => {
          const ends = [power(a[0]), power(a[1])];
          if (n > 0 && containsZero(a)) ends.push(0);
          range = widen(Math.min(...ends), Math.max(...ends));
          slope = product(powerSlope(a, n, power), da);
        };
        // The numeric exponent limit applies before selecting any Power branch.
        if (b[0] < -limits.maxAbsExponent || b[1] > limits.maxAbsExponent) uncertain();
        else if (a[0] === 0 && a[1] === 0) {
          if (b[1] <= 0) domain = 'invalid';
          else if (b[0] > 0) {
            range = [0, 0];
            // A zero point value does not make the base a constant: x^1
            // still has slope 1 at x=0, while sqrt(x) has no finite slope.
            slope = da[0]===0&&da[1]===0 ? [0,0]
              : b[0]===b[1]&&db[0]===0&&db[1]===0 ? b[0]===1 ? da : b[0]>1 ? [0,0] : unknown : unknown;
          }
          else uncertain();
        } else if (a[0] >= 0 && b[0] === b[1] && db[0] === 0 && db[1] === 0) {
          const n = b[0];
          if (a[0] === 0 && n <= 0) uncertain();
          else fixedPower(n, x => Math.pow(x, n));
        } else if (a[0] > 0) {
          // Variable positive-base exponents retain their numeric enclosure.
          const ends = [Math.pow(a[0], b[0]), Math.pow(a[0], b[1]), Math.pow(a[1], b[0]), Math.pow(a[1], b[1])];
          range = widen(Math.min(...ends), Math.max(...ends));
          slope = product(range, add(product(db, widen(Math.log(a[0]), Math.log(a[1]))), product(b, product(da, reciprocal(a)))));
        } else if (a[0] < 0) {
          const exact = constantExponent(args[1]);
          if (exact && !exact.oddDenominator && a[1] < 0) domain = 'invalid';
          else if (!exact || !exact.oddDenominator) uncertain();
          // Across zero, a common magnitude exponent and a defined zero are
          // required. Otherwise subdivision separates the runtime branches.
          else if (a[1] >= 0 && (b[0] !== b[1] || b[0] !== exact.value || b[0] <= 0)) uncertain();
          else fixedPower(exact.value, x => (x < 0 && exact.oddNumerator ? -1 : 1) * Math.pow(Math.abs(x), exact.value));
        } else uncertain();
      } else {try{const scalar=scalarEnclosure(op,children);if(scalar){range=scalar.range;slope=scalar.slope;domain=scalar.domain;}else domain=domain==='invalid'?domain:'uncertain';}catch{domain=domain==='invalid'?domain:'uncertain';}}
      if (domain === 'valid' && !range.every(Number.isFinite)) domain = 'uncertain';
      if (op === 'Divide' && children[1].parameter) zeroBoundary = true;
      const parameter = (op === 'Delimiter' || op === 'identity') ? children[0].parameter
        : op === 'WithArguments' ? children.at(-1)!.parameter : undefined;
      return { range, slope, domain, parameter };
    }
    const { range, slope, domain } = walk(ast);
    return { enclosure: { range, slope, domain }, zeroBoundary };
  };
  const closed = (xMin: number, xMax: number): DomainInterval => ({ xMin, xMax, xMinClosed: true, xMaxClosed: true });
  return {
    enclose: interval => inspect(interval).enclosure,
    partition(xMin, xMax) {
      const interval = closed(xMin, xMax), whole = inspect(interval);
      if (!whole.zeroBoundary || xMin > 0 || xMax < 0 || xMin === xMax) return [{ interval, enclosure: whole.enclosure }];
      const pieces: DomainPiece[] = [];
      const append = (part: DomainInterval) => { pieces.push({ interval: part, enclosure: inspect(part).enclosure }); };
      if (xMin < 0) append({ ...closed(xMin, 0), xMaxClosed: false });
      append(closed(0, 0));
      if (xMax > 0) append({ ...closed(0, xMax), xMinClosed: false });
      return pieces;
    },
  };
}

/** Чинний render gate: лише Y-класифікація поверх спільного raw-AST ядра.
 * Render не споживає partition і зберігає замкнені sampling-інтервали. */
export function createDomainCheck(ast: RealAst, check: () => void, viewport: PlotViewport, limits: Limits, complexMode?:true): NumericalCurve['enclose'] {
  const analysis = createDomainAnalysis(ast, check, limits, {}, 'x',complexMode);
  return (xMin, xMax) => {
    const enclosed = analysis.enclose({ xMin, xMax, xMinClosed: true, xMaxClosed: true });
    return { ...enclosed, domain: enclosed.domain === 'valid' && (enclosed.range[1] < viewport.yMin || enclosed.range[0] > viewport.yMax)
      ? 'outside' : enclosed.domain };
  };
}
import {symbolicDerivative,substituteLocal} from '../../math/analysis/derivative.ts';
