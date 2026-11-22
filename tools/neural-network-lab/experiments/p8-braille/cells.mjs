// North American Braille ASCII in Unicode dot-mask order (Unicode 17 §21.1.1).
// This is a cell encoding, not a translation table for either math code.
const brfByMask = ` A1B'K2L@CIF/MSP"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=`;

export function fixtureCells(brf) {
  return Array.from(brf, char => {
    if (char === '\n') return char;
    const mask = brfByMask.indexOf(char);
    if (mask < 0) throw new Error(`Not a BRF fixture cell: ${char}`);
    return String.fromCharCode(0x2800 + mask);
  }).join('');
}

class Refusal extends Error {
  constructor(status, offset, reason) {
    super(reason);
    this.result = { status, offset, reason };
  }
}

export function readCells(cells) {
  if (typeof cells !== 'string') throw new TypeError('Expected a string of Braille cells');
  const normalized = cells.replaceAll('\r\n', '\n');
  if (normalized.length > 1024) throw new Refusal('unsupported', 0, 'input-budget');
  let brf = '';
  for (const char of normalized) {
    if (char === '\n') brf += char;
    else {
      const mask = char.codePointAt(0) - 0x2800;
      if (mask < 0 || mask >= 64) throw new Refusal('invalid', brf.length, 'not-six-dot');
      brf += brfByMask[mask];
    }
  }
  return brf;
}

export function capture(parse) {
  try {
    return { status: 'complete', ast: parse() };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return error.result;
  }
}

export class Cursor {
  constructor(text, offset = 0) {
    this.text = text;
    this.offset = offset;
    this.index = 0;
    this.depth = 0;
  }
  get tail() { return this.text.slice(this.index); }
  get next() { return this.text[this.index] ?? ''; }
  has(token) { return this.text.startsWith(token, this.index); }
  take(token) {
    if (!this.has(token)) return false;
    this.index += token.length;
    return true;
  }
  fail(status, reason) { throw new Refusal(status, this.offset + this.index, reason); }
  need(token, reason) {
    if (this.take(token)) return;
    this.fail(token.startsWith(this.tail) ? 'incomplete' : 'invalid', reason);
  }
  missing(reason) { this.fail(this.next ? 'invalid' : 'incomplete', reason); }
  number(digits) {
    let raw = '';
    while (this.next && digits.includes(this.next)) {
      raw += digits.indexOf(this.next);
      this.index++;
    }
    if (!raw) this.missing('expected-digit');
    if (raw.length > 9 || (raw.length > 1 && raw[0] === '0')) this.fail('unsupported', 'integer-profile');
    return Number(raw);
  }
  letter() {
    if (!/^[A-Z]$/.test(this.next)) this.missing('expected-letter');
    return this.text[this.index++].toLowerCase();
  }
  nested(parse) {
    if (++this.depth > 12) this.fail('unsupported', 'depth-budget');
    try { return parse(); } finally { this.depth--; }
  }
  end() {
    if (!this.next) return;
    if (this.has('_/')) this.fail('unsupported', 'linear-slash');
    this.fail('unsupported', 'unhandled-trailing-cells');
  }
}

export function sum(cursor, term, plus, minus) {
  let left = cursor.take(minus) ? ['Negate', term()] : term();
  for (;;) {
    if (cursor.take(plus)) left = ['Add', left, term()];
    else if (cursor.take(minus)) left = ['Subtract', left, term()];
    else return left;
  }
}

export function spatialRows(cursor, brace, parseRow) {
  const rows = cursor.tail.split('\n');
  if (rows.length > 8) cursor.fail('unsupported', 'row-budget');
  const args = [];
  let offset = cursor.offset + cursor.index;
  for (const [i, row] of rows.entries()) {
    const line = new Cursor(row, offset);
    line.need(brace, 'row-brace');
    if (line.tail.includes(brace)) line.fail('unsupported', 'lost-row-boundaries');
    args.push(...parseRow(line, rows.length > 1 && i === rows.length - 1));
    line.end();
    if (rows.length === 1) line.fail('incomplete', 'expected-another-row');
    offset += row.length + 1;
  }
  return ['Which', ...args];
}
