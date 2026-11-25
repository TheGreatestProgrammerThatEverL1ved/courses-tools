import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isPlotGeometry} from '../../src/workers/protocol.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createSamplingMeter} from '../../src/plot/sampling/explicit.ts';
import {sampleImplicit} from '../../src/plot/sampling/implicit.ts';
import {cornerPolynomialSign} from '../../src/plot/sampling/corner-sign.ts';
import type {SampledCurve,Point} from '../../src/plot/sampling/contract.ts';
const viewport={xMin:-2,xMax:2,yMin:-2,yMax:2,width:240,height:240};
const run=async(source:string)=>{
 const out=await createSnapshotEvaluator()({rows:[{id:'c',source}],plot:{curves:[],automatic:true,viewport}},()=>false);
 assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry),JSON.stringify(out.geometry));
 const r=out.geometry.curves[0]?.result;assert.ok(r?.ok&&!('kind' in r.value),JSON.stringify(out));return r.value;
};
const inside=(p:Point,polygon:readonly Point[])=>{let yes=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
 const a=polygon[i],b=polygon[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;
}return yes;};
const belongs=(g:SampledCurve,p:Point)=>g.segments.some(poly=>inside(p,poly));
test('P4 implicit circle and vertical line use raw residuals with bounded contour error',async()=>{
 const circle=await run('x^2+y^2=1');assert.equal(circle.topology,'path');assert.equal(circle.status,'sampled');assert.ok(circle.segments.length>30);
 const quadrants=new Set<string>();for(const s of circle.segments){for(const [x,y] of s){assert.ok(Math.abs(x*x+y*y-1)<1e-8);quadrants.add(`${Math.sign(x)},${Math.sign(y)}`);}const [a,b]=s,m=[(a[0]+b[0])/2,(a[1]+b[1])/2];assert.ok(Math.abs(Math.hypot(...m)-1)*60<.5);}
 for(const q of ['1,1','1,-1','-1,1','-1,-1'])assert.ok(quadrants.has(q));
 const line=await run('x=1');assert.equal(line.status,'sampled');assert.ok(line.segments.length);for(const [x] of line.segments.flat())assert.equal(x,1);
 const pole=await run('1/x=0');assert.equal(pole.segments.length,0);
});
test('P4 inequalities fill correct regions and preserve individual boundary kinds',async()=>{
 const plane=await run('x*0+y*0>=0');assert.equal(plane.status,'sampled');assert.equal(belongs(plane,[.17,.24]),true);
 const half=await run('y>x');assert.equal(half.topology,'region');assert.equal(half.status,'sampled');assert.ok(half.boundaryKinds?.every(k=>k==='strict'));
 assert.equal(belongs(half,[-.7,1.2]),true);assert.equal(belongs(half,[1.2,-.7]),false);
 const disk=await run('x^2+y^2<=1');assert.equal(disk.status,'sampled');assert.equal(belongs(disk,[.17,.24]),true);assert.equal(belongs(disk,[1.7,.2]),false);assert.ok(disk.boundaryKinds?.every(k=>k==='inclusive'));
 const mixed=await run('x>=0 and y>0');assert.equal(mixed.status,'sampled');assert.equal(belongs(mixed,[.7,1.2]),true);assert.equal(belongs(mixed,[-.7,1.2]),false);assert.equal(belongs(mixed,[.7,-1.2]),false);assert.ok(mixed.boundaryKinds?.includes('strict'));assert.ok(mixed.boundaryKinds?.includes('inclusive'));
 const chained=await run('0<x<1');assert.equal(belongs(chained,[.51,.23]),true);assert.equal(belongs(chained,[1.51,.23]),false);assert.equal(belongs(chained,[-.51,.23]),false);
});
test('P4 spatial cancellation and numerical failures return no unverified links',async()=>{
 const p=createCalculatorRuntime().preparePlot({id:'c',source:'x^2+y^2=1'});assert.ok(p.ok&&p.value.kind==='implicit-curve');
 let cancelled=false;setTimeout(()=>{cancelled=true;},5);
 const g=await sampleImplicit(p.value,viewport,createSamplingMeter(),{cancelled:()=>cancelled});assert.equal(g.status,'cancelled');assert.deepEqual(g.segments,[]);
 const budget=await sampleImplicit(p.value,viewport,createSamplingMeter({maxEvaluations:4}));assert.equal(budget.status,'budget-exhausted');assert.ok(budget.stats.evaluations<=4);
 const ambiguous=await run('x*0+y*0=0');assert.notEqual(ambiguous.status,'sampled');assert.ok(ambiguous.diagnostics.length);assert.deepEqual(ambiguous.segments,[]);
});
test('P4 implicit interval chord certificate rejects high-frequency probe aliasing',async()=>{
 const source='x-0.05*sin(2*pi*1024*y/6)=0',out=await createSnapshotEvaluator()({rows:[{id:'c',source}],plot:{curves:[],automatic:true,viewport:{xMin:-3,xMax:3,yMin:-3,yMax:3,width:384,height:384},budget:{maxEvaluations:300}}},()=>false);
 assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry));const r=out.geometry.curves[0].result;assert.ok(r.ok&&!('kind' in r.value));assert.notEqual(r.value.status,'sampled');
 for(const segment of r.value.segments)for(let j=1;j<segment.length;j++)for(let i=1;i<17;i++){
  const a=segment[j-1],b=segment[j],t=i/17,x=a[0]*(1-t)+b[0]*t,y=a[1]*(1-t)+b[1]*t;
  assert.ok(Math.abs(x-.05*Math.sin(2*Math.PI*1024*y/6))*64<=.5);
 }
});
test('P4 implicit log geometry certifies the displayed chord through the inverse transform',async()=>{
 const {defaultCoordinates}=await import('../../src/plot/coordinates/settings.ts');
 const v={xMin:.01,xMax:100,yMin:.01,yMax:100,width:240,height:240,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log' as const},y:{...defaultCoordinates.y,scale:'log' as const}}};
 const out=await createSnapshotEvaluator()({rows:[{id:'c',source:'y-x=1'}],plot:{curves:[],automatic:true,viewport:v}},()=>false);
 assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry));const r=out.geometry.curves[0].result;assert.ok(r.ok&&!('kind' in r.value));assert.ok(r.value.segments.length);
 for(const segment of r.value.segments)for(let j=1;j<segment.length;j++)for(let i=1;i<9;i++){
  const a=segment[j-1],b=segment[j],t=i/9,dx=Math.log10(a[0])*(1-t)+Math.log10(b[0])*t,dy=Math.log10(a[1])*(1-t)+Math.log10(b[1])*t;
  assert.ok(Math.abs(dy-Math.log10(10**dx+1))*60<=.5);
 }
});

