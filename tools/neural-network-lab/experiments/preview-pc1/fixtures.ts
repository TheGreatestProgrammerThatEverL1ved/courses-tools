const v = (xMin, xMax, yMin, yMax) => ({ xMin, xMax, yMin, yMax, width: 800, height: 600 });
export const fixtures = [
  ['line', 'x-12', v(2,14,-12,4), v(100,112,88,104)],
  ['squareY', 'x^2', v(-1,1,0,.25), v(-1,1,0,1)],
  ['squareZoom', 'x^2', v(-2,2,-1,5), v(.9,1.2,.8,1.5)],
  ['pole', '1/x', v(-5,5,-8,8), v(-2,2,-4,4)],
  ['sigmoid', '\\operatorname{sigmoid}(1000000(x-0.123456789))', v(-5,5,-.1,1.1), v(.1234,.1235,-.1,1.1)],
];
export function check(g, source) {
  for (const s of g.curves[0].result.value.segments) for (let i=1;i<s.length;i++) {
    const [a,b]=[s[i-1],s[i]];
    if (!(a[0]<b[0]) || (source==='1/x' && a[0]<=0 && b[0]>=0)) throw Error('gap/order');
    for (const f of [.25,.5,.75]) {
      const x=a[0]*(1-f)+b[0]*f, y=a[1]*(1-f)+b[1]*f;
      const exact=source==='x-12'?x-12:source==='x^2'?x*x:source==='1/x'?1/x:1/(1+Math.exp(-1e6*(x-.123456789)));
      if (Math.abs(exact-y)*g.viewport.height/(g.viewport.yMax-g.viewport.yMin)>.505) throw Error('numeric error');
    }
  }
}
