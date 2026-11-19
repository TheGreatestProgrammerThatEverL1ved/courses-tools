import assert from 'node:assert/strict';
import test from 'node:test';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import type { CalculatorRow } from '../../src/calculator/dependencies.ts';
import { createDomainAnalysis, createDomainCheck } from '../../src/plot/sampling/domain.ts';
import type { DomainInterval, DomainPiece, PlotViewport, SamplingRange } from '../../src/plot/sampling/contract.ts';
import { powerCases, powerForms } from '../fixtures/sampling-power.ts';

const calculator = createCalculatorRuntime();
const view: PlotViewport = { xMin: -2, xMax: 2, yMin: -2, yMax: 5, width: 800, height: 600 };
const closed = (xMin: number, xMax: number): DomainInterval => ({ xMin, xMax, xMinClosed: true, xMaxClosed: true });
function prepared(source: string, rows: readonly CalculatorRow[] = []) {
  const result = calculator.prepareExplicitCurve({ id: 'curve', source }, rows);
  assert.ok(result.ok, JSON.stringify(result)); return result.value;
}
function analysis(source: string, rows: readonly CalculatorRow[] = []) {
  const p = prepared(source, rows);
  return createDomainAnalysis(p.rawAst, () => {}, p.limits);
}
function contains(range: SamplingRange, value: number) {
  assert.ok(range[0] <= value && value <= range[1], `${value} outside ${range}`);
}
function includes(interval: DomainInterval, x: number) {
  return (x > interval.xMin || (x === interval.xMin && interval.xMinClosed))
    && (x < interval.xMax || (x === interval.xMax && interval.xMaxClosed));
}

test('zero-valued point enclosures retain the derivative of a varying operand',()=>{
 for(const [source,derivative] of [['x+0',1],['x-0',1],['-x',-1],['x^1',1]] as const){const bounds=analysis(source).enclose(closed(0,0));assert.equal(bounds.domain,'valid');contains(bounds.range,0);contains(bounds.slope,derivative);assert.ok(bounds.slope[0]>0||bounds.slope[1]<0,source);}
 const constant=analysis('0*x').enclose(closed(0,0));contains(constant.slope,0);
 contains(analysis('x^2').enclose(closed(0,0)).slope,0);
 assert.equal(analysis('x^0.5').enclose(closed(0,0)).slope[1],Infinity);
});
function coverage(pieces: readonly DomainPiece[], a: number, b: number, probes: readonly number[]) {
  assert.equal(pieces[0].interval.xMin, a); assert.equal(pieces[0].interval.xMinClosed, true);
  assert.equal(pieces.at(-1)!.interval.xMax, b); assert.equal(pieces.at(-1)!.interval.xMaxClosed, true);
  for (let i = 1; i < pieces.length; i++) {
    const left = pieces[i - 1].interval, right = pieces[i].interval;
    assert.equal(left.xMax, right.xMin);
    assert.notEqual(left.xMaxClosed, right.xMinClosed, 'boundary belongs to exactly one piece');
  }
  for (const x of probes) assert.equal(pieces.filter(p => includes(p.interval, x)).length, 1, `coverage at ${x}`);
}

test('E2.9d.2b: незалежні range/domain та січні нахили без Y', () => {
  const cases: { source: string; a: number; b: number; range: SamplingRange; fn: (x: number) => number }[] = [
    { source: '3', a: -2, b: 2, range: [3, 3], fn: () => 3 },
    { source: '2+1', a: -2, b: 2, range: [3, 3], fn: () => 3 },
    { source: '2x+1', a: -2, b: 2, range: [-3, 5], fn: x => 2 * x + 1 },
    { source: '2x+1', a: 100, b: 102, range: [201, 205], fn: x => 2 * x + 1 },
    { source: 'x^2', a: -2, b: 2, range: [0, 4], fn: x => x * x },
    { source: 'sigmoid(x)', a: -2, b: 2, range: [1 / (1 + Math.exp(2)), 1 / (1 + Math.exp(-2))], fn: x => 1 / (1 + Math.exp(-x)) },
    { source: '\\sqrt{x}', a: 0, b: 2, range: [0, Math.SQRT2], fn: Math.sqrt },
    { source: '1/x', a: 1, b: 2, range: [0.5, 1], fn: x => 1 / x },
  ];
  for (const { source, a, b, range, fn } of cases) {
    const enclosed = analysis(source).enclose(closed(a, b));
    assert.equal(enclosed.domain, 'valid', source);
    for (const y of range) contains(enclosed.range, y);
    // These simple ranges have known extrema; a vacuous unknown enclosure fails.
    for (let i = 0; i < 2; i++) assert.ok(Math.abs(enclosed.range[i] - range[i]) <= 1e-10, source);
    for (let i = 0; i <= 32; i++) {
      const x = a + (b - a) * i / 32;
      contains(enclosed.range, fn(x));
      if (i < 32) {
        const next = a + (b - a) * (i + 1) / 32;
        contains(enclosed.slope, (fn(next) - fn(x)) / (next - x));
      }
    }
  }
});

