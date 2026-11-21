import {colorFunction,isColorOperator} from './colors.ts';
import {readColumnKeys} from './column-slots.ts';
import type {ContinuousDomain,ContinuousValue} from './continuous.ts';
import {piMultipleCoefficient,trigPiMultiple} from './catalog/pi-multiple.ts';
import {realizeRange,generatorKey,progressionNumber} from './collections/generators.ts';
import {copyShuffleOrders,sameShuffleKeys} from './shuffle-orders.ts';
import { collectionOperation,sameListElement,makeList,isCollectionOperator,applyStoredShuffle } from './collections.ts';
import type { NumericList,ListElement,Diagnostic } from './contract.ts';
import { geometryOperation, isGeometryOperator, scalarValue } from './geometry.ts';
import type { GeometryValue } from './geometry.ts';
import { isConditionOperator } from './condition-operators.ts';
import { isScalarFunction, scalarFunction } from './catalog/scalar.ts';
import { createEngineAdapter, validateRealAst, symbolsIn } from './engine-adapter.ts';
import { checkTime, fail, guarded, MathFailure, REAL_CONSTANTS, resolveLimits } from './contract.ts';
import type { Limits, RealAst, RealExpression, RealOperator, Result } from './contract.ts';
import { normalizeSymbol } from './symbols.ts';
import { createExponentProof } from './exact-exponent.ts';
import { ACTIVATIONS, isActivationName } from './activations.ts';
import {complex,complexOperation} from './complex.ts';
import {analysisUnavailable} from './analysis/memo.ts';
import type {AnalysisAccess,AnalysisCapture} from './analysis/memo.ts';
import type {AnalysisValue} from './analysis/values.ts';
import {aggregate} from './analysis/aggregate.ts';
import {integrate} from './analysis/integral.ts';
import {derivative,symbolicDerivative} from './analysis/derivative.ts';
import {recurrence} from './analysis/recursion.ts';
import {affineDegree,regressionPairs,regress} from './analysis/regression.ts';
import {isStatisticalAnalysis,isStatisticalOperator} from './analysis/statistical-operators.ts';
import {statisticalOperation} from './analysis/statistical-runtime.ts';
import {randomElementAst,randomMetadata} from './analysis/random-state.ts';
import type {RandomValue} from './analysis/random-state.ts';
import {isDistribution} from './analysis/distributions/index.ts';
export type { Diagnostic, DiagnosticCode, Limits, RealExpression, Result } from './contract.ts';
export { REAL_LIMITS } from './contract.ts';

export interface RuntimeTrace {readonly checks:RealAst[];readonly guards:RealAst[];elements?:readonly RealAst[];scalar?:RealAst;point?:RealAst;domainFailure?:boolean}
export interface RuntimeOptions {readonly analysis?:AnalysisAccess;readonly analysisRow?:string;readonly trace?:RuntimeTrace;readonly continuous?:ContinuousValue;readonly collectIntervals?:ContinuousDomain[];readonly shuffle?:(site:string,input:NumericList,meter:import('./collections.ts').CollectionMeter,extentOnly?:boolean)=>readonly string[];
 readonly random?:(metadata:ReturnType<typeof randomMetadata>,method:'random'|'samplerandom',args:()=>readonly GeometryValue[],check:()=>void,extentOnly:boolean)=>RandomValue|undefined}
export type NumericBindings = Readonly<Record<string, number>>;

