import { convertAsciiMathToLatex } from 'mathlive';

export type PasteResult = { ok: true; latex: string } | { ok: false; message: string };
const incomplete = 'Незавершений або непідтримуваний вираз у буфері. Вставлення скасовано.';
const ambiguous = 'Буфер містить кілька виразів або неоднозначні межі. Вставлення скасовано.';
const allowedCommands = new Set(['frac', 'sqrt', 'left', 'right', 'cdot', 'times', 'operatorname', 'mathrm', 'sin', 'cos', 'tan', 'ln', 'log', 'exp', 'pi', 'theta', 'alpha', 'beta', 'gamma']);

function balanced(source: string, latex: boolean): boolean {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (latex && char === '\\') {
      const name = /^[A-Za-z]+/.exec(source.slice(index + 1))?.[0];
      if (!name || !allowedCommands.has(name)) return false;
      index += name.length;
      continue;
    }
    if ('([{'.includes(char)) stack.push(char);
    else if (')]}'.includes(char) && stack.pop() !== pairs[char]) return false;
    if (char === '{' && source[index + 1] === '}') return false;
  }
  return stack.length === 0;
}

function latexIsComplete(source: string): boolean {
  if (!balanced(source, true) || /[^\s\dA-Za-z\\{}()[\].,+\-*/^_=<>]/u.test(source)) return false;
  if (/\\(?:frac|sqrt|operatorname|mathrm)(?![A-Za-z])/.test(source)) {
    // Structural commands need the required nonempty groups, including multiline groups.
    for (const match of source.matchAll(/\\(frac|sqrt|operatorname|mathrm)\b/g)) {
      let cursor = match.index + match[0].length;
      for (let group = 0; group < (match[1] === 'frac' ? 2 : 1); group++) {
        while (/\s/.test(source[cursor] ?? '')) cursor++;
        if (source[cursor++] !== '{') return false;
        let depth = 1, hasContent = false;
        while (cursor < source.length && depth) {
          const char = source[cursor++];
          if (char === '{') depth++;
          else if (char === '}') depth--;
          else if (!/\s/.test(char)) hasContent = true;
        }
        if (depth || !hasContent) return false;
      }
    }
  }
  if (/\\operatorname\{([^}]*)\}/g.test(source)) {
    for (const match of source.matchAll(/\\operatorname\{([^}]*)\}/g)) {
      if (!['sigmoid', 'relu', 'identity'].includes(match[1])) return false;
    }
  }
  return !/[+*/^_=\-]\s*$/.test(source.trim());
}

function plainIsComplete(source: string): boolean {
  if (!/^[\p{L}\d\s.+\-*/^_=()[\]{}]+$/u.test(source) || !balanced(source, false)) return false;
  if (/\(\s*\)|\[\s*\]|\{\s*\}/.test(source) || /[+*/^_=]\s*[+*/^_=]/.test(source)) return false;
  if (/\b(?:NaN|Infinity|0x[\da-f]+)\b/i.test(source)) return false;
  if (/[+*/^_=\-]\s*$/.test(source) || /(?:^|[^\d])\d+\.$/.test(source)) return false;
  if (/\d(?:\.\d+)?[eE][+\-]?$/.test(source)) return false;
  if (/\^\s*[^()\s]+\s*\^/.test(source)) return false;
  return true;
}

function multilineWithinGroups(source: string): boolean {
  let braces = 0;
  for (const char of source) {
    if (char === '{') braces++;
    else if (char === '}') braces--;
    else if (char === '\n' && braces === 0) return false;
  }
  return true;
}

export function prepareSingleExpressionPaste(text: string): PasteResult {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/^\s*\n+|\n+\s*$/g, '').trim();
  if (!normalized) return { ok: false, message: incomplete };
  const dollar = normalized.startsWith('$') && normalized.endsWith('$') && normalized.length > 2;
  const paren = normalized.startsWith('\\(') && normalized.endsWith('\\)');
  if ((normalized.includes('$') || normalized.startsWith('\\(') || normalized.endsWith('\\)')) && !dollar && !paren) {
    return { ok: false, message: ambiguous };
  }
  const source = (dollar ? normalized.slice(1, -1) : paren ? normalized.slice(2, -2) : normalized).trim();
  if (!source) return { ok: false, message: incomplete };
  const latex = dollar || paren || source.includes('\\');
  if (source.includes('\n') && !((dollar || paren) || (latex && source.startsWith('\\frac') && multilineWithinGroups(source)))) {
    return { ok: false, message: ambiguous };
  }
  if (latex) {
    if (!latexIsComplete(source)) return { ok: false, message: incomplete };
    return { ok: true, latex: source.replace(/\n\s*/g, '') };
  }
  if (!plainIsComplete(source)) return { ok: false, message: incomplete };
  let converted = convertAsciiMathToLatex(source);
  // AsciiMath treats long names as products; these three are reserved operators.
  converted = converted.replace(/\b(sigmoid|relu|identity)(?=\\left\(|\()/g, '\\operatorname{$1}');
  // Profile: implicit multiplication binds in the denominator of simple a/bx.
  converted = converted.replace(/\\frac\{([^{}]+)\}\{(\d+)\}([A-Za-z])\b/g, '\\frac{$1}{$2$3}');
  return { ok: true, latex: converted };
}
