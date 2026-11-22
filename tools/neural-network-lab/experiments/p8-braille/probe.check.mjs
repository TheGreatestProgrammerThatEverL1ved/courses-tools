import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createRealRuntime } from '../../src/math/runtime.ts';
import { sourceFor } from './bridge.mjs';
import { fixtureCells } from './cells.mjs';
import { editCells, parseBraille } from './probe.mjs';

const runtime = createRealRuntime();
const bank = code => JSON.parse(readFileSync(new URL(`../../test/fixtures/braille/${code}/cases.json`, import.meta.url), 'utf8'));

// Independent AST oracle is the literal fixture. Product only lowers a simple
// subscript identifier; no comparison by printed/LaTeX equality.
function expectedRaw(node) {
  if (!Array.isArray(node)) return node;
  return node[0] === 'Subscript' ? `${node[1]}_${node[2]}` : node.map(expectedRaw);
}

// Grouping inserted by the test-only LaTeX bridge is nonsemantic; compare
// child order and nesting after peeling only one-operand Delimiter nodes.
function withoutDelimiters(node) {
  if (!Array.isArray(node)) return node;
  if (node[0] === 'Delimiter' && node.length === 2) return withoutDelimiters(node[1]);
  return node.map(withoutDelimiters);
}

function checkComplete(code, cells, expected) {
  const before = parseBraille(code, cells);
  assert.deepEqual(before, { status: 'complete', ast: expected.ast });
  const cloned = structuredClone(before.ast);
  const source = sourceFor(cloned);
  const product = runtime.parse(source);
  assert.equal(product.ok, true, JSON.stringify(product));
  assert.deepEqual(withoutDelimiters(product.value.rawAst), expectedRaw(expected.ast));
  const portableSource = JSON.parse(JSON.stringify({ source })).source;
  assert.deepEqual(runtime.parse(portableSource), product);
  for (const [bindings, value] of expected.values) {
    const actual = runtime.evaluate(product.value, bindings);
    if (typeof value === 'string') {
      assert.equal(actual.ok, false, JSON.stringify(actual));
      assert.equal(actual.diagnostic.reason ?? actual.diagnostic.code, value);
    } else {
      assert.equal(actual.ok, true, JSON.stringify(actual));
      assert.ok(Math.abs(actual.value - value) <= 1e-12 * Math.max(1, Math.abs(value)), `${actual.value} ≠ ${value}`);
    }
  }
}

function refused(code, cells, status, diagnostic) {
  const result = parseBraille(code, cells);
  assert.equal(result.status, status, JSON.stringify(result));
  assert.equal(Object.hasOwn(result, 'ast'), false);
  assert.ok(Number.isInteger(result.offset) && result.offset >= 0 && result.offset <= cells.replaceAll('\r\n', '\n').length);
  if (diagnostic) assert.deepEqual(result, { status, ...diagnostic });
}

function atUnique(input, fragment) {
  const index = input.indexOf(fragment);
  assert.notEqual(index, -1, 'a fixture edit must target existing cells');
  assert.equal(input.indexOf(fragment, index + 1), -1, 'an edit must identify one sequence');
  return index;
}

