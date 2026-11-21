import {COLOR_NAMES,isColorOperator} from './color-operators.ts';
import {readColumnKeys} from './column-slots.ts';
import {generatorBinder} from './generator-operators.ts';
import {COLLECTION_NAMES,isCollectionOperator} from './collections-operators.ts';
import { GEOMETRY_NAMES, isGeometryOperator } from './geometry.ts';
import {parseGeneratorSource} from '../calculator/syntax/generators.ts';
import { lowerAngleMode } from './angle-mode.ts';
import { isScalarFunction, SCALAR_NAMES } from './catalog/scalar.ts';
import { ComputeEngine, isFunction, isSymbol } from '@cortex-js/compute-engine';
import type { Expression } from '@cortex-js/compute-engine';
import {
  checkTime, fail, guarded, REAL_CONSTANTS, REAL_LIMITS, REAL_OPERATORS, resolveLimits,
} from './contract.ts';
import type { Limits, RealAst, RealExpression, RealOperator, Result } from './contract.ts';
import { prepareRealSource } from '../calculator/syntax/real-source.ts';
import { normalizeSymbol } from './symbols.ts';
import { ACTIVATIONS, isActivationName } from './activations.ts';
import { COMPLEX_NAMES } from './complex.ts';
import {isStatisticalOperator} from './analysis/statistical-operators.ts';
import {randomMetadata} from './analysis/random-state.ts';
import {DISTRIBUTION_LITERAL_UNITS} from './analysis/distributions/discrete.ts';

export const COMPUTE_ENGINE_VERSION = '0.131.3';
const numericLiteral = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const typeSymbols = new Set(['Nothing', 'Undefined']);
const nonfiniteSymbols = new Set(['NaN', 'PositiveInfinity', 'NegativeInfinity', 'ComplexInfinity']);
const extendedNames:Readonly<Record<string,string>>=Object.freeze({...COMPLEX_NAMES,measurementValue:'MeasurementValue',measurementError:'MeasurementError'});
const internalAnalysis=new Set(['ScopedWith','Differentiate','Integral','SumOver','ProductOver','Recursive','Recur','FitModel','FitParameter','MeasurementLiteral','AnalysisFault','PrimeCall','PrimeFunction','Regression']);
const endpoint=(x:unknown):unknown=>x==='PositiveInfinity'?['Unbounded',1]:x==='NegativeInfinity'||Array.isArray(x)&&x[0]==='Negate'&&x[1]==='PositiveInfinity'?['Unbounded',-1]:x;
function analysisSyntax(op:string,children:unknown[]):unknown{
  const [body,range]=children;
  if(op==='Apply'&&Array.isArray(body)&&body[0]==='Derivative'&&body[2]===1&&children.length===2)
    return ['PrimeCall',body[1],range];
  if(op==='Apply'&&Array.isArray(body)&&body[0]==='PrimeFunction'&&children.length===2)
    return ['PrimeCall',body[1],range];
  if(op==='Derivative'&&(children.length===1||range===1)&&typeof body==='string')return ['PrimeFunction',body];
  if(op==='D'&&children.length>=2&&children.length<=3)return ['Differentiate',range,body,...children.slice(2)];
  if(['Integrate','Sum','Product'].includes(op)&&children.length===2&&Array.isArray(range)&&range[0]==='Tuple'&&range.length===4)
    return [op==='Integrate'?'Integral':op==='Sum'?'SumOver':'ProductOver',range[1],body,
      op==='Integrate'?endpoint(range[2]):range[2],op==='Integrate'?endpoint(range[3]):range[3]];
  return [op,...children];
}

/** Read the original raw operator/operand tree. Numeric-leaf metadata retains
 * exact lexical numbers, not machine-rounded `num`, before AST validation.
 */
