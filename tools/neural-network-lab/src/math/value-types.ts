import {isColorOperator} from './color-operators.ts';
import {isCollectionOperator} from './collections-operators.ts';
import { isConditionOperator } from './condition-operators.ts';
import { fail } from './contract.ts';
import type {RealAst} from './contract.ts';
import {isDistributionOperator,isPlotOperator,isStatistic,isStatisticalOperator,isTestOperator} from './analysis/statistical-operators.ts';
import {randomMetadata} from './analysis/random-state.ts';
type ValueType='scalar'|'point'|'color'|'polygon'|'boolean'|'list-scalar'|'list-point'|'list-color'|'empty-list'|'endpoint'|'measurement'|'regression'|'complex'|'statistics'|'distribution'|'test'|'confidence'|'statistic-plot';
const argsAt=(op:unknown)=>op==='randomkeyed'?3:['ColumnFormula','Column','KeyedList','KeyedShuffle','KeyedRange','KeyedInterval','distributionliteral'].includes(String(op))?2:1;
/** Type checks on an expanded inert tree. Lazy branches with a proven false
 * constant condition stay inactive; every branch still passed raw validation.
 * Unknown conditions retain every reachable value type, never a guessed cast. */
export function analyzeValueTypes(ast:RealAst,condition:(node:RealAst)=>boolean|undefined,check:()=>void){
 const tests=new Map<RealAst,boolean|undefined>();
 const test=(node:RealAst)=>{if(tests.has(node))return tests.get(node);const result=condition(node);tests.set(node,result);return result;};
 const boundTypes=new Map<string,ReadonlySet<ValueType>>();
 const cache=new Map<RealAst,ReadonlySet<ValueType>>(),branches=new Map<RealAst,readonly RealAst[]>();
 function reachable(node:readonly RealAst[]):readonly RealAst[]{
  const old=branches.get(node as RealAst);if(old)return old;
  const bodies:RealAst[]=[];
  for(let i=1;i<node.length;i+=2){check();const t=test(node[i]);if(t!==false)bodies.push(node[i+1]);if(t===true)break;}
  branches.set(node as RealAst,bodies);return bodies;
 }
 const isList=(type:ValueType)=>type==='list-scalar'||type==='list-point'||type==='list-color'||type==='empty-list';
 const listTypes=(node:RealAst)=>[...types(node)].filter(isList);
 function types(node:RealAst):ReadonlySet<ValueType>{
  check();const old=cache.get(node);if(old)return old;
  const value=new Set<ValueType>();
  if(typeof node==='string'&&boundTypes.has(node)){const value=boundTypes.get(node)!;cache.set(node,value);return value;}
   if(Array.isArray(node)&&node[0]==='ScopedWith'){
    boundTypes.set(node[1] as string,types(node[3]));return types(node[2]);
   }
   if(Array.isArray(node)&&(node[0]==='For'||node[0]==='KeyedFor')){
   const offset=node[0]==='KeyedFor'?2:1;
   for(const bind of node.slice(offset+1) as readonly (readonly RealAst[])[]){const inputs=types(bind[2]),elements=new Set<ValueType>();for(const t of inputs)elements.add(t==='list-point'?'point':t==='list-color'?'color':'scalar');boundTypes.set(bind[1] as string,elements);}
   for(const t of types(node[offset]))value.add(t==='point'||t==='list-point'?'list-point':t==='color'||t==='list-color'?'list-color':t==='empty-list'?'empty-list':'list-scalar');cache.set(node,value);return value;
  }
  if(Array.isArray(node)){
    const args=(node as readonly RealAst[]).slice(argsAt(node[0])),op=node[0],lifted=args.some(arg=>listTypes(arg).length>0);
    if(op==='AnalysisFault'){/* No values from this branch. */}
    else if(op==='Integral'||op==='MeasurementLiteral')value.add('measurement');
     else if(op==='FitModel')value.add('regression');
     else if(op==='stats')value.add('statistics');
     else if(isDistributionOperator(op)||op==='distributionliteral')value.add('distribution');
     else if(isTestOperator(op)||op==='testnull'&&args.length===2)value.add('test');
     else if(op==='testconf')value.add('confidence');
     else if(isPlotOperator(op))value.add('statistic-plot');
      else if(op==='randomkeyed'||op==='random'||op==='samplerandom'){
        const stored=op==='randomkeyed'?randomMetadata(node[1] as string).sample:undefined;
        if(stored){
          const first=stored.values[0],element=typeof first==='number'?'scalar':first?.kind;
          value.add(stored.scalar?element!:element?`list-${element}`:'empty-list');
          cache.set(node,value);return value;
        }
        const sampling=op==='samplerandom'||op==='randomkeyed'&&node[2]==='samplerandom';
       const listTypesForRandom=sampling?listTypes(args[0]):[];
       const scalar=args.length===(sampling?1:0);
       if(!listTypesForRandom.length)value.add(scalar?'scalar':'list-scalar');
       for(const t of listTypesForRandom)value.add(scalar?t==='list-point'?'point':t==='list-color'?'color':'scalar':t);
     }
     else if(isStatisticalOperator(op))value.add(['pdf','pmf','cdf','inversecdf'].includes(op)&&lifted?'list-scalar':'scalar');
    else if(op==='Conjugate'||(['Add','Subtract','Multiply','Divide','Negate','Power','Sqrt','Root','Exp','Ln','Log'].includes(op)&&args.some(a=>types(a).has('complex'))))value.add('complex');
    else if(op==='ConditionValue'){const pending:RealAst[]=[args[0]];let list=false;while(pending.length){check();const n=pending.pop()!;if(Array.isArray(n)&&(isConditionOperator(n[0])||n[0]==='Delimiter'))pending.push(...(n as readonly RealAst[]).slice(1));else if([...types(n)].some(isList))list=true;}value.add(list?'list-scalar':'scalar');}
   else if(isColorOperator(op))value.add(lifted?'list-color':'color');
   else if(op==='TableScope')for(const t of types(args[0]))value.add(t);
   else if(op==='Column'||op==='ColumnFormula')value.add('list-scalar');
   else if(op==='AbsentCell')value.add('empty-list');
   else if(op==='Unbounded')value.add('endpoint');
   else if(op==='Interval'||op==='KeyedInterval')value.add('list-scalar');
   else if(op==='Range'||op==='KeyedRange')value.add('list-scalar');
   else if(op==='ProgressionTerm'||op==='Coordinate')value.add('scalar');
   else if(op==='List'||op==='KeyedList'){
    if(!args.length)value.add('empty-list');
    for(const arg of args)for(const t of types(arg))value.add(t==='point'?'list-point':t==='color'?'list-color':'list-scalar');
   }else if(op==='Point'||op==='Midpoint')value.add(lifted?'list-point':'point');
   else if(op==='Polygon')value.add('polygon');
   else if(op==='At'){
    for(const t of types(args[0]))value.add(listTypes(args[1]).length?t:t==='list-point'?'point':t==='list-color'?'color':'scalar');
   }else if(isCollectionOperator(op)){
    for(const arg of op==='Join'?args:args.slice(0,1))for(const t of types(arg))value.add(t);
   }else if(isConditionOperator(op))value.add('boolean');
   else if(op==='WithArguments'||op==='Delimiter'||op==='Restrict')for(const t of types(op==='WithArguments'?node.at(-1)!:node[1]))value.add(t);
   else if(op==='Which')for(const body of reachable(node))for(const t of types(body))value.add(t);
   else value.add(lifted?'list-scalar':'scalar');
   }else value.add(node==='True'||node==='False'?'boolean':node==='ImaginaryUnit'||node==='i'?'complex':'scalar');
  cache.set(node,value);return value;
 }
 function walk(node:RealAst):void{
  check();if(!Array.isArray(node))return;
    const args=(node as readonly RealAst[]).slice(argsAt(node[0])),op=node[0];
   if(op==='AnalysisFault')return;
   if(op==='ScopedWith'){types(node);walk(args[2]);walk(args[1]);return;}
   if(['Differentiate','Integral','SumOver','ProductOver','Recursive','FitModel','FitParameter'].includes(op))return;
  if(op==='TableScope'){walk(args[0]);return;}
  if(op==='AbsentCell'||op==='ConditionValue')return;
  if(op==='ColumnFormula'){walk(args[0]);if([...types(args[0])].some(t=>!['scalar','list-scalar','empty-list'].includes(t)))fail('invalid-type','Формула стовпця дає числа або числовий список.');return;}
  if(op==='Column'){for(const arg of args){walk(arg);if([...types(arg)].some(t=>t!=='scalar'&&t!=='empty-list'))fail('invalid-type','Комірки стовпця містять числа.');}return;}
  if(op==='Unbounded')return;
  if(op==='Interval'||op==='KeyedInterval'){for(const arg of args.slice(0,2)){walk(arg);if([...types(arg)].some(t=>t!=='scalar'&&t!=='endpoint'))fail('invalid-type','Endpoint інтервалу має бути числом або нескінченністю.');}return;}
  if(op==='Coordinate'){walk(args[0]);walk(args[1]);if([...types(args[0])].some(t=>t!=='point')||[...types(args[1])].some(t=>t!=='scalar'))fail('invalid-type','Coordinate потребує точки й осі.');return;}
  if(op==='For'||op==='KeyedFor'){
   types(node);const offset=op==='KeyedFor'?2:1;let empty=false;
   for(const bind of node.slice(offset+1) as readonly (readonly RealAst[])[]){walk(bind[2]);const input=types(bind[2]);if([...input].some(t=>!['list-scalar','list-point','list-color','empty-list'].includes(t)))fail('invalid-type','for потребує списків.');if(input.size===1&&input.has('empty-list'))empty=true;}
   if(!empty){walk(node[offset]);if([...types(node[offset])].some(t=>!['scalar','point','color','list-scalar','list-point','list-color','empty-list'].includes(t)))fail('invalid-type','for утворює числа або точки.');}return;
  }
  if(op==='Which'){
   for(let i=1;i<node.length;i+=2){walk(node[i]);if([...types(node[i])].some(t=>t!=='boolean'))fail('invalid-type','Piecewise потребує boolean-умови.');const t=test(node[i]);if(t!==false)walk(node[i+1]);if(t===true)break;}
   return;
  }
  for(const arg of args)walk(arg);
    const assertTypes=(node:RealAst,allowed:readonly ValueType[])=>{if([...types(node)].some(t=>!allowed.includes(t)))fail('invalid-type','Аргумент має неправильний тип.',{operator:op});};
    if(isStatisticalOperator(op)){
      const numeric:ValueType[]=['scalar','list-scalar','empty-list'];
      if(op==='distributionliteral')return;
      if(['pdf','pmf','cdf','inversecdf'].includes(op)){assertTypes(args[0],['distribution']);args.slice(1).forEach(a=>assertTypes(a,numeric));return;}
      if(op.startsWith('stat')&&op!=='stats'){assertTypes(args[0],['statistics']);return;}
      if(op==='conflower'||op==='confupper'){assertTypes(args[0],['confidence']);return;}
      if(op.startsWith('test')){assertTypes(args[0],['test']);if(args[1])assertTypes(args[1],['scalar']);return;}
      if(op==='randomkeyed'||op==='random'||op==='samplerandom'){
        const sample=op==='samplerandom'||op==='randomkeyed'&&node[2]==='samplerandom';
        if(sample)assertTypes(args[0],['distribution','list-scalar','list-point','list-color','empty-list']);
        args.slice(sample?1:0).forEach(a=>assertTypes(a,['scalar']));return;
      }
      if(isStatistic(op)||isPlotOperator(op)||isTestOperator(op)||isDistributionOperator(op)){
        args.forEach((a,i)=>assertTypes(a,op==='zproptest'&&i<2?[...numeric,'point']:numeric));return;
      }
    }
   if(op==='MeasurementValue'||op==='MeasurementError'){assertTypes(args[0],['measurement']);return;}
   if(['Conjugate','Re','Im','Argument','Abs','Add','Subtract','Multiply','Divide','Negate','Power','Sqrt','Root','Exp','Ln','Log'].includes(op)&&args.some(a=>types(a).has('complex'))){
    args.forEach(a=>assertTypes(a,['scalar','complex']));return;
   }
  if(op==='List'||op==='KeyedList'){
   args.forEach(arg=>assertTypes(arg,['scalar','point','color']));const kinds=new Set(args.flatMap(arg=>[...types(arg)]));if(kinds.size>1)fail('invalid-type','Не можна змішувати числа й точки.');return;
  }
  if(op==='Range'||op==='KeyedRange'||op==='ProgressionTerm'){args.forEach(arg=>{if([...types(arg)].some(t=>t!=='scalar'))fail('invalid-type','Діапазон потребує scalar-чисел.');});return;}
  if(isCollectionOperator(op)){
   const anyList:ValueType[]=['list-scalar','list-point','list-color','empty-list'];assertTypes(args[0],anyList);
   if(op==='At')assertTypes(args[1],['scalar','list-scalar','empty-list']);
   else if(op==='Repeat')assertTypes(args[1],['list-scalar','empty-list']);
   else if(op==='Sort')assertTypes(args.length===2?args[1]:args[0],['list-scalar','empty-list']);
   else if(op==='Join'){args.forEach(arg=>assertTypes(arg,anyList));const known=new Set(args.flatMap(arg=>[...types(arg)]).filter(t=>t!=='empty-list'));if(known.size>1)fail('invalid-type','join потребує списків одного типу.');}
   return;
  }
  if(op==='Polygon'){
   args.forEach(arg=>assertTypes(arg,args.length===1?['list-point','empty-list']:['point']));return;
  }
  if(op==='Delimiter')return;
  if(op==='WithArguments'){if(args.some(arg=>types(arg).has('boolean')))fail('invalid-type','Boolean не є аргументом значення.');return;}
  if(op==='Restrict'){if([...types(args[0])].some(t=>!['scalar','list-scalar','empty-list'].includes(t))||[...types(args[1])].some(t=>t!=='boolean'))fail('invalid-type','Restriction потребує scalar-значення й boolean-умови.');return;}
  const expected=op==='Midpoint'||op==='Distance'?'point':['And','Or','Not'].includes(op)?'boolean':'scalar';
  const allowed:ValueType[]=expected==='point'?['point','list-point','empty-list']:expected==='boolean'?['boolean']:isConditionOperator(op)?['scalar']:['scalar','list-scalar','empty-list'];
  // Restrict's condition is boolean syntax; comparisons validate their numeric
  // arguments recursively. Typed values are never numeric conditions.
  if(args.some(arg=>[...types(arg)].some(t=>!allowed.includes(t))))fail('invalid-type',expected==='point'?'Операція потребує двовимірних точок.':expected==='boolean'?'Операція потребує boolean-умов.':'Операція потребує scalar-аргументів.',{operator:op});
 }
 walk(ast);return types;
}
