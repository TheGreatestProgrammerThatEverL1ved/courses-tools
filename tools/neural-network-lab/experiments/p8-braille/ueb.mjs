import { Cursor, spatialRows, sum } from './cells.mjs';

const digits = 'JABCDEFGHI';
const scopes = { none: 'none', word: 'word', passage: 'passage' };

function expression(c, scope) {
  return sum(c, () => scripted(c, scope), '"6', '"-');
}

function numeric(c, fraction = true) {
  c.need('#', 'ueb-numeric-indicator');
  const number = c.number(digits);
  // Rules of UEB §5.6 and §6.5: a numeric indicator also sets grade 1,
  // which outlasts numeric mode within this supported symbols-sequence.
  c.numericGrade = true;
  return fraction && c.take('/') ? ['Divide', number, c.number(digits)] : number;
}

const gradeOne = (c, scope) => scope !== scopes.none || c.numericGrade;

function scripted(c, scope) {
  let base = atom(c, scope);
  for (const [mark, head] of [['5', 'Subscript'], ['9', 'Power']]) {
    const symbolGrade = c.take(`;${mark}`);
    if (!symbolGrade && !c.take(mark)) continue;
    if (!symbolGrade && !gradeOne(c, scope)) c.fail('unsupported', 'ueb-grade-context');
    if (head === 'Subscript' && typeof base !== 'string') c.fail('unsupported', 'ueb-subscript-base');
    const value = c.has('#') ? numeric(c, head === 'Power') : head === 'Subscript' ? c.letter() : c.missing('ueb-power-integer');
    base = [head, base, value];
  }
  if (c.next === ';' && scope === scopes.none && c.tail === ';') c.fail('incomplete', 'ueb-grade-symbol');
  return base;
}

function atom(c, scope) {
  if (c.has('#')) return numeric(c);
  // GTM §8.1: the symbol indicator covers the opening radical; the numeric
  // indicator sets grade 1 through the closing radical in this narrow form.
  if (c.take(';%')) {
    const radicand = numeric(c);
    c.need('+', 'ueb-radical-close');
    return ['Sqrt', radicand];
  }
  const fractionSymbolGrade = c.take(';(');
  if (fractionSymbolGrade || c.take('(')) {
    if (!fractionSymbolGrade && !gradeOne(c, scope)) c.fail('unsupported', 'ueb-grade-context');
    return c.nested(() => {
      const numerator = expression(c, scope);
      c.need('./', 'ueb-general-fraction-line');
      const denominator = expression(c, scope);
      if (c.next === ')' && !gradeOne(c, scope)) c.fail('unsupported', 'ueb-grade-context');
      c.need(')', 'ueb-general-fraction-close');
      return ['Divide', numerator, denominator];
    });
  }
  if (c.take('%')) {
    if (!gradeOne(c, scope)) c.fail('unsupported', 'ueb-grade-context');
    return c.nested(() => {
      const index = c.take('9') ? numeric(c, false) : null;
      const radicand = expression(c, scope);
      c.need('+', 'ueb-radical-close');
      return index === null ? ['Sqrt', radicand] : ['Root', radicand, index];
    });
  }
  if (/^;[A-Z]/.test(c.tail)) {
    c.take(';');
    return c.letter();
  }
  if (/^[A-Z]$/.test(c.next)) return c.letter();
  if (c.tail === ';') c.fail('incomplete', 'ueb-grade-symbol');
  if (c.next && ![')', '+', '/'].includes(c.next) && !c.has('./')) c.fail('unsupported', 'ueb-atom-profile');
  return c.missing('ueb-expression');
}

function branch(line, last) {
  const value = expression(line, scopes.passage);
  line.need(' IF ', 'ueb-if');
  line.numericGrade = false;
  const left = expression(line, scopes.passage);
  let op;
  if (line.take(' @< ')) op = 'Less';
  else if (line.take(' @> ')) op = 'Greater';
  else {
    line.need(' "7 ', 'ueb-comparison');
    op = 'Equal';
  }
  line.numericGrade = false;
  const right = expression(line, scopes.passage);
  if (last) line.need(";'", 'ueb-grade-passage-close');
  return [[op, left, right], value];
}

export function parseUeb(brf) {
  const c = new Cursor(brf);
  if (c.take(';;;')) {
    if (c.has(',_<') || ',_<'.startsWith(c.tail)) return spatialRows(c, ',_<', branch);
    c.fail('unsupported', 'ueb-passage-profile');
  }
  const scope = c.take(';;') ? scopes.word : scopes.none;
  const ast = expression(c, scope);
  c.end();
  if (/^[A-Z]$/.test(brf)) c.fail('unsupported', 'ueb-standing-alone-letter');
  return ast;
}