function fromEngineRaw(raw: Expression, limits: Limits, deadline: number,colors=true,statistics=colors): unknown {
  let nodes = 0;
  function walk(node: Expression, depth: number): unknown {
    checkTime(deadline);
    if (++nodes > limits.maxNodes) fail('node-budget', 'Перевищено розмір дерева.');
    if (depth > limits.maxDepth) fail('depth-budget', 'Перевищено глибину дерева.');
    if (node.operator === 'Error') fail('syntax-error', 'Незавершений або некоректний вираз.');
    if (isFunction(node)) {
      if(internalAnalysis.has(node.operator))fail('unsupported-node','Службовий вузол аналізу не є джерельним оператором.');
      if(!colors&&(isColorOperator(node.operator)||Object.hasOwn(COLOR_NAMES,node.operator)))fail('unsupported-node','Color function не належить попередньому синтаксичному профілю.');
      if (node.ops.length > limits.maxNodes - nodes) fail('node-budget', 'Перевищено розмір дерева.');
       const local=node.operator.startsWith('nnlabStat')?node.operator.slice(9):undefined;
       if((local!==undefined&&(!statistics||!isStatisticalOperator(local)||local==='randomkeyed'||local==='distributionliteral'))||isStatisticalOperator(node.operator))
         fail('unsupported-node','Статистичний оператор потребує чинного синтаксичного профілю.');
       const op:string=local??(node.operator==='RandomShuffle'?'Shuffle':node.operator==='nnlabPermutation'?'Permutation':node.operator==='Choose'?'Binomial':COLOR_NAMES[node.operator]??SCALAR_NAMES[node.operator]??GEOMETRY_NAMES[node.operator]??COLLECTION_NAMES[node.operator]??extendedNames[node.operator]??node.operator);
       const children=node.ops.map(arg=>walk(arg,depth+1));
       if(op==='chisqtest'&&children.length===1&&Array.isArray(children[0])&&children[0][0]==='List'&&children[0].slice(1).every(row=>Array.isArray(row)&&row[0]==='List'))
         return [op,...children[0].slice(1)];
      if(op==='At'&&children.length>2)return ['At',children[0],['List',...children.slice(1)]];
      const comparison=(name:unknown)=>['Less','LessEqual','Greater','GreaterEqual','Equal','NotEqual'].includes(String(name));
      if(comparison(op)&&children.some(c=>Array.isArray(c)&&comparison(c[0]))){
        const tests:unknown[]=[];
        const ends=children.map(c=>{if(Array.isArray(c)&&comparison(c[0])){tests.push(c);return [c[1],c.at(-1)];}return [c,c];});
        for(let i=1;i<ends.length;i++)tests.push([op,ends[i-1][1],ends[i][0]]);
        return ['And',...tests];
      }
      return colors?analysisSyntax(op,children):[op,...children];
    }
    if (isSymbol(node)) return node.symbol;
    // Serialize ONLY a numeric leaf. Serializing an entire tree may rewrite
    // nodes (e.g. Power -> Square or numeric Negate), changing raw budgets.
    const object = node.toMathJson({ metadata: ['latex'], shorthands: [], exclude: [] }) as Record<string, unknown>;
    if (typeof object.num === 'string') {
      let literal = typeof object.latex === 'string' ? object.latex.replace(/\\[,;! ]|\s/g, '') : object.num;
      const scientific = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\\(?:cdot|times)10\^(?:\{([+-]?\d+)\}|([+-]?\d+))$/.exec(literal);
      if (scientific) literal = `${scientific[1]}e${scientific[2] ?? scientific[3]}`;
      if (!numericLiteral.test(literal)) {
        if (['NaN', '+Infinity', '-Infinity'].includes(object.num)) return Number(object.num);
        fail('invalid-type', 'Непідтримуваний запис числового токена.');
      }
      // Safe integer tokens need no extra metadata; all others retain their
      // exact decimal spelling across structuredClone and later evaluations.
      if (/^[+-]?\d+$/.test(literal) && Number.isSafeInteger(Number(literal))) return Number(literal);
      return { num: literal };
    }
    return object;
  }
  return walk(raw, 0);
}

/** Validate and copy the ENTIRE raw tree before any box/canonical/N call.
 * Unknown MathJSON objects never reach CE. A fresh immutable tree also prevents
 * caller mutation and handles cyclic/oversized input with bounded recursion.
 */
