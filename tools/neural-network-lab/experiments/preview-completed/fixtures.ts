import { assert,ranges,length,intersect } from './controller.ts';
const v=(xMin,xMax,yMin,yMax)=>({xMin,xMax,yMin,yMax,width:800,height:600});
export const fixtures=[
  {name:'line',source:'x-12',viewport:v(2,14,-12,4)},
  {name:'square',source:'x^2',viewport:v(-1,1,-32,32)},
  {name:'pole',source:'1/x',viewport:v(-1,1,-8,8)},
  {name:'sigmoid',source:'\\operatorname{sigmoid}(1000000(x-0.123456789))',viewport:v(-.5,.5,-.1,1.1)},
];
export function sequence(fixture,kind='normal',count=64) {
  const o=fixture.viewport,cx=(o.xMin+o.xMax)/2,cy=(o.yMin+o.yMax)/2,dx=(o.xMax-o.xMin)/2,dy=(o.yMax-o.yMin)/2;
  return Array.from({length:count},(_,index)=>{
    const i=index+1,shift=kind==='fast'?i*1.5:kind==='jump'?8:3*i/count,zoom=kind==='scale'?(i<=count/2?1:.5):i%2?1:1.02;
    const x=cx+shift*2*dx,y=fixture.name==='line'?cy+shift*2*dx:fixture.name==='square'?x*x:cy;
    return v(x-dx*zoom,x+dx*zoom,y-dy*zoom,y+dy*zoom);
  });
}
export const exact=(source,x)=>source==='x-12'?x-12:source==='x^2'?x*x:source==='1/x'?1/x:source.includes('sqrt')?Math.sqrt(x):1/(1+Math.exp(-1e6*(x-.123456789)));
export function oracle(segments,viewport,source,gaps=[]) {
  const scale=viewport.height/(viewport.yMax-viewport.yMin);
  for(const segment of segments) {
    for(const [x,y] of segment)assert(Number.isFinite(exact(source,x))&&Math.abs(y-exact(source,x))*scale<=.505,'independent vertex error');
    for(let i=1;i<segment.length;i++) {
      const a=segment[i-1],b=segment[i];assert(a[0]<b[0],'ordered chord');
      if(source==='1/x')assert(!(a[0]<=0&&b[0]>=0),'pole bridge');
      for(const gap of gaps)assert(Math.min(b[0],gap.xMax)<=Math.max(a[0],gap.xMin),'gap bridge');
      for(const f of [.25,.5,.75]) {
        const x=a[0]*(1-f)+b[0]*f,y=a[1]*(1-f)+b[1]*f;
        assert(Math.abs(y-exact(source,x))*scale<=.505,'independent chord error');
      }
    }
  }
}
export function checkCommits(commits,source) {
  for(const r of commits) {
    if(r.kind==='final')oracle(r.segments,r.viewport,source);
    else {
      oracle(r.extra,r.viewport,source,r.origin?.gaps??[]);
      const b=ranges(r.baseline),p=ranges(r.segments);
      assert(length(b)-intersect(b,p)<=1e-10,'independent B union loss');
    }
  }
}
