import {COLOR_NAMES} from '../../math/color-operators.ts';
import {COLLECTION_NAMES} from '../../math/collections-operators.ts';
import { GEOMETRY_NAMES } from '../../math/geometry.ts';
import { SCALAR_NAMES } from '../../math/catalog/registry.ts';
import { MathFailure, REAL_LIMITS } from '../../math/contract.ts';
import { DOCUMENT_LIMITS } from '../limits.ts';
import { ACTIVATION_NAMES } from '../../math/activations.ts';
import {normalizeAnalysisSource} from '../syntax/analysis-source.ts';
import {lowerStatisticalMembers} from '../syntax/statistical-source.ts';
import {statisticalSourceNames} from '../../math/analysis/statistical-operators.ts';

export type PasteResult = { ok: true; latex: string } | { ok: false; message: string };
const incomplete = 'Незавершений або непідтримуваний вираз у буфері. Вставлення скасовано.';
const ambiguous = 'Буфер містить кілька виразів або неоднозначні межі. Вставлення скасовано.';
const namedFunctions = [...ACTIVATION_NAMES,...Object.keys(SCALAR_NAMES),...Object.keys(GEOMETRY_NAMES),...Object.keys(COLOR_NAMES),...Object.keys(COLLECTION_NAMES),...statisticalSourceNames,'cases','measurementValue','measurementError','conj','conjugate','Re','Im','arg'];
const operators: ReadonlySet<string> = new Set(namedFunctions);
const constants = new Set(['pi', 'theta', 'alpha', 'beta', 'gamma']);

class SyntaxErrorInClipboard extends Error {}

/** Only the E2.2 input grammar. It validates every nested operand before any editor mutation. */
class ExpressionParser {
  private index = 0;
  private depth=0;
  private intervalEndpoints=false;
  private readonly source: string;
  private readonly latex: boolean;
  constructor(source: string, latex: boolean) { this.source = source; this.latex = latex; }