export function validateRealAst(raw: unknown, limits: Limits, deadline: number): RealAst {
  // Bound traversal first, and find parser Error nodes even inside Sequence or
  // otherwise unsupported containers. A missing operand is a syntax error.
  const pending: { node: unknown; depth: number; path: readonly number[] }[] = [{ node: raw, depth: 0, path: [] }];
  let nodes = 0;
  while (pending.length) {
    const { node, depth, path } = pending.pop()!;
    checkTime(deadline);
    if (++nodes > limits.maxNodes) fail('node-budget', 'Перевищено розмір дерева.', { path });
    if (depth > limits.maxDepth) fail('depth-budget', 'Перевищено глибину дерева.', { path });
    if (Array.isArray(node)) {
      if (node[0] === 'Error') fail('syntax-error', 'Незавершений або некоректний вираз.', { path });
      if (node.length - 1 > limits.maxNodes - nodes - pending.length) fail('node-budget', 'Перевищено розмір дерева.', { path });
      for (let i = node.length - 1; i >= 1; i--) pending.push({ node: node[i], depth: depth + 1, path: [...path, i] });
    }
  }
  function walk(node: unknown, depth: number, path: readonly number[]): RealAst {
    checkTime(deadline);
    if (typeof node === 'number') {
      if (!Number.isFinite(node)) fail('nonfinite-number', 'Число не є скінченним.', { path });
      return node;
    }
    if (typeof node === 'string') {
      if (isColorOperator(node)||Object.hasOwn(COLOR_NAMES,node)||isCollectionOperator(node)||Object.hasOwn(COLLECTION_NAMES,node)||isGeometryOperator(node)||Object.hasOwn(GEOMETRY_NAMES,node)||isScalarFunction(node) || Object.hasOwn(SCALAR_NAMES,node)) fail('function-requires-call','Функцію потрібно викликати.',{symbol:node});
      if (isActivationName(node)) fail('function-requires-call', 'Функцію потрібно викликати з аргументом.', { symbol: node });
      if (nonfiniteSymbols.has(node)) fail('nonfinite-number', 'Число не є скінченним.', { path });
      if (typeSymbols.has(node)) fail('invalid-type', 'Потрібне дійсне число.', { path });
      if(node==='True'||node==='False')return node;
      const symbol = normalizeSymbol(node);
      if (!symbol) fail('invalid-symbol', 'Непідтримуване ім’я символу.', { path, symbol: node });
      return symbol;
    }
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      const object = node as Record<string, unknown>;
      if (Object.keys(object).length !== 1 || !Object.hasOwn(object, 'num') || typeof object.num !== 'string') {
        fail('invalid-type', 'Підтримуються лише числові MathJSON-об’єкти.', { path });
      }
      if (object.num.length > limits.maxSourceLength) fail('source-budget', 'Числовий токен перевищує ліміт.', { path });
      if (!numericLiteral.test(object.num)) fail('invalid-type', 'Непідтримуваний числовий токен.', { path });
      const value = Number(object.num);
      if (!Number.isFinite(value)) fail('nonfinite-number', 'Число не є скінченним.', { path });
      return Object.freeze({ num: object.num });
    }
    if (!Array.isArray(node) || typeof node[0] !== 'string') fail('invalid-type', 'Некоректний тип AST.', { path });
    const original = node[0];
    if (original === 'Error') fail('syntax-error', 'Незавершений або некоректний вираз.', { path });
    if(original==='Delimiter'&&Array.isArray(node[1])&&node[1][0]==='Sequence'){
      if(node[1].length!==3)fail('invalid-arity','Точка потребує двох координат.',{path});
      return Object.freeze(['Point',walk(node[1][1],depth+1,[...path,1]),walk(node[1][2],depth+1,[...path,2])]) as RealAst;
    }
    if (['Tuple', 'Sequence', 'Complex', 'String'].includes(original)) {
      fail('invalid-type', 'E2.3 приймає лише дійсні scalar-вирази.', { path, operator: original });
    }
    // InvisibleOperator is raw CE's scalar juxtaposition, not a user function.
    const operator = original === 'InvisibleOperator' ? 'Multiply' : original;
    const arity = isActivationName(operator) ? [ACTIVATIONS[operator].arity, ACTIVATIONS[operator].arity]
      : operator === 'WithArguments' ? [1, limits.maxNodes]
      : operator === 'Delimiter' ? [1, 1] : Object.hasOwn(REAL_OPERATORS, operator)
      ? REAL_OPERATORS[operator as RealOperator] : undefined;
    if (!arity) fail('unsupported-node', 'Цей вузол не підтримується E2.3.', { path, operator: original });
    if(operator==='Which'&&(node.length-1)%2!==0)fail('invalid-arity','Piecewise потребує пари condition/value.',{path});
    if (node.length - 1 < arity[0] || node.length - 1 > arity[1]) {
      fail('invalid-arity', 'Неправильна кількість аргументів.', { path, operator: original });
    }
    if(operator==='Column')readColumnKeys(node[1] as string,node.length-2);
    if(operator==='ColumnFormula'){let data:unknown;try{data=JSON.parse(node[1] as string);}catch{fail('invalid-input','Некоректні ключі формули стовпця.');}if(!Array.isArray(data)||!Array.isArray(data[1]))fail('invalid-input','Некоректні ключі формули стовпця.');readColumnKeys(node[1] as string,data[1].length);}
    if(operator==='For'||operator==='KeyedFor'){
      const offset=operator==='KeyedFor'?2:1,bindings:RealAst[]=[],names=new Set<string>();
      if(offset===2&&(typeof node[1]!=='string'||!node[1]||node[1].length>4096))fail('invalid-type','Некоректне походження генератора.');
      for(let i=offset+1;i<node.length;i++){const binding=node[i];if(!Array.isArray(binding)||binding[0]!=='Bind'||binding.length!==3)fail('invalid-type','for потребує локальні Bind nodes.');const name=generatorBinder(binding[1]);if(names.has(name))fail('invalid-symbol','Повторено локальну змінну for.');names.add(name);bindings.push(['Bind',name,walk(binding[2],depth+1,[...path,i,2])]);}
      return Object.freeze([operator,...(offset===2?[node[1] as string]:[]),walk(node[offset],depth+1,[...path,offset]),...bindings]) as RealAst;
    }
    if(operator==='Unbounded'&&(node[1]!==1&&node[1]!==-1))fail('invalid-type','Некоректний нескінченний endpoint.');
    if(['ScopedWith','Differentiate','Integral','SumOver','ProductOver','Recursive'].includes(operator)){
      const binder=generatorBinder(node[1]);
      if(operator==='Recursive'&&node.length!==4)fail('invalid-arity','Некоректний виклик рекурсії.');
      return Object.freeze([operator,binder,...node.slice(2).map((v,i)=>walk(v,depth+1,[...path,i+2]))]) as RealAst;
    }
    if(operator==='FitModel'){
      const names=node.slice(3,-1).map(generatorBinder);
      if(new Set(names).size!==names.length)fail('invalid-symbol','Повторено локальний параметр регресії.');
      return Object.freeze([operator,walk(node[1],depth+1,[...path,1]),walk(node[2],depth+1,[...path,2]),...names,walk(node.at(-1),depth+1,[...path,node.length-1])]) as RealAst;
    }
    if(operator==='AnalysisFault'){
      if(typeof node[1]!=='string'||!node[1]||node[1].length>1000||typeof node[2]!=='string'||node[2].length>128)
        fail('invalid-input','Некоректна діагностика аналізу.');
      return Object.freeze(['AnalysisFault',node[1],node[2]] as const);
    }
    if(operator==='distributionliteral'){
       if(typeof node[1]!=='string'||!node[1]||node[1].length>DISTRIBUTION_LITERAL_UNITS)fail('invalid-type','Некоректні дані розподілу.');
      return Object.freeze(['distributionliteral',node[1]] as const);
    }
    if(operator==='randomkeyed'){
      if(typeof node[1]!=='string'||node[1].length>200_000||(node[2]!=='random'&&node[2]!=='samplerandom')||
        node[2]==='random'&&node.length>5||node[2]==='samplerandom'&&node.length<4)fail('invalid-type','Некоректні дані випадкового вузла.');
      try{randomMetadata(node[1]);}catch{fail('invalid-type','Некоректні дані випадкового вузла.');}
      return Object.freeze([operator,node[1],node[2],...node.slice(3).map((v,i)=>walk(v,depth+1,[...path,i+3]))]) as RealAst;
    }
    if((operator==='Interval'||operator==='KeyedInterval')&&![node.at(-2),node.at(-1)].every(v=>v==='True'||v==='False'))fail('invalid-type','Інтервал потребує flags відкритих/закритих меж.');
    const operands: RealAst[] = [];
    if((operator==='ColumnFormula'||operator==='Column'||operator==='KeyedList'||operator==='KeyedShuffle'||operator==='KeyedRange'||operator==='KeyedInterval')){if(typeof node[1]!=='string'||!node[1]||node[1].length>(operator==='Column'||operator==='ColumnFormula'?1_000_000:operator==='KeyedShuffle'?200_000:4096))fail('invalid-type','Некоректне походження списку.');operands.push(node[1]);}
    for (let i = (operator==='ColumnFormula'||operator==='Column'||operator==='KeyedList'||operator==='KeyedShuffle'||operator==='KeyedRange'||operator==='KeyedInterval')?2:1; i < node.length; i++) operands.push(walk(node[i], depth + 1, [...path, i]));
    return Object.freeze([operator, ...operands]) as RealAst;
  }
  return walk(raw, 0, []);
}