test('E2.9d.2b: Y змінює лише render outside, без зміни ядра/partition', () => {
  for (const [source, domain] of [['2x+1', 'valid'], ['\\sqrt{-1}', 'invalid'], ['1/x', 'uncertain']] as const) {
    const p = prepared(source), core = createDomainAnalysis(p.rawAst, () => {}, p.limits);
    const initial = core.enclose(closed(-2, 2)), partition = core.partition(-2, 2);
    assert.equal(initial.domain, domain);
    for (const y of [[-10, 10], [100, 101], [-101, -100], [-1e-20, 1e-20]]) {
      const render = createDomainCheck(p.rawAst, () => {}, { ...view, yMin: y[0], yMax: y[1] }, p.limits)(-2, 2);
      assert.deepEqual(render.range, initial.range); assert.deepEqual(render.slope, initial.slope);
      const offscreen = y[0] === 100 || y[0] === -101;
      assert.equal(render.domain, domain === 'valid' && offscreen ? 'outside' : domain);
      assert.deepEqual(core.enclose(closed(-2, 2)), initial);
      assert.deepEqual(core.partition(-2, 2), partition);
    }
  }
});

test('E2.9d.2b: sqrt зберігає допустимий 0, відкриту від’ємну частину й empty domain', () => {
  for (const source of ['\\sqrt{x}', 'f(x)', '\\sqrt{identity(x)}']) {
    const core = analysis(source, [{ id: 'f', source: 'f(t)=\\sqrt{t}' }]);
    const mixed = core.partition(-2, 2);
    assert.deepEqual(mixed.map(p => p.interval), [
      { ...closed(-2, 0), xMaxClosed: false }, closed(0, 0), { ...closed(0, 2), xMinClosed: false },
    ]);
    assert.deepEqual(mixed.map(p => p.enclosure.domain), ['invalid', 'valid', 'valid']);
    coverage(mixed, -2, 2, [-2, -1, -Number.MIN_VALUE, 0, Number.MIN_VALUE, 1, 2]);
    contains(mixed[1].enclosure.range, 0); contains(mixed[2].enclosure.range, Math.SQRT2);
    assert.deepEqual(mixed[2].enclosure.slope, [-Infinity, Infinity]);
    for (const p of mixed) assert.deepEqual(core.enclose(p.interval), p.enclosure);
    const endpoint = core.partition(-2, 0);
    assert.deepEqual(endpoint.map(p => p.interval), [{ ...closed(-2, 0), xMaxClosed: false }, closed(0, 0)]);
    assert.deepEqual(endpoint.map(p => p.enclosure.domain), ['invalid', 'valid']);
    coverage(endpoint, -2, 0, [-2, -1, -Number.MIN_VALUE, 0]);
    const empty = core.partition(-2, -1);
    assert.deepEqual(empty.map(p => p.interval), [closed(-2, -1)]);
    assert.deepEqual(empty.map(p => p.enclosure.domain), ['invalid']);
    assert.equal(core.partition(0, 0)[0].enclosure.domain, 'valid');
  }
});

test('E2.9d.2b: 1/x виключає лише 0; сусідні частини не є domain gaps', () => {
  for (const source of ['1/x', '1/(x)', 'x/x', '0/x']) {
    const p = prepared(source), core = createDomainAnalysis(p.rawAst, () => {}, p.limits);
    for (const [a, b] of [[-2, 2], [0, 2], [-2, 0]]) {
      const pieces = core.partition(a, b);
      coverage(pieces, a, b, [a, b, 0, ...[-(2 ** -40), -Number.MIN_VALUE, Number.MIN_VALUE, 2 ** -40].filter(x => a <= x && x <= b)]);
      const zero = pieces.find(p => includes(p.interval, 0))!;
      assert.deepEqual(zero.interval, closed(0, 0)); assert.equal(zero.enclosure.domain, 'invalid');
      for (const piece of pieces.filter(p => p !== zero)) {
        assert.equal(piece.enclosure.domain, 'uncertain');
        assert.deepEqual(piece.enclosure.range, [-Infinity, Infinity]);
        // No claim of unboundedness: the same sentinel also covers removable holes.
        for (const x of [-(2 ** -40), 2 ** -40].filter(x => includes(piece.interval, x))) {
          const point = calculator.evaluateExplicitCurve(p, x);
          assert.ok(point.ok);
          assert.equal(point.value, source.startsWith('x/') ? 1 : source.startsWith('0/') ? 0 : 1 / x);
          contains(core.enclose(closed(x, x)).range, point.value);
        }
      }
    }
    assert.equal(core.partition(0, 0)[0].enclosure.domain, 'invalid');
  }
});

