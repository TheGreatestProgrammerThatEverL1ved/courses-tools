"""Independent Python Fraction + Decimal oracle; no production-code imports.
Regenerate: python3 test/fixtures/viewport-oracle.py > test/fixtures/viewport-oracle.json
Verify:    python3 test/fixtures/viewport-oracle.py --check
"""
from fractions import Fraction as F
from decimal import Decimal as D, localcontext
import json
from pathlib import Path
import sys

EPS, TINY, CAP = F(1, 2**52), F(1, 2**1074), F(1, 2**26)
BASE = dict(xMin=2, xMax=14, yMin=-12, yMax=4)
CASES = []


def case(name, bounds=BASE, initial=(.25, .75), current=None, scale=.5, extent=(800, 600)):
    current = initial if current is None else current
    data = dict(name=name, viewport=bounds, initial=dict(zip(('u', 'v'), initial)),
                current=dict(zip(('u', 'v'), current)), scale=scale,
                extent=dict(zip(('width', 'height'), extent)))
    result = {}
    try:
        for low, high, a0, a1, pixels in zip(('xMin', 'yMin'), ('xMax', 'yMax'), initial, current, extent):
            l, h, s, u, v = map(F, (bounds[low], bounds[high], scale, a0, a1))
            span = h-l
            assert span > 0 and float(span) < float('inf') and pixels / float(span) < float('inf')
            a, target = l+u*span, s*span
            # Python's Fraction -> float is independent correctly-rounded conversion.
            lo, hi = float(a-v*target), float(a+(1-v)*target)
            r = F(hi)-F(lo)
            assert lo < hi and float(r) < float('inf') and pixels / float(r) < float('inf')
            assert s == 1 or r != span
            m = max(1, abs(l)/span, abs(h)/span, abs(a)/span, abs(F(lo))/r, abs(F(hi))/r, abs(a)/r)
            tau = min(CAP, 32*EPS*m + 8*TINY/r)
            se, ae = abs(r/target-1), abs((a-F(lo))/r-v)
            assert se <= tau and ae <= tau
            # Independently check final rounding with 3000-digit decimal operations.
            with localcontext() as ctx:
                ctx.prec = 3000
                dec = lambda f: D(f.numerator)/D(f.denominator)
                assert float(dec(a)-dec(v)*dec(target)) == lo
                assert float(dec(a)+(1-dec(v))*dec(target)) == hi
            result.update({low: lo, high: hi})
        data.update(expected=result)
    except (AssertionError, OverflowError, ZeroDivisionError):
        data['expected'] = None
    CASES.append(data)


case('N1')
case('N2-out', scale=2)
case('N2-center', initial=(.5, .5))
case('N2-top-left', initial=(0, 1))
case('N5', current=(.375, .75))
case('outside anchors', initial=(-.5, 1.5), current=(1.5, -.5))
case('moving centroid pan', current=(.5, .5), scale=1)
case('N7-large', dict(xMin=2.0**1023, xMax=1.5*2**1023, yMin=-1.5*2**1023, yMax=-2.0**1023), (.5, .5))
case('N7-small', dict(xMin=-2.0**-500, xMax=2.0**-500, yMin=-2.0**-500, yMax=2.0**-500), (.5, .5))
case('intermediate ratio overflow', dict(xMin=0, xMax=2.0**-1000, yMin=-2.0**-1000, yMax=0), (0, 1), scale=2.0**1000, extent=(1, 1))
case('tiny representable scale', dict(xMin=0, xMax=2.0**1000, yMin=-2.0**1000, yMax=0), (0, 1), scale=2.0**-1000, extent=(1, 1))
case('huge world anchor cancels', dict(xMin=-2.0**1022, xMax=2.0**1022, yMin=-2.0**1022, yMax=2.0**1022), (4, 4), (8, 8))
case('subnormal endpoint tie-even', dict(xMin=5e-324, xMax=2e-308, yMin=5e-324, yMax=2e-308), (0, 0), (0, 0), scale=1.5, extent=(1, 1))
case('N8-overflow', dict(xMin=2.0**1023, xMax=1.5*2**1023, yMin=-1.5*2**1023, yMax=-2.0**1023), (.5, .5), scale=4)
case('N8-collapse', dict(xMin=1, xMax=1+2.0**-52, yMin=-12, yMax=4), (.5, .5))
case('lost zoom only one axis', dict(xMin=1, xMax=1+2.0**-52, yMin=-12, yMax=4), (0, 0), scale=1+2.0**-52)
case('anchor error cap', dict(xMin=1, xMax=1+2.0**-40, yMin=0, yMax=1), (.1, .1), (.3, .3), scale=.7)
case('scale error cap', dict(xMin=1, xMax=1+2.0**-40, yMin=0, yMax=1), (0, 0), scale=.7)
case('final px/unit overflow', dict(xMin=0, xMax=1e-305, yMin=0, yMax=1e-305), (0, 0), scale=.001)
case('scale underflows bounds', scale=5e-324)
for exponent in (-1000, -500, -10, 0, 10, 500, 1000):
    a = 2.0**exponent
    for s in (.7, 1.125, 2):
        case(f'fractional e={exponent} s={s}', dict(xMin=-a, xMax=1.5*a, yMin=.25*a, yMax=2*a),
             (.1, .7), (.3, .6), scale=s, extent=(1, 1))

with localcontext() as ctx:
    ctx.prec = 150
    scale = D(1)/D(2).sqrt()
    # Ideal N3 geometry with irrational factor, distinct from Float64 factor oracle.
    irrational = dict(scale=str(scale), bounds={
        'xMin': str(5-3*scale), 'xMax': str(5+9*scale),
        'yMin': str(-12*scale), 'yMax': str(4*scale)})
    subnormal = dict(delta=-644000, idealMinValueUnits=str(D(2)**(D(2)/3)),
                     relativeError=str(D(2)/(D(2)**(D(2)/3))-1))
    wheel = [dict(delta=d, ideal=str(D(2)**(D.from_float(d)/600))) for d in
             (-613260.1, -600000.25, -123456.789, 123456.789, 600000.25, 613800.125, -644400.0)]
document = dict(provenance='Python Fraction exact binary64 inputs; Decimal 3000-digit bounds; Decimal 150-digit irrational N3',
                cases=CASES, irrational=irrational, subnormal=subnormal, wheel=wheel)
encoded = json.dumps(document, ensure_ascii=False, indent=2) + '\n'
if '--check' in sys.argv:
    assert Path(__file__).with_suffix('.json').read_text() == encoded
    print(f'{len(CASES)} exact/Decimal oracle cases verified')
else:
    print(encoded, end='')