export function symbolsIn(ast: RealAst): readonly string[] {
  const symbols = new Set<string>();
  function walk(node:RealAst,locals:ReadonlySet<string>):void{
    if(typeof node==='string'){if(!locals.has(node)&&!Object.hasOwn(REAL_CONSTANTS,node)&&!['i','ImaginaryUnit','True','False'].includes(node))symbols.add(node);return;}
    if(!Array.isArray(node))return;
    if(node[0]==='AnalysisFault'||node[0]==='distributionliteral')return;
    if(node[0]==='randomkeyed'){node.slice(3).forEach(n=>walk(n,locals));return;}
    if(node[0]==='For'||node[0]==='KeyedFor'){
      const offset=node[0]==='KeyedFor'?2:1,scope=new Set(locals);
      for(const binding of node.slice(offset+1) as readonly (readonly RealAst[])[]){walk(binding[2],scope);scope.add(binding[1] as string);}walk(node[offset],scope);return;
    }
    if(['ScopedWith','Differentiate','Integral','SumOver','ProductOver','Recursive'].includes(node[0])){
      walk(node[2],new Set([...locals,node[1] as string]));
      node.slice(3).forEach(arg=>walk(arg as RealAst,locals));return;
    }
    if(node[0]==='FitModel'){
      walk(node[1],locals);walk(node[2],locals);
      walk(node.at(-1)!,new Set([...locals,...node.slice(3,-1) as string[]]));return;
    }
    for(let i=['Column','ColumnFormula','KeyedList','KeyedShuffle','KeyedRange','KeyedInterval'].includes(node[0])?2:1;i<node.length;i++)walk(node[i],locals);
  }
  walk(ast,new Set());return Object.freeze([...symbols].sort());
}