test('P4 grouped affine regions partition unions and holes without bridging an excluded band',async()=>{
 const band=await run('x>0 and (y>0.03 or y<0.01)');assert.equal(band.status,'sampled');assert.equal(band.segments.length,2);
 for(const x of [-1,.03,1])for(const y of [-1,.005,.015,.02,.025,.04,1])assert.equal(belongs(band,[x,y]),x>0&&(y>.03||y<.01),`(${x},${y})`);
 assert.ok(band.boundaryKinds?.every(kind=>kind==='strict'));
 const union=await run('x>=0 or y>=0');assert.equal(union.status,'sampled');for(const x of [-1,1])for(const y of [-1,1])assert.equal(belongs(union,[x,y]),x>=0||y>=0);
 const plane=await run('x>=0 or x<0');assert.equal(plane.status,'sampled');assert.equal(plane.boundarySegments?.length,0);assert.ok(belongs(plane,[.17,.24])&&belongs(plane,[-.17,-.24]));
 const empty=await run('x>0 and x<0');assert.equal(empty.status,'sampled');assert.equal(empty.segments.length,0);assert.equal(empty.boundarySegments?.length,0);
 const line=await run('x>=0 and x<=0');assert.equal(line.status,'sampled');assert.equal(line.segments.length,0);assert.ok(line.boundarySegments?.length);assert.ok(line.boundarySegments?.flat().every(([x])=>x===0));
});
test('P4 negated nonlinear regions preserve complements and inclusive boundary semantics',async()=>{
 const outside=await run('not (x^2+y^2<1)');assert.equal(outside.status,'sampled');assert.equal(belongs(outside,[.17,.24]),false);assert.equal(belongs(outside,[1.7,.2]),true);assert.ok(outside.boundaryKinds?.every(kind=>kind==='inclusive'));
 const quadrant=await run('not (x>0 or y>=0)');assert.equal(quadrant.status,'sampled');assert.equal(belongs(quadrant,[-1,-1]),true);assert.equal(belongs(quadrant,[1,-1]),false);assert.equal(belongs(quadrant,[-1,1]),false);assert.ok(quadrant.boundaryKinds?.includes('strict')&&quadrant.boundaryKinds?.includes('inclusive'));
});
test('P11 nonlinear region clipping via supported Boolean composition preserves interior membership',async()=>{
  const points:Point[]=[[.2,.3],[-.2,.3],[.2,-.3],[-.2,-.3],[1.3,.3]];
  const quarter=await run('x^2+y^2<=1 and x>0 and y>0');
  const remainder=await run('x^2+y^2<=1 and (x<0 or y<0)');
  for(const [geometry,side] of [[quarter,(x:number,y:number)=>x>0&&y>0],
    [remainder,(x:number,y:number)=>x<0||y<0]] as const){
    assert.equal(geometry.topology,'region');
    assert.ok(geometry.boundaryKinds?.includes('strict')&&geometry.boundaryKinds?.includes('inclusive'));
    for(const [x,y] of points)assert.equal(belongs(geometry,[x,y]),x*x+y*y<=1&&side(x,y),`(${x},${y})`);
  }
  // Membership away from the boundary is the oracle here. The approximation
  // may still publish an explicit partial result near compound boundaries.
});
test('P4 a redundant nonlinear boolean branch cannot bypass the original contour certificate',async()=>{
 const out=await createSnapshotEvaluator()({rows:[{id:'c',source:'x>0.05*sin(2*pi*1024*y/6) and y> -100'}],plot:{curves:[],automatic:true,viewport:{xMin:-3,xMax:3,yMin:-3,yMax:3,width:384,height:384},budget:{maxEvaluations:400}}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind'in result.value));assert.notEqual(result.value.status,'sampled');
 for(const segment of result.value.boundarySegments??[])for(let j=1;j<segment.length;j++)for(let i=1;i<17;i++){const a=segment[j-1],b=segment[j],t=i/17,x=a[0]*(1-t)+b[0]*t,y=a[1]*(1-t)+b[1]*t;assert.ok(Math.abs(x-.05*Math.sin(2*Math.PI*1024*y/6))*64<=.5);}
 const cancellation=await run('1e16+x-1e16>0 and y>0');assert.equal(belongs(cancellation,[.5,.5]),false);
});

test('P11 spatial cells do not report complete empty geometry when a corner zero hides a component', async () => {
  const world = { xMin: 0, xMax: 8, yMin: 0, yMax: 8, width: 48, height: 48 };
  const polynomial = '(x^2+y^2)*((x-0.25)^2+(y-0.25)^2-0.015625)';
  // The contour contains the full radius-1/8 circle, and its strict region
  // contains the center. Neither is sampled at the enclosing cell corners
  // or center; the unrelated zero at (0,0) must not discard the component.
  for (const [body, suffix] of [[polynomial, '=0'], [polynomial, '<0'], [`8*${polynomial}`, '<0']]) {
    const source = `${body}${suffix}`;
    const rows = [{ id: 'c', source }];
    const result = (await createSnapshotEvaluator()({ rows, plot: { curves: rows, viewport: world } }, () => false))?.geometry?.curves[0]?.result;
    assert.ok(result?.ok && !('kind' in result.value), JSON.stringify(result));
    const geometry = result.value;
    if (geometry.status === 'sampled') {
      if (suffix === '<0') assert.ok(belongs(geometry, [.25, .25]), source);
      else assert.ok(geometry.segments.flat().some(([x, y]) => Math.abs(Math.hypot(x - .25, y - .25) - .125) < 1e-7), source);
    } else assert.ok(geometry.gaps.length > 0, `${source}: unresolved geometry must be visible`);
  }
});

test('P11 a rounded zero does not prove a circle merely touches a corner', async () => {
  const view = {xMin:1-2**-53,xMax:1,yMin:7*2**-29,yMax:11*2**-29,width:6,height:6};
  assert.equal(view.xMin**2+view.yMin**2,1,'the probe rounds to zero residual');
  // x²+y² - 1 = -15·2⁻⁵⁸ + 2⁻¹⁰⁶ at this exact dyadic corner.
  assert.equal(cornerPolynomialSign(['Subtract',['Add',['Power','x',2],['Power','y',2]],1],[view.xMin,view.yMin]),-1);
  for (const source of ['x^2+y^2=1','x^2+y^2<1']) {
    const rows=[{id:'c',source}];
    const result=(await createSnapshotEvaluator()({rows,plot:{curves:rows,viewport:view}},()=>false))?.geometry?.curves[0]?.result;
    assert.ok(result?.ok&&!('kind'in result.value),JSON.stringify(result));
    assert.ok(result.value.status!=='sampled'||result.value.segments.length>0,source);
  }
});