  private skip() { while (/\s/.test(this.source[this.index] ?? '')) this.index++; }
  private peek() { this.skip(); return this.source[this.index] ?? ''; }
  private take(value: string) {
    this.skip();
    if (!this.source.startsWith(value, this.index)) return false;
    this.index += value.length;
    return true;
  }
  private require(value: string) { if (!this.take(value)) throw new SyntaxErrorInClipboard(); }
  private command(): string {
    this.require('\\');
    const name = /^[A-Za-z]+/.exec(this.source.slice(this.index))?.[0];
    if (!name) throw new SyntaxErrorInClipboard();
    this.index += name.length;
    return name;
  }
  private startsPrimary(): boolean {
    const char = this.peek();
    if(/^(?:(?:for|with)(?![A-Za-z])|\\(?:operatorname|mathrm)\{(?:for|with)\}|\.\.\.|…|\\(?:ldots|dots|sim)(?![A-Za-z]))/.test(this.source.slice(this.index)))return false;
    if(char==='{'||/^(?:and|or)(?![A-Za-z])|^\\(?:land|lor|leq?|geq?|neq?)(?![A-Za-z])/.test(this.source.slice(this.index)))return false;
    if (this.latex && /^\\(?:right|cdot|times)(?![A-Za-z])/.test(this.source.slice(this.index))) return false;
    return !!char && (/[\p{L}\d.(\[{]/u.test(char) || (this.latex && char === '\\'));
  }
  parse(): string {
    const result = this.relation();
    if (this.peek()) throw new SyntaxErrorInClipboard();
    return result;
  }
  private relation(): string {
    let result=this.booleanAnd();
    while(this.take('or')||this.take('\\lor'))result+=`\\lor ${this.booleanAnd()}`;
    if(this.take('for')||this.take('\\operatorname{for}')||this.take('\\mathrm{for}')){result+=`\\operatorname{for} ${this.forClause()}`;while(this.take(','))result+=`,${this.forClause()}`;}
    if(this.take('with')||this.take('\\operatorname{with}')||this.take('\\mathrm{with}')){
      const bind=this.comparison();if(!bind.includes('='))throw new SyntaxErrorInClipboard();
      result+=`\\operatorname{with} ${bind}`;
    }
    if(this.take('~')||this.take('∼')||this.take('\\sim'))result+=`\\sim ${this.booleanAnd()}`;
    return result;
  }
  private forClause():string {
    const before=this.intervalEndpoints;this.intervalEndpoints=true;let clause:string;
    try{clause=this.comparison();}finally{this.intervalEndpoints=before;}
    if(!/[=<>]|\\(?:le|ge)/.test(clause))throw new SyntaxErrorInClipboard();
    if(clause.includes('\\infty')){
      const terms=clause.split(/\\(?:leq?|geq?)\s*|[<>]/);
      if(terms.length!==3||terms[1].includes('\\infty')||[terms[0],terms[2]].some(t=>t.includes('\\infty')&&!/^[+-]?\\infty$/.test(t.trim())))throw new SyntaxErrorInClipboard();
    }
    return clause;
  }
  private booleanAnd():string {
    let result=this.comparison();
    while(this.take('and')||this.take('\\land'))result+=`\\land ${this.comparison()}`;
    return result;
  }
  private restricted():string {
    let result=this.sum();
    while(this.take('{')){const condition=this.relation();this.require('}');result+=`\\left\\{${condition}\\right\\}`;}
    return result;
  }
  private comparison():string {
    let result=this.restricted(),assigned=false;
    while(true){const operator=['<=','>=','!=','\\leq','\\geq','\\neq','\\le','\\ge','\\ne','=','<','>','≤','≥'].find(op=>this.source.startsWith(op,this.index));
      if(!operator)break;if(operator==='='&&assigned)throw new SyntaxErrorInClipboard();if(operator==='=')assigned=true;
      this.index+=operator.length;
      const latex=operator==='<='||operator==='≤'?'\\le ':operator==='>='||operator==='≥'?'\\ge ':operator==='!='?'\\ne ':operator;
      result+=latex+this.restricted();
    }
    return result;
  }
  private sum(): string {
    let result = this.product();
    while (this.peek() === '+' || this.peek() === '-') {
      const op = this.source[this.index++];
      result += op + this.product();
    }
    return result;
  }
  private product(): string {
    let result = this.juxtaposition();
    while (this.peek() === '*' || this.peek() === '/' || (this.latex && /^(?:\\cdot|\\times)(?![A-Za-z])/.test(this.source.slice(this.index)))) {
      let op: string;
      if (this.latex && /^(?:\\cdot|\\times)(?![A-Za-z])/.test(this.source.slice(this.index))) {
        this.command(); op = '*';
      }
      else op = this.source[this.index++];
      const right = this.juxtaposition();
      result = op === '/' ? `\\frac{${result}}{${right}}` : `${result}\\cdot ${right}`;
    }
    return result;
  }
  private juxtaposition(): string {
    let result = this.unary();
    while (this.startsPrimary()) result += this.power();
    return result;
  }
  private unary():string{if(++this.depth>REAL_LIMITS.maxDepth)throw new SyntaxErrorInClipboard();try{return this.unaryBody();}finally{this.depth--;}}
  private unaryBody(): string {
    if (this.take('+')) return `+${this.unary()}`;
    if (this.take('-')) return `-${this.unary()}`;
    return this.power();
  }
  private power(): string {
    const start = this.index;
    let result = this.primary();
    if(this.take("'")||this.take('^{\\prime}')||this.take('^\\prime'))result+='^{\\prime}';
    while(this.take('['))result+=`[${this.groupBody(']')}]`;
    if (this.take('^')) {
      // Scientific notation is one numeric token, including its mantissa.
      // The exponent must apply to that whole token, not to its displayed 10^n.
      if (/^(?:\d+(?:\.\d+)?|\.\d+)[eE][+\-]?\d+$/.test(this.source.slice(start, this.index - 1).trim())) {
        result = `\\left(${result}\\right)`;
      }
      let sign = '';
      if (this.take('+')) sign = '+';
      else if (this.take('-')) sign = '-';
      const grouped = this.take('{');
      const body = grouped ? this.groupBody('}') : this.primary();
      const exponent = grouped && sign ? `${sign}\\left(${body}\\right)` : `${sign}${body}`;
      result += `^{${exponent}}`;
      if (this.peek() === '^') throw new SyntaxErrorInClipboard();
    }
    return result;
  }
  private delimitedBody(close:string,right=false,emptyList=false):string{
    const closing=()=>right?this.take('\\right'):this.peek()===close;
    if(emptyList&&closing()){this.require(close);return '';}
    let result=this.relation(),count=1;
    if(this.take(':'))result+=`:${this.relation()}`;
    const dots=()=>this.take('...')||this.take('…')||this.take('\\ldots')||this.take('\\dots');
    let range=false;
    while(this.take(',')){if(close===']'&&dots()){range=true;break;}result+=`,${this.relation()}`;count++;if(this.take(':'))result+=`:${this.relation()}`;}
    if(close===']'&&(range||dots())){if(count>2)throw new SyntaxErrorInClipboard();this.take(',');result+=`\\ldots ${this.relation()}`;}
    if(right)this.require('\\right');this.require(close);return result;
  }
  private groupBody(close:string,emptyList=false):string{return this.delimitedBody(close,false,emptyList);}
  private braced(): string { this.require('{'); return this.groupBody('}'); }
  private fractionArgument(): string {
    if (this.peek() === '{') return this.braced();
    const atom = this.peek();
    if (!/[\p{L}\d]/u.test(atom)) throw new SyntaxErrorInClipboard();
    this.index++;
    return atom;
  }
  private sqrtArgument(): string {
    if (this.peek() === '{') return this.braced();
    // Без braces аргумент LaTeX — один токен, а не ціле число, степінь
    // чи символ з індексом. Зокрема, \sqrt23 означає \sqrt{2}3.
    const atom = this.peek();
    if (/[\p{L}\d]/u.test(atom)) { this.index++; return atom; }
    // Командним токеном може бути лише самодостатня команда наявної граматики.
    // Її власні аргументи теж проходять рекурсивний розбір і перевірку.
    const name = /^\\([A-Za-z]+)/.exec(this.source.slice(this.index))?.[1];
    if (name && (name === 'sqrt' || name === 'frac' || constants.has(name))) return this.primary();
    throw new SyntaxErrorInClipboard();
  }
  private primary():string{if(++this.depth>REAL_LIMITS.maxDepth)throw new SyntaxErrorInClipboard();try{return this.primaryBody();}finally{this.depth--;}}
  private primaryBody(): string {
    const char = this.peek();
    if (!char) throw new SyntaxErrorInClipboard();
    if (this.latex && char === '\\') {
      const command = this.command();
      if(command==='infty'&&this.intervalEndpoints)return '\\infty';
      if(['int','sum','prod'].includes(command)){
        const before=this.intervalEndpoints;this.intervalEndpoints=command==='int';
        const bound=():string=>this.peek()==='{'?this.braced():this.take('-')?'-'+this.primary():this.primary();
        try{
          this.require('_');const lo=bound();this.require('^');const hi=bound();
          if(!this.startsPrimary()&&!['+','-'].includes(this.peek()))throw new SyntaxErrorInClipboard();
          return `\\${command}_{${lo}}^{${hi}}`;
        }finally{this.intervalEndpoints=before;}
      }
      if (command === 'frac') return `\\frac{${this.fractionArgument()}}{${this.fractionArgument()}}`;
      if (command === 'sqrt') return `\\sqrt{${this.sqrtArgument()}}`;
      if (command === 'operatorname' || command === 'mathrm') {
        this.require('{');
        const nestedStyle = this.latex && this.peek() === '\\';
        if (nestedStyle) {
          if (command !== 'operatorname' || this.command() !== 'mathrm') throw new SyntaxErrorInClipboard();
          this.require('{');
        }
        const name = /^[A-Za-z]+[0-9]?/.exec(this.source.slice(this.index))?.[0];
        if (!name || !operators.has(name)) throw new SyntaxErrorInClipboard();
        this.index += name.length; this.require('}');
        if (nestedStyle) this.require('}');
        return this.call(`\\operatorname{${name}}`);
      }
      if (command === 'left') {
        const open = this.peek();
        if (!'(['.includes(open)) throw new SyntaxErrorInClipboard();
        this.index++;
        const close = open === '(' ? ')' : ']';
        const body = this.groupBodyForRight(close);
        return `\\left${open}${body}\\right${close}`;
      }
      if (Object.hasOwn(SCALAR_NAMES,command)) return this.call(`\\${command}`);
      if (constants.has(command)) return `\\${command}`;
      throw new SyntaxErrorInClipboard();
    }
    if ('([{'.includes(char)) {
      this.index++;
      const close = char === '(' ? ')' : char === '[' ? ']' : '}';
      const body = this.groupBody(close,char==='[');
      return char === '(' ? `\\left(${body}\\right)` : `${char}${body}${close}`;
    }
    const number = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+\-]?\d+)?/.exec(this.source.slice(this.index))?.[0];
    if (number) {
      if (/^0x[\da-f]/i.test(this.source.slice(this.index))) throw new SyntaxErrorInClipboard();
      this.index += number.length;
      if (this.peek() === '.'&&!this.source.startsWith('...',this.index) || /\d/.test(this.peek())) throw new SyntaxErrorInClipboard();
      if (/[eE]/.test(this.peek())) throw new SyntaxErrorInClipboard();
      const [mantissa, exponent] = number.split(/[eE]/);
      const normalized = mantissa.startsWith('.') ? `0${mantissa}` : mantissa;
      return exponent === undefined ? normalized : `${normalized}\\cdot 10^{${exponent}}`;
    }
    if (/[\p{L}]/u.test(char)) {
      const remaining = this.source.slice(this.index);
      const stat=statisticalSourceNames.find(item=>remaining.startsWith(item)&&remaining[item.length]==='(');
      if(stat){this.index+=stat.length;return this.call(`\\operatorname{${stat}}`);}
      if (!this.latex) {
        const name = namedFunctions.find(item => remaining.startsWith(item) && remaining[item.length] === '(');
        if (name) {
          this.index += name.length;
          if (name === 'sqrt') { this.require('('); return `\\sqrt{${this.groupBody(')')}}`; }
          return this.call(operators.has(name) ? `\\operatorname{${name}}` : `\\${name}`);
        }
        const constant=/^(pi|tau|width|height)(?![A-Za-z_])/.exec(remaining)?.[1];if(constant){this.index+=constant.length;return constant==='pi'?'\\pi':constant==='tau'?'(2\\pi)':`\\operatorname{${constant}}`;}
        if (/^(?:NaN|Infinity|0x[\da-f]+)/i.test(remaining)) throw new SyntaxErrorInClipboard();
        if (namedFunctions.some(item => remaining.startsWith(item) && !/[\p{L}]/u.test(remaining[item.length] ?? ''))) throw new SyntaxErrorInClipboard();
      }
      this.index++;
      let result = char;
      if (this.take('_')) {
        let subscript: string;
        if (this.take('{')) {
          const start = this.index;
          while (/[\p{L}\d]/u.test(this.source[this.index] ?? '')) this.index++;
          subscript = this.source.slice(start, this.index);
          this.require('}');
        } else {
          subscript = this.source[this.index] ?? '';
          this.index++;
        }
        if (!subscript || !/^[\p{L}\d]+$/u.test(subscript)) throw new SyntaxErrorInClipboard();
        result += `_{${subscript}}`;
      }
      return result;
    }
    throw new SyntaxErrorInClipboard();
  }
  private call(name: string): string {
    const fenced = this.latex && this.take('\\left');
    this.require('(');
    if(['\\operatorname{random}','\\operatorname{normaldist}','\\operatorname{uniformdist}'].includes(name)&&this.take(fenced?'\\right':')')){
      if(fenced)this.require(')');return `${name}\\left(\\right)`;
    }
    return `${name}\\left(${fenced ? this.groupBodyForRight(')') : this.groupBody(')')}\\right)`;
  }
  private groupBodyForRight(close:string):string{return this.delimitedBody(close,true,close===']');}
}

function multilineWithinGroups(source: string): boolean {
  let depth = 0;
  for (const char of source) {
    if (char === '{') depth++;
    else if (char === '}') depth--;
    else if (char === '\n' && depth === 0) return false;
  }
  return true;
}

export function prepareSingleExpressionPaste(text: string): PasteResult {
  const normalized = text.replace(/−/g,'-').replace(/∞/g,'\\infty').replace(/\r\n?/g, '\n').replace(/^\s*\n+|\n+\s*$/g, '').trim();
  if(normalized.length>REAL_LIMITS.maxSourceLength)return {ok:false,message:'Clipboard-вираз перевищує чинний ліміт source.'};
  if (!normalized) return { ok: false, message: incomplete };
  const display = normalized.startsWith('$$') && normalized.endsWith('$$') && normalized.length > 4;
  const dollar = !display && normalized.startsWith('$') && normalized.endsWith('$') && normalized.length > 2;
  const paren = normalized.startsWith('\\(') && normalized.endsWith('\\)');
  if ((normalized.includes('$') && !(display || dollar)) || ((normalized.startsWith('\\(') || normalized.endsWith('\\)')) && !paren)) return { ok: false, message: ambiguous };
  const source = normalizeAnalysisSource((display || paren ? normalized.slice(2, -2) : dollar ? normalized.slice(1, -1) : normalized).trim());
  if (source.includes('$')) return { ok: false, message: ambiguous };
  if (!source) return { ok: false, message: incomplete };
  const latex = display || dollar || paren || source.includes('\\');
  if (source.includes('\n') && !(display || dollar || paren || (latex && source.startsWith('\\frac') && multilineWithinGroups(source)))) return { ok: false, message: ambiguous };
  try {
    const lowered=lowerStatisticalMembers(source);
    const result = new ExpressionParser(lowered.replace(/\\(?:left|right)(?=\\[{}])/g,'').replace(/\\([{}])/g,'$1'), latex||lowered!==source).parse();
    if(result.length>REAL_LIMITS.maxSourceLength)return {ok:false,message:'Clipboard-вираз перевищує чинний ліміт source.'};
    return { ok: true, latex: result };
  } catch (error) {
    if (!(error instanceof SyntaxErrorInClipboard)&&!(error instanceof MathFailure)) throw error;
    return { ok: false, message: incomplete };
  }
}

export type DocumentPasteResult={readonly ok:true;readonly sources:readonly string[]}|{readonly ok:false;readonly message:string};
/** Determine the entire payload's boundaries before validating any candidate. */
export function prepareDocumentPaste(text:string):DocumentPasteResult {
  const normalized=text.replace(/\r\n?/g,'\n').trim();
  if(normalized.length>DOCUMENT_LIMITS.maxTotalSourceLength)return {ok:false,message:'Перевищено сумарний ліміт clipboard source.'};
  const whole=prepareSingleExpressionPaste(normalized);
  if(whole.ok)return {ok:true,sources:[whole.latex]};
  // Balanced whole wrappers and structured multiline commands are one candidate,
  // including when their contents are invalid. Independent wrapped lines may split.
  const lines=normalized.split('\n').map(s=>s.trim()).filter(Boolean);
  const wrappedLines=lines.length>1&&lines.every(line=>prepareSingleExpressionPaste(line).ok);
  if(!wrappedLines&&(normalized.includes('$')||normalized.includes('\\(')||normalized.includes('\\)')||normalized.includes('\\begin')||normalized.includes('\\end')))return whole;
  const candidates=normalized.split('\n').map(s=>s.trim()).filter(Boolean);
  if(candidates.length<2)return whole;
  if(candidates.length>DOCUMENT_LIMITS.maxRows)return {ok:false,message:'Перевищено кількість clipboard-рядків.'};
  const sources:string[]=[];
  for(const candidate of candidates){const prepared=prepareSingleExpressionPaste(candidate);if(!prepared.ok)return prepared;sources.push(prepared.latex);}
  return {ok:true,sources:Object.freeze(sources)};
}