/** The only production import/instance of CE. No MathLive engine, definitions,
 * ambient bindings, simplify(), compile(), eval() or user-provided callbacks.
 */
export function createEngineAdapter(angle:'radians'|'degrees'='radians') {
  const engine = new ComputeEngine({ precision: 'machine', tolerance: 0 });
  engine.iterationLimit = 1024;
  engine.recursionLimit = 128;

  /** Internal row parser. It returns inert raw data for E2.4's own whitelist;
   * neither declarations nor input callbacks are installed in the CE scope.
   * The host supplies data-only scalar identities; other allowed heads retain
   * call syntax, so the document classifier can diagnose unknown applications.
   */
  function parseRow(source: string, scalarSymbols: ReadonlySet<string>, budget: Partial<Limits> = {},legacy=false,preStatistics=false) {
    return guarded(() => {
      const limits = resolveLimits(budget);
      const deadline = performance.now() + limits.maxTimeMs;
      const latex = prepareRealSource(source, limits, deadline,legacy,preStatistics);
      const rawAst = lowerAngleMode(parseGeneratorSource(latex,(part,locals)=>{
        part=prepareRealSource(part,limits,deadline,legacy,preStatistics);
        const raw=engine.withTimeLimit({ms:Math.max(1,deadline-performance.now()),label:'nnlab:row-parse'},()=>engine.parse(part,{form:'raw',preserveLatex:true,resolveSymbol:name=>{
          if(/^nnlabScoped\d+$/.test(name))return {type:'real'};
           if(name==='nnlabPermutation'||isActivationName(name)||!legacy&&(name.startsWith('nnlabStat')||Object.hasOwn(extendedNames,name)||Object.hasOwn(SCALAR_NAMES,name)||Object.hasOwn(GEOMETRY_NAMES,name)||Object.hasOwn(COLOR_NAMES,name)||Object.hasOwn(COLLECTION_NAMES,name)))return {type:'function'};
          const symbol=normalizeSymbol(name);return symbol?{type:scalarSymbols.has(symbol)||locals.has(symbol)?'real':'function'}:undefined;
        }}));
        checkTime(deadline);if(!raw)fail('syntax-error','Порожній вираз.');return fromEngineRaw(raw,limits,deadline,!legacy,!legacy&&!preStatistics);
      },limits,deadline,legacy),angle);
      checkTime(deadline);
      return { source, rawAst };
    });
  }

  function parse(source: string, budget: Partial<Limits> = {}): Result<RealExpression> {
    return guarded(() => {
      const limits = resolveLimits(budget);
      const deadline = performance.now() + limits.maxTimeMs;
      const latex = prepareRealSource(source, limits, deadline);
      const tree=parseGeneratorSource(latex,(part,locals)=>{
        part=prepareRealSource(part,limits,deadline);
          const raw=engine.withTimeLimit({ms:Math.max(1,deadline-performance.now()),label:'nnlab:parse'},()=>engine.parse(part,{form:'raw',preserveLatex:true,resolveSymbol:name=>/^nnlabScoped\d+$/.test(name)||locals.has(name)?{type:'real'}:name==='nnlabPermutation'||name.startsWith('nnlabStat')||isActivationName(name)||Object.hasOwn(extendedNames,name)||Object.hasOwn(SCALAR_NAMES,name)||Object.hasOwn(GEOMETRY_NAMES,name)||Object.hasOwn(COLOR_NAMES,name)||Object.hasOwn(COLLECTION_NAMES,name)?{type:'function'}:undefined}));
        checkTime(deadline);if(!raw)fail('syntax-error','Порожній вираз.');return fromEngineRaw(raw,limits,deadline);
      },limits,deadline);
      const rawAst=validateRealAst(lowerAngleMode(tree,angle),limits,deadline);
      const symbols = symbolsIn(rawAst);
      checkTime(deadline);
      return Object.freeze({ source, rawAst, symbols });
    });
  }

  function operation(operator: RealOperator, values: readonly number[], timeMs: number): number {
    // Defensive boundary: even JS callers cannot submit arbitrary functions/types to CE.
    if(isGeometryOperator(operator)||isCollectionOperator(operator)||isStatisticalOperator(operator))fail('invalid-type','Оператор обчислюється типізованим runtime.');
    if (!Object.hasOwn(REAL_OPERATORS, operator)) fail('unsupported-node', 'Невідомий оператор.');
    const [min, max] = REAL_OPERATORS[operator];
    if (values.length < min || values.length > max) fail('invalid-arity', 'Неправильна кількість аргументів.');
    if (!values.every(value => typeof value === 'number' && Number.isFinite(value))) fail('invalid-type', 'Потрібні скінченні числа.');
    if (!Number.isFinite(timeMs) || timeMs <= 0 || timeMs > REAL_LIMITS.maxTimeMs) fail('invalid-budget', 'Недопустимий часовий ліміт.');
    if (operator === 'Power' && values[0] < 0) {
      fail('domain-error', 'Від’ємна основа потребує перевірки показника з raw AST.', { operator, reason: 'unproven-real-power' });
    }
    // Keep the hard guard here too: no direct adapter caller can request huge
    // exact integer powers before the engine reaches its cooperative deadline.
    if ((operator === 'Power' || operator === 'Root') && Math.abs(values[1]) > REAL_LIMITS.maxAbsExponent) {
      fail('operation-budget', 'Показник степеня або індекс кореня перевищує ліміт.', { operator });
    }
    if (operator === 'Power' && values[0] !== 0
      && values[1] * Math.log(Math.abs(values[0])) > Math.log(Number.MAX_VALUE)) {
      fail('nonfinite-result', 'Переповнення степеня.', { operator });
    }
    const result = engine.withTimeLimit({ ms: timeMs, label: 'nnlab:operation' }, () => {
      const boxed = engine.box([operator, ...values]);
      // Complex components can both underflow to zero during N(). Preserve the
      // domain/type of the operation before that numeric approximation too.
      if (boxed.type.is('complex')) fail('domain-error', 'Комплексний результат у real mode.', { operator, reason: 'complex-in-real' });
      return boxed.N();
    });
    if (result.im !== 0) {
      if (!Number.isFinite(result.im) || !Number.isFinite(result.re)) fail('nonfinite-result', 'Нескінченний результат.', { operator });
      fail('domain-error', 'Комплексний результат у real mode.', { operator, reason: 'complex-in-real' });
    }
    if (!Number.isFinite(result.re)) fail('nonfinite-result', 'Результат не є скінченним числом.', { operator });
    return result.re;
  }
  return Object.freeze({ parse, parseRow, operation });
}