for (const code of ['ueb', 'nemeth']) {
  describe(code, () => {
    const examples = bank(code);
    assert.equal(examples.code, code);
    for (const fixture of examples.examples) {
      const cells = fixtureCells(fixture.brf);
      it(`${fixture.id}: AST and value`, () => {
        if (fixture.unicode) assert.equal(cells, fixture.unicode);
        checkComplete(code, cells, fixture);
      });
      it(`${fixture.id}: interior edit and recompute`, () => {
        const [before, after] = fixture.edit.replace.map(fixtureCells);
        const at = atUnique(cells, before);
        checkComplete(code, editCells(cells, at, before.length, after), fixture.edit);
      });
      if (fixture.damage) {
        it(`${fixture.id}: malformed or unsupported edit, then recover`, () => {
          const [before, after] = fixture.damage.replace.map(fixtureCells);
          const at = atUnique(cells, before);
          const damaged = editCells(cells, at, before.length, after);
          refused(code, damaged, fixture.damage.status);
          checkComplete(code, editCells(damaged, at, after.length, before), fixture);
        });
      }
      if (fixture.truncate) {
        it(`${fixture.id}: incomplete, then recover`, () => {
          const cut = cells.length - fixture.truncate.cut;
          const draft = editCells(cells, cut, fixture.truncate.cut, '');
          refused(code, draft, fixture.truncate.status);
          checkComplete(code, editCells(draft, cut, 0, cells.slice(cut)), fixture);
        });
      }
    }
    for (const { id, brf, status, diagnostic } of examples.negative) {
      it(`${id}: ${status} without partial AST`, () => refused(code, fixtureCells(brf), status, diagnostic));
    }
    it('rejects text and eight-dot cells; CRLF alone normalizes to LF', () => {
      refused(code, '1/2', 'invalid');
      refused(code, '⡁', 'invalid');
      refused(code, '\r', 'invalid');
      const fixture = examples.examples.find(x => x.id === 'piecewise');
      const cells = fixtureCells(fixture.brf);
      const crlf = cells.replaceAll('\n', '\r\n');
      checkComplete(code, crlf, fixture);
      const [before, after] = fixture.edit.replace.map(fixtureCells);
      checkComplete(code, editCells(crlf, atUnique(cells, before), before.length, after), fixture.edit);
      const at = cells.lastIndexOf('\n') + 1;
      const damage = editCells(crlf, at, 1, '⣿');
      refused(code, damage, 'invalid', { offset: at, reason: 'not-six-dot' });
      checkComplete(code, editCells(damage, at, 1, cells[at]), fixture);
      const atBudget = cells + '⠀'.repeat(1024 - cells.length);
      const result = parseBraille(code, atBudget);
      assert.notEqual(result.reason, 'input-budget');
      assert.deepEqual(parseBraille(code, atBudget.replaceAll('\n', '\r\n')), result);
    });
    it('refuses the other code’s published power spelling', () => {
      const other = code === 'ueb' ? 'nemeth' : 'ueb';
      const fixture = bank(other).examples.find(x => x.unicode);
      refused(code, fixture.unicode, 'unsupported');
    });
  });
}

it('UEB additive chains retain order/grouping through the bridge', () => {
  checkComplete('ueb', fixtureCells('#A"6#B"6#C'), { ast: ['Add', ['Add', 1, 2], 3], values: [[{}, 6]] });
  checkComplete('ueb', fixtureCells('#E"-#B"-#A'), { ast: ['Subtract', ['Subtract', 5, 2], 1], values: [[{}, 2]] });
  checkComplete('ueb', fixtureCells('#E"6#B"-#A'), { ast: ['Subtract', ['Add', 5, 2], 1], values: [[{}, 6]] });
});

it('test-only bridge refuses implicit aliasing of standalone e and i', () => {
  for (const [code, brf, name] of [['ueb', ';E', 'e'], ['ueb', ';I', 'i'], ['nemeth', 'E', 'e'], ['nemeth', 'I', 'i']]) {
    const result = parseBraille(code, fixtureCells(brf));
    assert.deepEqual(result, { status: 'complete', ast: name });
    assert.throws(() => sourceFor(result.ast), /Reserved product symbol/);
  }
});

// Synthetic edits of the sourced layouts: both predicates are true at x=2.
// Order is observable even with identical sets of predicates.
for (const [code, first, second] of [
  ['ueb', ',_<#A IF X @> #J', ',_<#B IF X @< #D'],
  ['nemeth', ".,(1 ,'= X .1 #0", ".,(2 ,'= X \"K #4"],
]) {
  it(`${code}: piecewise row order is semantically observable`, () => {
    const wrap = rows => code === 'ueb' ? `;;;${rows};'` : rows;
    const positive = ['Greater', 'x', 0];
    const belowFour = ['Less', 'x', 4];
    checkComplete(code, fixtureCells(wrap(`${first}\n${second}`)), {
      ast: ['Which', positive, 1, belowFour, 2], values: [[{ x: 2 }, 1]],
    });
    checkComplete(code, fixtureCells(wrap(`${second}\n${first}`)), {
      ast: ['Which', belowFour, 2, positive, 1], values: [[{ x: 2 }, 2]],
    });
  });
}