test('E2.9d.2b: raw-domain, WithArguments і непідтримані boundaries лишаються явними', () => {
  const cancelled = analysis('(\\sqrt{x})^2').partition(-2, 2);
  assert.deepEqual(cancelled.map(p => p.enclosure.domain), ['invalid', 'valid', 'valid']);
  const unused = analysis('f(\\sqrt{x})', [{ id: 'f', source: 'f(t)=3' }]).partition(-2, 2);
  assert.deepEqual(unused.map(p => p.enclosure.domain), ['invalid', 'valid', 'valid']);
  contains(unused[1].enclosure.range, 3);
  const hole = analysis('f(1/x)', [{ id: 'f', source: 'f(t)=3' }]).partition(-2, 2);
  assert.deepEqual(hole.map(p => p.enclosure.domain), ['uncertain', 'invalid', 'uncertain']);
  for (const source of ['1/(x-1)', '(x^2-1)/(x-1)', '0/(x-1)', '\\sqrt{x+1}', '\\sqrt{-x}', 'x^x']) {
    const parts = analysis(source).partition(-2, 2);
    assert.deepEqual(parts.map(p => p.interval), [closed(-2, 2)], source);
    assert.equal(parts[0].enclosure.domain, 'uncertain', source);
  }
  for (const source of ['0*(1/0)+x', 'x^{f(1/0)}']) {
    assert.equal(analysis(source, [{ id: 'f', source: 'f(t)=1' }]).enclose(closed(1, 2)).domain, 'invalid');
  }
  // Numeric overflow is unresolved, not a proof of an unbounded real function.
  const overflow = analysis('x^{1024}').enclose(closed(2, 3));
  assert.equal(overflow.domain, 'uncertain'); assert.deepEqual(overflow.range, [-Infinity, Infinity]);
});

test('E2.9d.2b: lexical/exact Power використовує те саме raw-AST ядро', () => {
  for (const fixture of powerCases) for (const form of powerForms(fixture)) {
    const core = analysis(form.source, form.rows);
    const positive = core.enclose(closed(2, 3)); assert.equal(positive.domain, 'valid');
    for (const x of [2, 2.125, 2.5, 2.875, 3]) contains(positive.range, fixture.expected(x));
    const negative = core.enclose(closed(-3, -1)); assert.equal(negative.domain, 'valid');
    contains(negative.range, -3); contains(negative.range, -1); contains(negative.slope, 1);
    assert.equal(core.enclose(closed(0, 0)).domain, fixture.numeric > 0 ? 'valid' : 'invalid');
    assert.equal(core.enclose(closed(-1, 1)).domain, 'uncertain');
  }
  // h's free a is 5, even when f's local parameter is also named a.
  const lexical = analysis('f(x)', [{ id: 'a', source: 'a=5' }, { id: 'h', source: 'h(t)=t+a' }, { id: 'f', source: 'f(a)=h(a)' }]).enclose(closed(-2, 2));
  assert.equal(lexical.domain, 'valid'); contains(lexical.range, 3); contains(lexical.range, 7);
  for (const [source, budget] of [
    ['x^{1+0.2^{1000}}', { maxRationalBits: 32 }],
    ['x^{9007199254740993-9007199254739968}', { maxAbsExponent: 1024 }],
  ] as const) {
    const p = calculator.prepareExplicitCurve({ id: 'c', source }, [], budget); assert.ok(p.ok);
    const core = createDomainAnalysis(p.value.rawAst, () => {}, p.value.limits);
    assert.equal(core.enclose(closed(1, 1)).domain, 'valid');
    assert.equal(core.enclose(closed(-1, -1)).domain, 'uncertain');
  }
});

test('E2.9d.2b: guards/deadline діють у кожному проході та після cached Power', () => {
  const p = prepared('x^{1/3}');
  let expired = false, checks = 0;
  const stop = new Error('caller deadline');
  const core = createDomainAnalysis(p.rawAst, () => { checks++; if (expired) throw stop; }, p.limits);
  core.enclose(closed(-3, -1)); assert.ok(checks > 3);
  expired = true;
  assert.throws(() => core.enclose(closed(-3, -1)), error => error === stop);
  assert.throws(() => core.partition(-2, 2), error => error === stop);
  const root = prepared('\\sqrt{x}');
  let visits = 0;
  const interrupted = createDomainAnalysis(root.rawAst, () => { if (++visits === 5) throw stop; }, root.limits);
  assert.throws(() => interrupted.partition(-2, 2), error => error === stop);
  assert.equal(visits, 5);
  for (const interval of [closed(2, 1), closed(NaN, 1), closed(0, Infinity), { ...closed(0, 0), xMaxClosed: false }]) {
    assert.throws(() => analysis('x').enclose(interval), RangeError);
  }
});