export function createRealRuntime() {
  const adapter = createEngineAdapter();

  function evaluateTrees(expression: RealExpression, bindings: NumericBindings, budget: Partial<Limits>, pair = false,options:RuntimeOptions={}): Result<GeometryValue[]> {
    return guarded(() => {
      const limits = resolveLimits(budget);
      const deadline = performance.now() + limits.maxTimeMs;
      if (!expression || typeof expression.source !== 'string') fail('invalid-input', 'Потрібний підготовлений вираз.');
      if (expression.source.length > limits.maxSourceLength) fail('source-budget', 'Вираз перевищує ліміт довжини.');
      // Revalidate data arriving from a Worker/JS caller; never trust symbols metadata.
      const ast = validateRealAst(expression.rawAst, limits, deadline);
      if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) fail('invalid-type', 'Потрібні числові bindings.');
      const scope = new Map<string, number>();
      let count = 0;
      for (const key in bindings) {
        if (!Object.hasOwn(bindings, key)) continue;
        checkTime(deadline);
        if (++count > limits.maxNodes) fail('node-budget', 'Забагато числових bindings.');
        const symbol = normalizeSymbol(key);
        if (!symbol || Object.hasOwn(REAL_CONSTANTS, symbol) || symbol === 'ImaginaryUnit') {
          fail('invalid-symbol', 'Недопустиме ім’я binding.', { symbol: key });
        }
        const descriptor = Object.getOwnPropertyDescriptor(bindings, key);
        if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'number') {
          fail('invalid-type', 'Binding має бути числовим значенням.', { symbol: key });
        }
        if (!Number.isFinite(descriptor.value)) fail('nonfinite-number', 'Binding не є скінченним.', { symbol: key });
        if (scope.has(symbol)) fail('symbol-alias-conflict', 'Кілька bindings називають той самий символ.', { symbol });
        scope.set(symbol, descriptor.value);
      }
      let operations = pair ? 1 : 0;
      let analysisDepth=0,analysisOperations=0;
      const recursions:((n:number)=>number)[]=[];
      const step=()=>analysisDepth?++analysisOperations>3_000_000:++operations>limits.maxOperations;
      const proof = createExponentProof(limits, deadline);
      function condition(node:RealAst,path:readonly number[]):boolean {
        checkTime(deadline);if(step())fail('operation-budget','Перевищено кількість кроків умови.',{path});
        if(node==='True')return true;if(node==='False')return false;
        if(Array.isArray(node)&&node[0]==='Delimiter')return condition(node[1],[...path,1]);
        if(Array.isArray(node)&&node[0]==='ScopedWith'){
          const input=walk(node[3],[...path,3]);
          collectionsSeen=true;
          return local(node[1] as string,input,exactAst(node[3]),()=>condition(node[2],[...path,2])?1:0)===1;
        }
        if(!Array.isArray(node)||!isConditionOperator(node[0]))fail('invalid-type','Потрібна boolean-умова.',{path});
        const [op,...args]=node;
        if(op==='Not')return !condition(args[0],[...path,1]);
        if(op==='And')return args.every((a,i)=>condition(a,[...path,i+1]));
        if(op==='Or')return args.some((a,i)=>condition(a,[...path,i+1]));
        const values=args.map((a,i)=>scalarValue(walk(a,[...path,i+1])));
        return values.slice(1).every((b,i)=>op==='Less'?values[i]<b:op==='LessEqual'?values[i]<=b:op==='Greater'?values[i]>b:op==='GreaterEqual'?values[i]>=b:op==='Equal'?values[i]===b:values[i]!==b);
      }
      // Numeric presentation conditions share ordinary list lifting. Short
      // circuit a whole inactive branch; sparse decisions retain their row.
      function conditionValue(node:RealAst,path:readonly number[]):GeometryValue{
        charge();if(node==='True')return 1;if(node==='False')return 0;
        if(Array.isArray(node)&&node[0]==='Delimiter')return conditionValue(node[1],[...path,1]);
        if(!Array.isArray(node)||!isConditionOperator(node[0]))fail('invalid-type','Потрібна boolean-умова.',{path});
        const [op,...args]=node;
        if(op==='Not'){const input=conditionValue(args[0],[...path,1]);return apply('Subtract',[1,input],[1,['ConditionValue',args[0]]],path);}
        if(op!=='And'&&op!=='Or')return apply(op,args.map((arg,i)=>walk(arg,[...path,i+1])),args,path);
        let result=conditionValue(args[0],[...path,1]);
        for(let i=1;i<args.length;i++){
          charge();const decisive=op==='And'?0:1;
          if(typeof result==='number'&&result===decisive)break;
          if(typeof result!=='number'&&result.kind==='list'&&result.values.every(v=>v===decisive))break;
          const right=conditionValue(args[i],[...path,i+1]);
          if(typeof result==='number'){result=right;continue;}
          if(result.kind!=='list'||typeof right!=='number'&&right.kind!=='list')fail('invalid-type','Потрібен список умов.');
          const left=result,rhs=right,length=left.slots?.length??left.values.length;
          if(typeof rhs!=='number'&&(rhs.slots?.length??rhs.values.length)!==length)fail('invalid-type','Списки умов потребують однакових довжин.');
          const lookup=typeof rhs!=='number'&&rhs.slots?new Map(rhs.slots.positions.map((p,j)=>[p,j])):undefined;
          const values:number[]=[],keys:string[]=[],positions:number[]=[],trees:RealAst[]=[];
          for(let j=0;j<left.values.length;j++){charge();const position=left.slots?.positions[j]??j,r=typeof rhs==='number'?rhs:rhs.values[lookup?lookup.get(position)??-1:position];
            const value=left.values[j]===decisive?decisive:r;if(value===undefined)continue;if(typeof value!=='number')fail('invalid-type','Потрібне числове представлення умови.');
            values.push(value);keys.push(left.keys[j]);positions.push(position);trees.push(['ConditionValue',node]);
          }
          result=makeList(values,keys,collectionMeter.check,'scalar',left.slots||typeof rhs!=='number'&&rhs.slots?{length,positions}:undefined);origins.set(result,trees);
        }
        return result;
      }
      const origins=new WeakMap<NumericList,readonly RealAst[]>(),selected=new Map<RealAst,RealAst>();
      const columnExtentScopes:{extents:Map<string,number>;read:Set<string>}[]=[];let tableProbeDepth=0;
      const symbolicScope=new Map<string,RealAst>(),valueScope=new Map<string,GeometryValue>();
      let provenanceWork=0,collectionsSeen=false;
      function exactAst(node:RealAst):RealAst{
        checkTime(deadline);if(++provenanceWork>limits.maxNodes*4)fail('operation-budget','Перевищено бюджет походження елементів.');
        const chosen=selected.get(node);if(chosen!==undefined)return chosen;
        if(typeof node==='string'&&symbolicScope.has(node))return symbolicScope.get(node)!;
        if(typeof node==='string'&&scope.has(node)&&!(options.trace&&node==='x'))return {num:String(scope.get(node)!)};
        if(!Array.isArray(node))return node;
        const children=(node as readonly RealAst[]).slice(1).map(exactAst);
        return children.every((child,i)=>child===node[i+1])?node:[node[0],...children] as RealAst;
      }
      function elementAst(list:NumericList,index:number):RealAst{
        const tree=origins.get(list)?.[index];if(tree===undefined)fail('invalid-input','Втрачено походження елемента списку.');return tree;
      }
      const charge=()=>{checkTime(deadline);if(step())fail('operation-budget','Перевищено кількість кроків обчислення.');};
      const collectionMeter={check:()=>checkTime(deadline),charge};
      const traceGuard=(node:RealAst)=>{if(Array.isArray(node)&&['Equal','LessEqual','GreaterEqual'].includes(node[0])&&JSON.stringify(node[1])===JSON.stringify(node[2]))return;if(options.trace&&symbolsIn(node).includes('x')){charge();options.trace.guards.push(node);}};
      function traceCollection(operator:string,typed:readonly GeometryValue[],args:readonly RealAst[],result:import('./collections.ts').CollectionResult):void{
        if(!options.trace)return;
        const input=typed[0] as NumericList;
        if(operator==='At'){
          const selector=typed[1];
          if(typeof selector==='number')traceGuard(['Equal',exactAst(args[1]),selector]);
          else if(selector.kind==='list')selector.values.forEach((value,i)=>traceGuard(['Equal',elementAst(selector,i),value as number]));
        }else if(operator==='Repeat'){
          const counts=typed[1] as NumericList;counts.values.forEach((n,i)=>traceGuard(['Equal',elementAst(counts,i),n as number]));
        }else if(operator==='Sort'){
          const keys=(typed[1]??input) as NumericList,order=result.origins!;
          for(let i=1;i<order.length;i++){const a=order[i-1].index,b=order[i].index;traceGuard([a<b?'LessEqual':'Less',elementAst(keys,a),elementAst(keys,b)]);}
        }else if(operator==='Unique'){
          // A changing equality can add/remove keys. Guard the actual decision
          // for every compared pair, charging this optional numerical proof.
          if(origins.get(input)!.every(node=>!symbolsIn(node).includes('x')))return;
          const kept=result.origins!.map(o=>o.index),retained=new Set(kept);
          const equality=(a:number,b:number):RealAst=>{
            const av=input.values[a],bv=input.values[b],aa=elementAst(input,a),ba=elementAst(input,b);
            if(JSON.stringify(aa)===JSON.stringify(ba))return 'True';
            if(typeof av!=='number'&&av.kind==='color'||typeof bv!=='number'&&bv.kind==='color')fail('invalid-type','Змінна рівність кольорів потребує окремого proof.',{operator:'Unique'});
            return typeof av==='number'&&typeof bv==='number'?['Equal',aa,ba]:['Equal',['Distance',aa,ba],0];
          };
          for(let i=0;i<input.values.length;i++){
            const candidates=kept.filter(j=>j<i);if(!candidates.length)continue;
            if(retained.has(i)){for(const j of candidates){charge();const condition=equality(i,j);traceGuard(['Not',condition]);}}
            else{const v=input.values[i],j=candidates.find(j=>sameListElement(v,input.values[j]))!;charge();traceGuard(equality(i,j));}
          }
        }
      }
      function apply(operator:string,typed:readonly GeometryValue[],args:readonly RealAst[],path:readonly number[]):GeometryValue{
        if(isStatisticalOperator(operator)&&!['pdf','pmf','cdf','inversecdf'].includes(operator))return statisticalOperation(operator,typed,charge);
        const lists=typed.filter((value):value is NumericList=>typeof value!=='number'&&value.kind==='list');
        if(operator==='Polygon'&&lists.length){
          if(typed.length!==1)fail('invalid-type','polygon приймає один список вершин або окремі точки.');
          const list=lists[0];if(list.elementType!=='point')fail('invalid-type','polygon потребує списку точок.');
          return geometryOperation('Polygon',list.values,charge);
        }
        if(lists.length){
          collectionsSeen=true;const column=lists.find(list=>list.slots),length=column?Math.max(...lists.map(list=>list.slots?.length??list.values.length)):lists[0].values.length;
          if(lists.some(list=>!list.slots&&list.values.length!==length))fail('invalid-type','Арифметика списків потребує однакових довжин.');
          const positions=new Map(lists.map(list=>[list,list.slots?new Map(list.slots.positions.map((position,i)=>[position,i])):undefined]));
          const values:ListElement[]=[],trees:RealAst[]=[],keys:string[]=[],kept:number[]=[],errors=new Map<number,Diagnostic>(),scalarAsts=args.map((arg,i)=>typeof typed[i]!=='number'&&typed[i].kind==='list'?undefined:exactAst(arg));
          for(const list of lists)for(const error of list.slots?.errors??[])if(!errors.has(error.position))errors.set(error.position,error.diagnostic);
          for(let position=0;position<length;position++){
            charge();const indices=new Map(lists.map(list=>[list,list.slots?positions.get(list)!.get(position):position]));
            if(lists.some(list=>indices.get(list)===undefined))continue;
            const atoms=typed.map(value=>typeof value!=='number'&&value.kind==='list'?value.values[indices.get(value)!]:value),astArgs=args.map((_,j)=>typeof typed[j]!=='number'&&typed[j].kind==='list'?elementAst(typed[j] as NumericList,indices.get(typed[j] as NumericList)!):scalarAsts[j]!);
            try{
              const value=atom(operator,atoms,astArgs,path);if(typeof value!=='number'&&value.kind!=='point'&&value.kind!=='color')fail('invalid-type','Результат елемента має бути числом або точкою.');
              values.push(value);trees.push(isConditionOperator(operator)?['ConditionValue',[operator,...astArgs] as RealAst]:[operator,...astArgs] as RealAst);const first=lists.find(list=>(list.slots?.length??list.values.length)===length)??lists[0];keys.push(first.keys[indices.get(first)!]);kept.push(position);
            }catch(error){if(!column||!(error instanceof MathFailure)||!['domain-error','nonfinite-result'].includes(error.diagnostic.code))throw error;errors.set(position,error.diagnostic);}
          }
          const output=makeList(values,keys,collectionMeter.check,operator==='Point'||operator==='Midpoint'?'point':isColorOperator(operator)?'color':'scalar',column?{length,positions:kept,errors:[...errors].map(([position,diagnostic])=>({position,diagnostic}))}:undefined);origins.set(output,trees);return output;
        }
        return atom(operator,typed,args,path);
      }
      function atom(operator:string,typed:readonly GeometryValue[],args:readonly RealAst[],path:readonly number[]):GeometryValue{
        if(isStatisticalOperator(operator)){
          const value=statisticalOperation(operator,typed,charge);
          if(options.trace&&typeof value==='number')options.trace.checks.push([operator,...args.map(exactAst)] as RealAst);
          return value;
        }
        if(options.trace&&operator!=='Polygon'){charge();options.trace.checks.push([operator,...args.map(exactAst)] as RealAst);}
        if(operator==='ProgressionTerm'){
          const numbers=typed.map(scalarValue),index=numbers[2];if(!Number.isSafeInteger(index)||index<0||index>4096)fail('domain-error','Некоректний індекс елемента діапазону.');
          const exact=proof.get(['ProgressionTerm',...args.map(exactAst)],scope),value=exact?proof.toFloat64(exact):progressionNumber(numbers[0],numbers[1],index);
          if(!Number.isFinite(value))fail('nonfinite-result','Елемент діапазону не є скінченним.');return value;
        }
        if(isGeometryOperator(operator))return geometryOperation(operator,typed,charge);
        if(operator==='MeasurementValue'||operator==='MeasurementError'){
          const v=typed[0];if(typeof v==='number'||v.kind!=='measurement')fail('invalid-type','Потрібен результат інтеграла Measurement.',{operator});
          return operator==='MeasurementValue'?v.value:v.error;
        }
        if(operator==='MeasurementLiteral'){
          const v=typed.map(scalarValue);if(v[1]<0)fail('invalid-type','Похибка має бути невід’ємною.');
          return {kind:'measurement',value:v[0],error:v[1]};
        }
        if(operator==='FitParameter'){
          const [fit,index]=typed;
          if(typeof fit==='number'||fit.kind!=='regression'||typeof index!=='number'||!Number.isSafeInteger(index)||!fit.parameters[index])
            fail('invalid-type','Потрібен параметр завершеної регресії.');
          return fit.parameters[index].value;
        }
        if(expression.complexMode||operator==='Conjugate'||operator==='Re'||operator==='Im'||operator==='Argument'){
          const c=complexOperation(operator,typed,expression.complexMode===true,limits.maxAbsExponent);
          if(c!==undefined)return c;
        }
        const values = typed.map(scalarValue);
        if(isConditionOperator(operator)){return values.slice(1).every((b,i)=>operator==='Less'?values[i]<b:operator==='LessEqual'?values[i]<=b:operator==='Greater'?values[i]>b:operator==='GreaterEqual'?values[i]>=b:operator==='Equal'?values[i]===b:values[i]!==b)?1:0;}
        if(isColorOperator(operator))return colorFunction(operator,values,charge);
        if (isActivationName(operator)) {
          const value = ACTIVATIONS[operator].evaluate(values[0]);
          if (!Number.isFinite(value)) fail('nonfinite-result', 'Результат активації не є скінченним.', { path, operator });
          return value;
        }
        if (isScalarFunction(operator)) {
          if(['Sin','Cos','Tan','Sec','Csc','Cot'].includes(operator)&&Math.abs(values[0])>2**45){
            const coefficient=piMultipleCoefficient(collectionsSeen?exactAst(args[0]):args[0],charge),multiple=coefficient===undefined?undefined:proof.get(coefficient,scope);
            if(multiple){const value=trigPiMultiple(operator,multiple,proof.toFloat64);if(!Number.isFinite(value))fail('nonfinite-result','Результат тригонометричної функції не є скінченним.',{operator,path});return value;}
          }
          return scalarFunction(operator,values);
        }
        const [a, b] = values;
        const domain = (reason: string, message: string) => fail('domain-error', message, { path, operator, reason });
        if (operator === 'Divide' && b === 0) domain('divide-by-zero', 'Ділення на нуль.');
        if (operator === 'Sqrt' && a < 0) domain('sqrt-negative', 'Квадратний корінь від від’ємного числа.');
        if (operator === 'Root') {
          if (!Number.isInteger(b) || b === 0) domain('root-degree', 'Індекс кореня має бути ненульовим цілим числом.');
          if (a < 0 && b % 2 === 0) domain('root-negative', 'Парний корінь від від’ємного числа.');
          if (a === 0 && b < 0) domain('zero-negative-power', 'Від’ємний корінь від нуля.');
        }
        if (operator === 'Power' && a === 0 && b <= 0) domain(b === 0 ? 'zero-to-zero' : 'zero-negative-power', 'Невизначений степінь нуля.');
        if ((operator === 'Power' || operator === 'Root') && Math.abs(b) > limits.maxAbsExponent) {
          fail('operation-budget', 'Показник степеня або індекс кореня перевищує ліміт.', { path, operator });
        }
        let powerExponent = b;
        let powerSign = 1;
        if (operator === 'Power' && a < 0) {
          const exponent = proof.get(collectionsSeen?exactAst(args[1]):args[1], scope);
          if (!exponent) return domain('unproven-real-power', 'Не доведено раціональний показник степеня від’ємної основи.');
          if (exponent.denominator % 2n === 0n) domain('complex-in-real', 'Парний знаменник показника при від’ємній основі.');
          const p = exponent.numerator;
          if ((p < 0n ? -p : p) > exponent.denominator * BigInt(limits.maxAbsExponent)) {
            fail('operation-budget', 'Точний показник перевищує ліміт.', { path, operator });
          }
          // Domain, sign and magnitude all derive from this same exact p/q.
          powerExponent = proof.toFloat64(exponent);
          powerSign = p % 2n === 0n ? 1 : -1;
        }
        // box() may compute huge exact integer powers BEFORE N(). Reject Float64
        // overflow before boxing, using the exponent that will actually run.
        if (operator === 'Power' && a !== 0 && powerExponent * Math.log(Math.abs(a)) > Math.log(Number.MAX_VALUE)) {
          fail('nonfinite-result', 'Переповнення степеня.', { path, operator });
        }
        checkTime(deadline);
        if(analysisDepth&&['Add','Subtract','Multiply','Divide','Negate','Power','Sqrt'].includes(operator)){
          const answer=operator==='Add'?values.reduce((s,v)=>s+v):operator==='Subtract'?a-b:
            operator==='Multiply'?values.reduce((s,v)=>s*v):operator==='Divide'?a/b:operator==='Negate'?-a:
            operator==='Power'?powerSign*Math.pow(Math.abs(a),powerExponent):Math.sqrt(a);
          if(!Number.isFinite(answer))fail('nonfinite-result','Результат не є скінченним.',{path,operator});
          return answer;
        }
        if (operator === 'Power' && a < 0) {
          const magnitude = adapter.operation('Power', [-a, powerExponent], Math.max(1, deadline - performance.now()));
          return powerSign * magnitude;
        }
        return adapter.operation(operator as RealOperator, values, Math.max(1, deadline - performance.now()));
      }
      const local=(name:string,value:GeometryValue,tree:RealAst,run:()=>GeometryValue):GeometryValue=>{
          const old=valueScope.get(name),oldNumber=scope.get(name),oldTree=symbolicScope.get(name);
          valueScope.set(name,value);symbolicScope.set(name,tree);
          if(typeof value==='number')scope.set(name,value);else scope.delete(name);
          try{return run();}finally{
            if(old===undefined)valueScope.delete(name);else valueScope.set(name,old);
            if(oldNumber===undefined)scope.delete(name);else scope.set(name,oldNumber);
            if(oldTree===undefined)symbolicScope.delete(name);else symbolicScope.set(name,oldTree);
          }
      };
      const sample=(name:string,value:number,tree:RealAst,path:readonly number[])=>scalarValue(local(name,value,{num:String(value)},()=>walk(tree,path)));
      const stage=(node:RealAst,run:()=>number|AnalysisValue)=>{
          const captures:AnalysisCapture[]=[];
          // Only closed values are transferable. Runtime plot bindings are
          // never captured; lexical scalars keep their value and proof origin.
          if(!analysisDepth)for(const name of symbolsIn(node)){
            const v=valueScope.get(name);
            if(typeof v!=='number')fail('invalid-type','Тривала операція потребує сталих меж і аргументів.',{reason:'dynamic-analysis'});
            charge();
            captures.push([name,v,symbolicScope.get(name)!]);
          }
          return (options.analysis??analysisUnavailable())(node,()=>{
            analysisDepth++;try{return run();}finally{analysisDepth--;}
          },{row:options.analysisRow,captures,check:()=>checkTime(deadline)});
      };
      function walk(node: RealAst, path: readonly number[]): GeometryValue {
        checkTime(deadline);
        if (step()) fail('operation-budget', 'Перевищено кількість кроків обчислення.', { path });
        if (typeof node === 'number') return node;
        if(node==='True'||node==='False')fail('invalid-type','Boolean не є scalar-числом.',{path});
        if (typeof node === 'string') {
          if(valueScope.has(node))return valueScope.get(node)!;
          if (node === 'i' || node === 'ImaginaryUnit'){
            if(expression.complexMode)return complex(0,1);
            fail('domain-error', 'Комплексне значення у real mode.', { path, reason: 'complex-in-real' });
          }
          if (Object.hasOwn(REAL_CONSTANTS, node)) return REAL_CONSTANTS[node];
          if (!scope.has(node)) fail('unknown-symbol', 'Не передано числове значення символу.', { path, symbol: node });
          return scope.get(node)!;
        }
        if (!Array.isArray(node)) return Number((node as { num: string }).num);
        const [operator, ...args] = node;
        if(operator==='AnalysisFault')fail('domain-error',args[0] as string,{reason:args[1] as string});
        if(operator==='distributionliteral'){
          const d:unknown=JSON.parse(args[0] as string);
          if(!isDistribution(d))fail('invalid-type','Некоректне числове представлення розподілу.');
          return d;
        }
        if(operator==='randomkeyed'){
          const meta=randomMetadata(args[0] as string),method=args[1] as 'random'|'samplerandom';
          const evaluate=()=>args.slice(2).map((a,i)=>walk(a,[...path,i+3]));
          const a=analysisDepth;
          let sample:RandomValue|undefined;
          try{
            analysisDepth++;
            sample=options.random?.(meta,method,evaluate,charge,tableProbeDepth>0)??meta.sample;
          }finally{analysisDepth=a;}
          if(!sample)fail('invalid-input','Натисніть «Створити вибірку», щоб зберегти випадкові значення.',{reason:'unrealized-random'});
           collectionsSeen=true;
           if(sample.scalar){selected.set(node,randomElementAst(sample.values[0]));return sample.values[0];}
          const output=makeList(sample.values,sample.values.map((_,i)=>JSON.stringify([meta.owner,meta.site,i])),collectionMeter.check);
          origins.set(output,sample.values.map(randomElementAst));
          return output;
        }
        if(isStatisticalAnalysis(operator))return stage(node as RealAst,()=>statisticalOperation(operator as import('./analysis/statistical-operators.ts').StatisticalOperator,args.map((arg,i)=>walk(arg,[...path,i+1])),charge));
        if(operator==='ScopedWith'){
          const value=walk(args[2],[...path,3]),tree=exactAst(args[2]);
          collectionsSeen=true;
          return local(args[0] as string,value,tree,()=>{
            const result=walk(args[1],[...path,2]);
            // Exact exponent provenance uses the evaluated lexical source, not
            // a Float64 re-encoding of its value.
            selected.set(node,exactAst(args[1]));
            return result;
          });
        }
        if(operator==='Differentiate'){
          const [name,body,arg]=args,binder=name as string;
          const x=arg===undefined?scalarValue(walk(name,path)):scalarValue(walk(arg,path));
          const symbolic=symbolicDerivative(body,binder,charge);
          const result=derivative(t=>sample(binder,t,body,path),x,symbolic===undefined?undefined:()=>sample(binder,x,symbolic,path));
          if(options.trace)options.trace.checks.push(node as RealAst);
          return result;
        }
        if(operator==='Integral'||operator==='SumOver'||operator==='ProductOver'){
          const [name,body,lower,upper]=args;
          return stage(node as RealAst,()=>{
            const endpoint=(tree:RealAst)=>operator==='Integral'&&Array.isArray(tree)&&tree[0]==='Unbounded'
              ?tree[1]===-1?-Infinity:Infinity:scalarValue(walk(tree,path));
            const lo=endpoint(lower),hi=endpoint(upper),f=(x:number)=>sample(name as string,x,body,path);
            return operator==='Integral'?integrate(f,lo,hi,charge):aggregate(operator==='ProductOver',lo,hi,f,charge);
          });
        }
        if(operator==='Recursive'){
          const [name,body,arg]=args;
          return stage(node as RealAst,()=>recurrence(scalarValue(walk(arg,path)),(n,call)=>{
            recursions.push(call);try{return sample(name as string,n,body,path);}finally{recursions.pop();}
          },charge));
        }
        if(operator==='Recur'){
          const recur=recursions.at(-1);if(!recur)fail('invalid-input','Рекурсивний виклик поза визначенням.');
          return recur(scalarValue(walk(args[0],path)));
        }
        if(operator==='FitModel'){
          const [px,py,binder,...tail]=args,model=tail.pop()!,names=tail as string[];
          return stage(node as RealAst,()=>{
            const x=walk(px,path),y=walk(py,path);
            if(typeof x==='number'||x.kind!=='list'||typeof y==='number'||y.kind!=='list')fail('invalid-type','Регресія потребує два числові списки.');
            const fit=(x:number,p:readonly number[])=>{
              const bind=(i:number):GeometryValue=>i===names.length?walk(model,path):local(names[i],p[i],{num:String(p[i])},()=>bind(i+1));
              return scalarValue(local(binder as string,x,{num:String(x)},()=>bind(0)));
            };
            return regress(regressionPairs(x,y),names,fit,affineDegree(model,new Set(names))<=1,charge);
          });
        }
        if(operator==='TableScope'){
          const context={extents:new Map<string,number>(),read:new Set<string>()};columnExtentScopes.push(context);
          try{
            for(let pass=0;pass<=4096;pass++){
              charge();const before=JSON.stringify([[...context.extents],[...context.read]]);let value:GeometryValue|undefined,failure:MathFailure|undefined;
              try{value=walk(args[0],[...path,1]);}catch(error){if(!(error instanceof MathFailure)||!['domain-error','nonfinite-result','invalid-type'].includes(error.diagnostic.code))throw error;failure=error;}
              tableProbeDepth++;
              try{for(let i=1;i<args.length;i++){
                const probe=args[i];if(!Array.isArray(probe)||!['Column','ColumnFormula'].includes(probe[0]))fail('invalid-input','Некоректне джерело розміру таблиці.');
                const table=(JSON.parse(probe[1] as string) as [string,string[]])[0];if(!context.read.has(table))continue;
                try{walk(args[i],[...path,i+1]);}catch(error){if(!(error instanceof MathFailure)||!['domain-error','nonfinite-result','invalid-type'].includes(error.diagnostic.code)&&!(error.diagnostic.code==='invalid-input'&&error.diagnostic.reason==='unrealized-shuffle'))throw error;}
              }}finally{tableProbeDepth--;}
              if(JSON.stringify([[...context.extents],[...context.read]])!==before)continue;
              if(failure)throw failure;
              selected.set(node,exactAst(args[0]));return value!;
            }
            fail('operation-budget','Кількість рядків локальної таблиці не стабілізувалася.',{reason:'table-extent-cycle'});
          }finally{columnExtentScopes.pop();}
        }
        if(operator==='ColumnFormula'){
          collectionsSeen=true;const data=JSON.parse(args[0] as string) as [string,string[]],keys=readColumnKeys(args[0] as string,data[1].length),input=walk(args[1],[...path,2]),values:ListElement[]=[],keptKeys:string[]=[],trees:RealAst[]=[],positions:number[]=[];
          if(typeof input!=='number'&&input.kind!=='list')fail('invalid-type','Формула стовпця потребує числа або числового списку.');
          if(typeof input!=='number'&&(input.elementType==='point'||input.elementType==='color'))fail('invalid-type','Формула стовпця має давати числа.');
          const context=columnExtentScopes.at(-1),extent=context?.extents;context?.read.add(data[0]);const length=Math.max(keys.length,extent?.get(data[0])??0,typeof input==='number'?0:input.slots?.length??input.values.length);extent?.set(data[0],length);if(length>4096)fail('operation-budget','Формула стовпця перевищує 4096 рядків.');
          const index=typeof input!=='number'?new Map((input.slots?.positions??input.values.map((_,i)=>i)).map((position,i)=>[position,i])):undefined;
          for(let position=0;position<length;position++){
            charge();const i=index?.get(position);if(typeof input!=='number'&&i===undefined)continue;
            values.push(typeof input==='number'?input:input.values[i!]);keptKeys.push(keys[position]??JSON.stringify([data[0],'virtual',position]));positions.push(position);trees.push(typeof input==='number'?exactAst(args[1]):elementAst(input,i!));
          }
          const output=makeList(values,keptKeys,collectionMeter.check,'scalar',{length,positions,...(typeof input!=='number'&&input.slots?.errors?{errors:input.slots.errors}:{})});origins.set(output,trees);return output;
        }
        if(operator==='Column'){
          collectionsSeen=true;const values:ListElement[]=[],keys:string[]=[],trees:RealAst[]=[],positions:number[]=[],errors:{position:number;diagnostic:Diagnostic}[]=[],sourceKeys=readColumnKeys(args[0] as string,args.length-1);
          for(let i=1;i<args.length;i++){
            charge();const body=args[i];if(Array.isArray(body)&&body[0]==='AbsentCell')continue;
            try{const value=walk(body,[...path,i+1]);if(typeof value!=='number')fail('invalid-type','Комірка стовпця має містити число.');
              values.push(value);keys.push(sourceKeys[i-1]);trees.push(exactAst(body));positions.push(i-1);
            }catch(error){if(!(error instanceof MathFailure)||!['domain-error','nonfinite-result','invalid-type'].includes(error.diagnostic.code))throw error;errors.push({position:i-1,diagnostic:error.diagnostic});}
          }
          const namespace=(JSON.parse(args[0] as string) as [string,string[]])[0],context=columnExtentScopes.at(-1),extent=context?.extents;context?.read.add(namespace);const length=Math.max(args.length-1,extent?.get(namespace)??0);extent?.set(namespace,length);
          const output=makeList(values,keys,collectionMeter.check,'scalar',{length,positions,errors});origins.set(output,trees);return output;
        }
        if(operator==='For'||operator==='KeyedFor'){
          collectionsSeen=true;const offset=operator==='KeyedFor'?1:0,namespace=offset?args[0] as string:JSON.stringify([expression.source,JSON.stringify(path)]),body=args[offset],bindings=args.slice(offset+1) as readonly (readonly RealAst[])[];
          const values:ListElement[]=[],keys:string[]=[],trees:RealAst[]=[],choices:string[]=[];
          let column:NumericList|undefined,position=0,flattened=false,firstFailure:MathFailure|undefined;const positions:number[]=[],errors:{position:number;diagnostic:Diagnostic}[]=[];
          const push=(value:GeometryValue,tree:RealAst,key:string)=>{charge();if(values.length>=4096)fail('operation-budget','Результат for перевищує 4096 елементів.');if(typeof value!=='number'&&value.kind!=='point'&&value.kind!=='color')fail('invalid-type','for утворює числа або точки.');values.push(value);trees.push(tree);keys.push(key);if(column&&!flattened)positions.push(position);};
          const enumerate=(index:number):void=>{
            charge();if(index===bindings.length){const value=walk(body,[...path,offset+1]);
              if(typeof value!=='number'&&value.kind==='list'){flattened=true;value.values.forEach((element,i)=>push(element,elementAst(value,i),generatorKey(namespace,[...choices,value.keys[i]])));}
              else push(value,exactAst(body),generatorKey(namespace,choices));return;
            }
            const binding=bindings[index],name=binding[1] as string,source=binding[2];let input:GeometryValue;
            if(Array.isArray(source)&&(source[0]==='Interval'||source[0]==='KeyedInterval')){
              const shift=source[0]==='KeyedInterval'?2:1,site=shift===2?source[1] as string:JSON.stringify([expression.source,path,index]),endpoint=(tree:RealAst)=>Array.isArray(tree)&&tree[0]==='Unbounded'?tree[1]===-1?-Infinity:Infinity:scalarValue(walk(tree,[...path,offset+2+index,2]));
              const min=endpoint(source[shift]),max=endpoint(source[shift+1]),minClosed=source[shift+2]==='True',maxClosed=source[shift+3]==='True';
              if(min>max||min===max&&(!minClosed||!maxClosed||!Number.isFinite(min)))return;
              if(options.collectIntervals){charge();if(options.collectIntervals.length>=4096)fail('operation-budget','Перевищено кількість інтервалів for.');options.collectIntervals.push({site,min,max,minClosed,maxClosed});return;}
              const parameter=options.continuous;if(!parameter||parameter.site!==site)fail('invalid-type','Неперервний інтервал for потребує штатного sampler.',{reason:'continuous-interval'});
              if(!Number.isFinite(parameter.value))fail('nonfinite-number','Семпл параметра не є скінченним.');
              const inside=(minClosed?parameter.value>=min:parameter.value>min)&&(maxClosed?parameter.value<=max:parameter.value<max);
              if(options.trace){if(Number.isFinite(min)){const test:RealAst=[minClosed?'GreaterEqual':'Greater',parameter.symbolic,min];traceGuard((minClosed?parameter.value>=min:parameter.value>min)?test:['Not',test]);}if(Number.isFinite(max)){const test:RealAst=[maxClosed?'LessEqual':'Less',parameter.symbolic,max];traceGuard((maxClosed?parameter.value<=max:parameter.value<max)?test:['Not',test]);}}
              if(!inside)return;
              const list=makeList([parameter.value],[site+'#0'],collectionMeter.check,'scalar');origins.set(list,[parameter.symbolic]);input=list;
            }else input=walk(source,[...path,offset+2+index,2]);
            if(typeof input==='number'||input.kind!=='list')fail('invalid-type','Скінченний for потребує списку для кожної локальної змінної.');
            if(bindings.length===1&&input.slots){column=input;errors.push(...input.slots.errors??[]);}
            const oldValue=valueScope.get(name),oldNumber=scope.get(name),oldTree=symbolicScope.get(name);
            try{for(let i=0;i<input.values.length;i++){charge();const value=input.values[i];valueScope.set(name,value);if(typeof value==='number')scope.set(name,value);else scope.delete(name);symbolicScope.set(name,elementAst(input,i));choices.push(input.keys[i]);if(column)position=input.slots!.positions[i];
              try{enumerate(index+1);}catch(error){if(!column||flattened||!(error instanceof MathFailure)||!['domain-error','nonfinite-result'].includes(error.diagnostic.code))throw error;firstFailure??=error;errors.push({position,diagnostic:error.diagnostic});}finally{choices.pop();}}}
            finally{if(oldValue===undefined)valueScope.delete(name);else valueScope.set(name,oldValue);if(oldNumber===undefined)scope.delete(name);else scope.set(name,oldNumber);if(oldTree===undefined)symbolicScope.delete(name);else symbolicScope.set(name,oldTree);}
          };
          enumerate(0);if(flattened&&firstFailure)throw firstFailure;const output=makeList(values,keys,collectionMeter.check,'empty',column&&!flattened?{length:column.slots!.length,positions,errors}:undefined);origins.set(output,trees);return output;
        }
        if(operator==='Range'||operator==='KeyedRange'){
          collectionsSeen=true;const offset=operator==='KeyedRange'?1:0,elements=args.slice(offset),numeric=elements.map((arg,i)=>scalarValue(walk(arg,[...path,offset+i+1]))),trees=elements.map(exactAst),range=realizeRange(trees,numeric,proof,scope,limits,charge),namespace=offset?args[0] as string:JSON.stringify([expression.source,JSON.stringify(path)]);
          if(options.trace){traceGuard([range.stepValue>0?'Greater':'Less',range.step,0]);if(range.count){traceGuard([range.stepValue>0?'LessEqual':'GreaterEqual',range.origins.at(-1)!,range.end]);traceGuard([range.stepValue>0?'Greater':'Less',['ProgressionTerm',trees[0],range.step,range.count],range.end]);}else traceGuard([range.stepValue>0?'Greater':'Less',trees[0],range.end]);}
          const output=makeList(range.values,range.values.map((_,i)=>namespace+'#'+i),collectionMeter.check,'scalar');origins.set(output,range.origins);return output;
        }
        if(operator==='KeyedList'){collectionsSeen=true;const elements=args.slice(1),values=elements.map((arg,i)=>walk(arg,[...path,i+2])),namespace=args[0] as string,output=makeList(values as readonly ListElement[],values.map((_,i)=>namespace+'#'+i),collectionMeter.check);origins.set(output,elements.map(exactAst));return output;}
        if(operator==='KeyedShuffle'){
          collectionsSeen=true;const input=walk(args[1],[...path,2]);if(typeof input==='number'||input.kind!=='list')fail('invalid-type','shuffle потребує список.');
          let order:readonly string[]|undefined;
          if(options.shuffle)order=options.shuffle(args[0] as string,input,collectionMeter,tableProbeDepth>0);
          else{const metadata=JSON.parse(args[0] as string) as unknown[];if(!Array.isArray(metadata)||metadata.length!==3)fail('invalid-input','Некоректні дані shuffle.');order=copyShuffleOrders(metadata[2]).find(entry=>sameShuffleKeys(entry.order,input.keys))?.order;}
          if(!order)fail('invalid-input','Натисніть «Перемішати», щоб зберегти фактичну перестановку.',{reason:'unrealized-shuffle'});
          const result=applyStoredShuffle(input,order,collectionMeter),output=result.value as NumericList;
          origins.set(output,result.origins!.map(origin=>elementAst(input,origin.index)));return output;
        }
        if(operator==='ConditionValue')return conditionValue(args[0],[...path,1]);
        if(operator==='Which'){
          if(args.length%2!==0)fail('invalid-arity','Непарні гілки piecewise.',{path});
          for(let i=0;i<args.length;i+=2){const holds=condition(args[i],[...path,i+1]);if(options.trace){const tree=exactAst(args[i]);traceGuard(holds?tree:['Not',tree]);}if(holds){const value=walk(args[i+1],[...path,i+2]);if(options.trace||collectionsSeen)selected.set(node,exactAst(args[i+1]));return value;}}
          fail('domain-error','Жодна умова piecewise не виконана.',{path,reason:'piecewise-domain'});
        }
        if(operator==='Restrict'){
          const input=walk(args[0],[...path,1]);
          if(typeof input!=='number'&&input.kind==='list'){
            if(input.elementType!=='scalar'&&input.elementType!=='empty')fail('invalid-type','Restriction потребує числового списку.');
            const values:ListElement[]=[],keys:string[]=[],trees:RealAst[]=[],positions:number[]=[],old=scope.get('y'),had=scope.has('y'),previousSymbolic=symbolicScope.get('y');
            try{for(let i=0;i<input.values.length;i++){charge();const value=input.values[i] as number,tree=elementAst(input,i);scope.set('y',value);if(options.trace)symbolicScope.set('y',tree);const holds=condition(args[1],[...path,2]);if(options.trace){const test=exactAst(args[1]);traceGuard(holds?test:['Not',test]);}if(holds){values.push(value);keys.push(input.keys[i]);trees.push(tree);positions.push(input.slots?.positions[i]??i);}}}
            finally{if(had)scope.set('y',old!);else scope.delete('y');if(previousSymbolic)symbolicScope.set('y',previousSymbolic);else symbolicScope.delete('y');}
            const output=makeList(values,keys,collectionMeter.check,input.elementType,input.slots?{...input.slots,positions}:undefined);origins.set(output,trees);return output;
          }
          const value=scalarValue(input),old=scope.get('y'),had=scope.has('y');scope.set('y',value);
          const previousSymbolic=symbolicScope.get('y');if(options.trace)symbolicScope.set('y',exactAst(args[0]));
          try{const holds=condition(args[1],[...path,2]);if(options.trace)traceGuard(exactAst(args[1]));if(!holds)fail('domain-error','Значення поза обмеженням області.',{path,reason:'restriction'});return value;}
          finally{if(had)scope.set('y',old!);else scope.delete('y');if(previousSymbolic)symbolicScope.set('y',previousSymbolic);else symbolicScope.delete('y');}
        }
        if(isConditionOperator(operator))fail('invalid-type','Boolean не є scalar-числом.',{path});
        const typed = args.map((arg, i) => walk(arg, [...path, i + 1]));
        if (operator === 'Delimiter'){if(options.trace||collectionsSeen)selected.set(node,exactAst(args[0]));return typed[0];}
        if (operator === 'WithArguments'){if(options.trace||collectionsSeen)selected.set(node,exactAst(args.at(-1)!));return typed[typed.length-1];}
        if(operator==='List'){
          collectionsSeen=true;const output=makeList(typed as readonly ListElement[],typed.map((_,i)=>JSON.stringify([path,i])),collectionMeter.check);origins.set(output,args.map(exactAst));return output;
        }
        if(operator==='Shuffle')fail('invalid-input','Перемішування потребує збереженої фактичної перестановки.',{reason:'unrealized-shuffle'});
        if(operator==='At'||operator==='Join'||operator==='Sort'||operator==='Unique'||operator==='Repeat'){
          let result:import('./collections.ts').CollectionResult;
          try{result=collectionOperation(operator,typed,collectionMeter);}
          catch(error){
            if(options.trace&&error instanceof MathFailure&&error.diagnostic.code==='domain-error'&&(operator==='At'||operator==='Repeat')){
              const selector=typed[1],list=typed[0] as NumericList,candidates=typeof selector==='number'?[{value:selector,tree:exactAst(args[1])}]:selector.kind==='list'?selector.values.map((value,i)=>({value:value as number,tree:elementAst(selector,i)})):[];
              for(const {value,tree} of candidates){const lower=operator==='At'?1:0,upper=operator==='At'?list.values.length:Number.MAX_SAFE_INTEGER;
                const invalid:RealAst|undefined=value<lower?['Less',tree,lower]:value>upper?['Greater',tree,upper]:!Number.isSafeInteger(value)?['NotEqual',tree,['Floor',tree]]:undefined;
                if(invalid){traceGuard(invalid);options.trace.domainFailure=true;break;}
              }
            }
            throw error;
          }
          traceCollection(operator,typed,args,result);
          if(result.origins){const output=result.value as NumericList;origins.set(output,result.origins.map(origin=>elementAst(typed[origin.argument] as NumericList,origin.index)));}
          if(result.scalarOrigin)selected.set(node,elementAst(typed[result.scalarOrigin.argument] as NumericList,result.scalarOrigin.index));
          return result.value;
        }
        if(isCollectionOperator(operator)&&operator!=='ProgressionTerm')fail('invalid-type','Синтаксичний вузол генератора не є значенням.');
        return apply(operator,typed,args,path);
      }
      // A trusted pair wrapper shares validation, deadline, operation and exact
      // proof meters across both coordinates; scalar semantics stay unchanged.
      const value = pair ? (ast as readonly RealAst[]).slice(1).map((node, i) => walk(node, [i + 1])) : [walk(ast, [])];
      checkTime(deadline);
      if(options.trace&&value.length===1&&typeof value[0]==='number')options.trace.scalar=exactAst(ast);
      if(options.trace&&value.length===1&&typeof value[0]!=='number'&&value[0].kind==='point')options.trace.point=exactAst(ast);
      if(options.trace&&value.length===1&&typeof value[0]!=='number'&&value[0].kind==='list')options.trace.elements=origins.get(value[0]);
      return value;
    });
  }

  function evaluate(expression: RealExpression, bindings: NumericBindings = {}, budget: Partial<Limits> = {},options:RuntimeOptions={}): Result<number> {
    const result = evaluateTrees(expression, bindings, budget,false,options);
    return result.ok ? guarded(()=>scalarValue(result.value[0])) : result;
  }

  function evaluateCoordinates(source: string, coordinates: readonly [RealAst, RealAst], budget: Partial<Limits> = {}, bindings:NumericBindings={}): Result<readonly [number, number]> {
    return guarded(() => {
      if (!Array.isArray(coordinates) || coordinates.length !== 2) fail('invalid-arity', 'Точка потребує рівно двох координат.');
      const result = evaluateTrees({ source, rawAst: ['WithArguments', ...coordinates], symbols: [] }, bindings, budget, true);
      if (!result.ok) throw new MathFailure(result.diagnostic.code, result.diagnostic.message, result.diagnostic);
      return [scalarValue(result.value[0]), scalarValue(result.value[1])] as const;
    });
  }

  function evaluateSource(source: string, bindings: NumericBindings = {}, budget: Partial<Limits> = {}): Result<number> {
    const start = performance.now();
    const parsed = adapter.parse(source, budget);
    if (!parsed.ok) return parsed;
    // One end-to-end time budget, rather than a fresh full allowance after parse.
    const result = guarded(() => {
      const limits = resolveLimits(budget);
      const remaining = Math.floor(limits.maxTimeMs - (performance.now() - start));
      if (remaining < 1) fail('time-budget', 'Перевищено час розбору й обчислення.');
      return evaluate(parsed.value, bindings, { ...limits, maxTimeMs: remaining });
    });
    return result.ok ? result.value : result;
  }
  return Object.freeze({traceValue(expression:RealExpression,bindings:NumericBindings={},budget:Partial<Limits>={},options:RuntimeOptions={}){const trace:RuntimeTrace={checks:[],guards:[]},result=evaluateTrees(expression,bindings,budget,false,{...options,trace});return {result:result.ok?{ok:true as const,value:result.value[0]}:result,trace};}, evaluateValue(expression:RealExpression,bindings:NumericBindings={},budget:Partial<Limits>={},options:RuntimeOptions={}):Result<GeometryValue>{const result=evaluateTrees(expression,bindings,budget,false,options);return result.ok?{ok:true,value:result.value[0]}:result;}, parse: adapter.parse, evaluate, evaluateSource, evaluateCoordinates, evaluateCondition(expression:RealExpression,bindings:NumericBindings={},budget:Partial<Limits>={},options:RuntimeOptions={}){const result=evaluate({...expression,rawAst:['Which',expression.rawAst,1,'True',0]},bindings,budget,options);return result.ok?{ok:true as const,value:result.value===1}:result;} });
}
