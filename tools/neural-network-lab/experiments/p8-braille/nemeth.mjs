import { Cursor, spatialRows, sum } from './cells.mjs';

const digits = '0123456789';
const isDigit = c => c.next !== '' && digits.includes(c.next);
const isLetter = c => /^[A-Z]$/.test(c.next);

function expression(c, bare) {
  // Initial minus preserves the line/space context (Rule 3.3.1).
  // After a binary operation inside the sequence the numeral can be bare.
  let first = true;
  return sum(c, () => {
    const allowBare = bare || !first;
    first = false;
    return scripted(c, allowBare);
  }, '+', '-');
}

function scripted(c, bare) {
  let base = atom(c, bare);
  if (typeof base === 'string' && isDigit(c)) base = ['Subscript', base, c.number(digits)];
  if (c.take(';')) {
    if (typeof base !== 'string' || isDigit(c)) c.fail('unsupported', 'nemeth-subscript-scope');
    if (!isLetter(c) && c.next) c.fail('unsupported', 'nemeth-subscript-scope');
    base = ['Subscript', base, c.letter()];
    scriptEnd(c, true);
  }
  if (c.take('^')) {
    if (!isDigit(c) && c.next) c.fail('unsupported', 'nemeth-superscript-scope');
    base = ['Power', base, c.number(digits)];
    scriptEnd(c);
  }
  return base;
}

function scriptEnd(c, subscript = false) {
  if (subscript && c.has('^') && !c.has('^^')) return; // Rule 14.11.1: simultaneous subscript and superscript.
  if (c.take('"')) {
    if (!c.next) c.fail('incomplete', 'nemeth-baseline-continuation');
    if (!c.has('^') && !c.has(';')) return;
    c.fail('unsupported', 'nemeth-non-simultaneous-script');
  }
  // Rule 14.9.1: an outer fraction/radical's delimiters are on its own
  // level, not the current script level. A space or end of input can reset it.
  if (['/', '#', ']'].includes(c.next) || c.has(',/') || c.has(',#')) {
    c.fail('invalid', 'nemeth-baseline-required');
  }
  if (c.next && c.next !== ' ') c.fail('unsupported', 'nemeth-script-continuation');
}

function baselineFractionRank(ast) {
  if (!Array.isArray(ast)) return 0;
  if (ast[0] === 'Power' || ast[0] === 'Subscript') return baselineFractionRank(ast[1]);
  return Number(ast[0] === 'Divide') + Math.max(0, ...ast.slice(1).map(baselineFractionRank));
}

function fraction(c, rank) {
  return c.nested(() => {
    const mark = rank === 2 ? ',' : '';
    const numerator = expression(c, true);
    c.need(`${mark}/`, 'nemeth-fraction-line');
    const denominator = expression(c, true);
    c.need(`${mark}#`, 'nemeth-fraction-close');
    if (Math.max(baselineFractionRank(numerator), baselineFractionRank(denominator)) !== rank - 1) {
      c.fail('invalid', 'nemeth-fraction-order');
    }
    return ['Divide', numerator, denominator];
  });
}

function radical(c, index) {
  if (c.inRadical) c.fail('unsupported', 'nemeth-radical-order');
  c.inRadical = true;
  try {
    return c.nested(() => {
      const radicand = expression(c, true);
      c.need(']', 'nemeth-radical-close');
      return index === null ? ['Sqrt', radicand] : ['Root', radicand, index];
    });
  } finally {
    c.inRadical = false;
  }
}

function atom(c, bare) {
  if (c.take(',?')) return fraction(c, 2);
  if (c.take('?')) return fraction(c, 1);
  if (c.take('<')) {
    const index = c.number(digits);
    c.need('>', 'nemeth-indexed-radical');
    return radical(c, index);
  }
  if (c.take('>')) return radical(c, null);
  if (!bare && c.take('#')) return c.number(digits);
  if (isDigit(c)) {
    if (!bare) c.fail('unsupported', 'nemeth-numeric-context');
    return c.number(digits);
  }
  if (isLetter(c)) return c.letter();
  if (c.next && !['/', '#', ']'].includes(c.next) && !c.has(',/') && !c.has(',#')) {
    c.fail('unsupported', 'nemeth-atom-profile');
  }
  return c.missing('nemeth-expression');
}

function branch(line) {
  const value = expression(line, true);
  line.need(" ,'= ", 'nemeth-for');
  const left = expression(line, false);
  let op;
  if (line.take(' "K ')) op = 'Less';
  else if (line.take(' .1 ')) op = 'Greater';
  else {
    line.need(' .K ', 'nemeth-comparison');
    op = 'Equal';
  }
  return [[op, left, expression(line, false)], value];
}

export function parseNemeth(brf) {
  const c = new Cursor(brf);
  if (c.next && (c.has('.,(') || '.,('.startsWith(c.tail))) return spatialRows(c, '.,(', branch);
  const ast = expression(c, false);
  c.end();
  return ast;
}
