import { REAL_LIMITS } from '../../math/contract.ts';
import { DOCUMENT_LIMITS } from '../limits.ts';
import { ACTIVATION_NAMES } from '../../math/activations.ts';

export type PasteResult = { ok: true; latex: string } | { ok: false; message: string };
const incomplete = 'Незавершений або непідтримуваний вираз у буфері. Вставлення скасовано.';
const ambiguous = 'Буфер містить кілька виразів або неоднозначні межі. Вставлення скасовано.';
const namedFunctions = [...ACTIVATION_NAMES, 'sqrt', 'sin', 'cos', 'tan', 'log', 'exp', 'ln'];
const operators: ReadonlySet<string> = new Set(ACTIVATION_NAMES);
const constants = new Set(['pi', 'theta', 'alpha', 'beta', 'gamma']);

class SyntaxErrorInClipboard extends Error {}

/** Only the E2.2 input grammar. It validates every nested operand before any editor mutation. */
class ExpressionParser {
  private index = 0;
  private depth=0;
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
    if (this.latex && /^\\(?:right|cdot|times)(?![A-Za-z])/.test(this.source.slice(this.index))) return false;
    return !!char && (/[\p{L}\d.(\[{]/u.test(char) || (this.latex && char === '\\'));
  }
  parse(): string {
    const result = this.relation();
    if (this.peek()) throw new SyntaxErrorInClipboard();
    return result;
  }
  private relation(): string {
    let result = this.sum();
    for (const operator of ['<=', '>=', '=', '<', '>', '≤', '≥']) {
      if (this.take(operator)) { result += `${operator}${this.sum()}`; break; }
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
  private groupBody(close: string): string {
    if (this.peek() === close) throw new SyntaxErrorInClipboard();
    let result = this.relation();
    while (this.take(',')) result += `,${this.relation()}`;
    this.require(close);
    return result;
  }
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
      if (command === 'frac') return `\\frac{${this.fractionArgument()}}{${this.fractionArgument()}}`;
      if (command === 'sqrt') return `\\sqrt{${this.sqrtArgument()}}`;
      if (command === 'operatorname' || command === 'mathrm') {
        this.require('{');
        const nestedStyle = this.latex && this.peek() === '\\';
        if (nestedStyle) {
          if (command !== 'operatorname' || this.command() !== 'mathrm') throw new SyntaxErrorInClipboard();
          this.require('{');
        }
        const name = /^[A-Za-z]+/.exec(this.source.slice(this.index))?.[0];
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
      if (['sin', 'cos', 'tan', 'ln', 'log', 'exp'].includes(command)) return this.call(`\\${command}`);
      if (constants.has(command)) return `\\${command}`;
      throw new SyntaxErrorInClipboard();
    }
    if ('([{'.includes(char)) {
      this.index++;
      const close = char === '(' ? ')' : char === '[' ? ']' : '}';
      const body = this.groupBody(close);
      return char === '(' ? `\\left(${body}\\right)` : `${char}${body}${close}`;
    }
    const number = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+\-]?\d+)?/.exec(this.source.slice(this.index))?.[0];
    if (number) {
      if (/^0x[\da-f]/i.test(this.source.slice(this.index))) throw new SyntaxErrorInClipboard();
      this.index += number.length;
      if (this.peek() === '.' || /\d/.test(this.peek())) throw new SyntaxErrorInClipboard();
      if (/[eE]/.test(this.peek())) throw new SyntaxErrorInClipboard();
      const [mantissa, exponent] = number.split(/[eE]/);
      const normalized = mantissa.startsWith('.') ? `0${mantissa}` : mantissa;
      return exponent === undefined ? normalized : `${normalized}\\cdot 10^{${exponent}}`;
    }
    if (/[\p{L}]/u.test(char)) {
      if (!this.latex) {
        const remaining = this.source.slice(this.index);
        const name = namedFunctions.find(item => remaining.startsWith(item) && remaining[item.length] === '(');
        if (name) {
          this.index += name.length;
          if (name === 'sqrt') { this.require('('); return `\\sqrt{${this.groupBody(')')}}`; }
          return this.call(operators.has(name) ? `\\operatorname{${name}}` : `\\${name}`);
        }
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
    return `${name}\\left(${fenced ? this.groupBodyForRight(')') : this.groupBody(')')}\\right)`;
  }
  private groupBodyForRight(close: string): string {
    if (this.peek() === '\\' && this.source.startsWith('\\right', this.index)) throw new SyntaxErrorInClipboard();
    let body = this.relation();
    while (this.take(',')) body += `,${this.relation()}`;
    this.require('\\right'); this.require(close);
    return body;
  }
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
  const normalized = text.replace(/\r\n?/g, '\n').replace(/^\s*\n+|\n+\s*$/g, '').trim();
  if(normalized.length>REAL_LIMITS.maxSourceLength)return {ok:false,message:'Clipboard-вираз перевищує чинний ліміт source.'};
  if (!normalized) return { ok: false, message: incomplete };
  const display = normalized.startsWith('$$') && normalized.endsWith('$$') && normalized.length > 4;
  const dollar = !display && normalized.startsWith('$') && normalized.endsWith('$') && normalized.length > 2;
  const paren = normalized.startsWith('\\(') && normalized.endsWith('\\)');
  if ((normalized.includes('$') && !(display || dollar)) || ((normalized.startsWith('\\(') || normalized.endsWith('\\)')) && !paren)) return { ok: false, message: ambiguous };
  const source = (display || paren ? normalized.slice(2, -2) : dollar ? normalized.slice(1, -1) : normalized).trim();
  if (source.includes('$')) return { ok: false, message: ambiguous };
  if (!source) return { ok: false, message: incomplete };
  const latex = display || dollar || paren || source.includes('\\');
  if (source.includes('\n') && !(display || dollar || paren || (latex && source.startsWith('\\frac') && multilineWithinGroups(source)))) return { ok: false, message: ambiguous };
  try {
    const result = new ExpressionParser(source, latex).parse();
    if(result.length>REAL_LIMITS.maxSourceLength)return {ok:false,message:'Clipboard-вираз перевищує чинний ліміт source.'};
    return { ok: true, latex: result };
  } catch (error) {
    if (!(error instanceof SyntaxErrorInClipboard)) throw error;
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
