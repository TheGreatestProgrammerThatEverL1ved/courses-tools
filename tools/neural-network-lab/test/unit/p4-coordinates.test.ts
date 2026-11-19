import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultCoordinates } from '../../src/plot/coordinates/settings.ts';
import { anchorToPoint,pointToAnchor,displayViewport } from '../../src/plot/coordinates/transform.ts';
import { wheelAxis, transformViewport } from '../../src/plot/viewport-transform.ts';
import { panViewport,fitPointViewport } from '../../src/plot/viewport.ts';
import { fitCurveViewport } from '../../src/plot/fit-curve.ts';
import { createEmptyDocument,copyDocument } from '../../src/state/document.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { isPlotGeometry } from '../../src/workers/protocol.ts';
import { defaultWorkspaceLayout } from '../../src/state/workspace.ts';
import { newWork } from '../../src/persistence/work.ts';
import { exportPortable,readPortable } from '../../src/persistence/serialize.ts';
const settings={...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log' as const},grid:'none' as const};
const v={xMin:1,xMax:100,yMin:-10,yMax:10,coordinates:settings};
const extent={width:800,height:400};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(b)),`${a} ≈ ${b}`);
test('P4 log: 1/10/100, raw inverse, anchors, pan and selected-axis zoom',()=>{
  assert.deepEqual([1,10,100].map(x=>pointToAnchor([x,0],v).u),[0,.5,1]);
  assert.deepEqual(anchorToPoint({u:.5,v:.5},v),[10,0]);
  assert.deepEqual(displayViewport(v),{xMin:0,xMax:2,yMin:-10,yMax:10});
  const zoom=transformViewport(v,{u:.5,v:.5},{u:.5,v:.5},.5,extent,'x');
  close(zoom.xMin,Math.sqrt(10));close(zoom.xMax,10*Math.sqrt(10));
  assert.equal(zoom.yMin,v.yMin);assert.equal(zoom.yMax,v.yMax);
  const pan=panViewport(v,{x:400,y:0},extent);close(pan.xMin,.1);close(pan.xMax,10);
  const fitted=fitPointViewport(v,[100,3],extent);close(fitted.xMin,10);close(fitted.xMax,1000);close((fitted.yMin+fitted.yMax)/2,3);
  assert.equal(wheelAxis({...v,coordinates:{...settings,x:{...settings.x,visible:false}}},{x:0,y:200},{left:0,top:0,width:800,height:400}),'y');
  assert.throws(()=>copyDocument({...createEmptyDocument(),viewport:{...v,xMin:0}}));
  assert.throws(()=>fitPointViewport(v,[0,3],extent));
});
test('P4 Worker: logarithmic geometry has raw values and validates complete coverage',async()=>{
  const rows=[{id:'c',source:'y=x'}];
  const out=await createSnapshotEvaluator()({rows,plot:{curves:[],automatic:true,viewport:{...v,yMin:1,yMax:100,coordinates:{...settings,y:settings.x},...extent}}},()=>false);
  assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry),JSON.stringify(out.geometry));
  const result=out.geometry.curves[0].result;assert.ok(result.ok);assert.ok(!('kind' in result.value));
  assert.equal(result.value.status,'sampled');assert.ok(result.value.segments.length);
  for(const p of result.value.segments.flat())close(p[0],p[1]);
});
test('P4 angle mode invalidates numeric results and curve preparation together',async()=>{
  const rows=[{id:'a',source:'a=sin(90)'},{id:'c',source:'y=a+x'}];
  const out=await createSnapshotEvaluator()({rows,plot:{curves:[],automatic:true,viewport:{xMin:0,xMax:2,yMin:0,yMax:4,...extent,coordinates:{...defaultCoordinates,angle:'degrees'}}}},()=>false);
  assert.ok(out?.result.ok);const scalar=out.result.value.rows[0].result;assert.ok(scalar.ok&&scalar.value.kind==='scalar');assert.equal(scalar.value.value,1);
  const c=out.geometry?.curves[0].result;assert.ok(c?.ok&&!('kind' in c.value));
  assert.ok(c.value.segments.length);for(const [x,y] of c.value.segments.flat())close(y,x+1);
});
test('P4 curve fit pads in log screen coordinates and preserves settings',()=>{
  const viewport={...v,yMin:1,yMax:100,coordinates:{...settings,y:settings.x}};
  const result=fitCurveViewport(viewport,{status:'estimated',bounds:[10,100],sampleBounds:[10,100],residuals:[0,0],tolerance:1e-12,accuracy:{absoluteTolerance:1e-12,relativeTolerance:0},coverageComplete:true,interval:{xMin:1,xMax:100},coverage:[],probes:[],stats:{evaluations:0,enclosures:0,astChecks:0,records:0,depth:0,yields:0,elapsedMs:0}},extent,{kind:'range'});
  assert.equal(result.status,'candidate');if(result.status!=='candidate')return;
  close(result.viewport.yMin,10**.95);close(result.viewport.yMax,10**2.05);assert.deepEqual(result.viewport.coordinates,viewport.coordinates);
});
test('P4 portable: new capability required, old v1 still defaults; settings survive roundtrip',async()=>{
  const document=copyDocument({...createEmptyDocument(),viewport:v});
  const state={document,selection:{selectedItemId:null,selectedNetworkId:null,selectedEntityId:null,numericDraft:null},workspace:defaultWorkspaceLayout,work:newWork(),resources:[]};
  const blob=await exportPortable(state);const input=JSON.parse(await blob.text());
  assert.ok(input.requiredCapabilities.includes('plane.coordinates.v1'));
  const restored=await readPortable(blob);assert.deepEqual(restored.document.viewport,v);
  input.requiredCapabilities=input.requiredCapabilities.filter((s:string)=>s!=='plane.coordinates.v1');
  await assert.rejects(readPortable(new Blob([JSON.stringify(input)])),/capability/);
  delete input.document.viewport.coordinates;
  const old=await readPortable(new Blob([JSON.stringify(input)]));assert.equal(old.document.viewport.coordinates,undefined);
});
test('P4 readonly width/height follow CSS extent and reject assignments/invalid dimensions',async()=>{
  const run=createSnapshotEvaluator(),rows=[{id:'a',source:'a=width/height'},{id:'b',source:'2+3'},{id:'c',source:'y=a*x'}];
  for(const [width,height,expected] of [[800,400,2],[400,800,.5]]){
    const out=await run({rows,plot:{curves:[],automatic:true,viewport:{xMin:0,xMax:2,yMin:0,yMax:5,width,height}}},()=>false);
    assert.ok(out?.result.ok);const a=out.result.value.rows[0].result,b=out.result.value.rows[1].result;
    assert.ok(a.ok&&a.value.kind==='scalar'&&b.ok&&b.value.kind==='scalar');assert.equal(a.value.value,expected);assert.equal(b.value.value,5);
    const curve=out.geometry?.curves.find(r=>r.id==='c')?.result;assert.ok(curve?.ok&&!('kind' in curve.value));
    for(const [x,y] of curve.value.segments.flat())close(y,x*expected);
  }
  const {createCalculatorRuntime}=await import('../../src/calculator/dependencies.ts');
  const r=createCalculatorRuntime('radians',{width:800,height:400});
  for(const source of ['width=2','height=-1','f(width)=2']){const d=r.evaluate([{id:'a',source}]);assert.ok(d.ok);assert.equal(d.value.rows[0].result.ok,false,source);}
  for(const dims of [{width:-1,height:400},{width:800,height:0},{width:800.1,height:400}])assert.throws(()=>r.setViewportDimensions(dims));
});
test('P4 polar grid keeps equal pixel units after resize without mutating stored bounds',async()=>{
  const {planeViewport}=await import('../../src/plot/coordinates/transform.ts');
  const requested={xMin:-10,xMax:10,yMin:-10,yMax:10,coordinates:{...defaultCoordinates,grid:'polar' as const}};
  for(const extent of [{width:800,height:400},{width:400,height:800}]){
    const actual=planeViewport({...requested,...extent});
    close(extent.width/(actual.xMax-actual.xMin),extent.height/(actual.yMax-actual.yMin));
    assert.ok(actual.xMin<=requested.xMin&&actual.xMax>=requested.xMax&&actual.yMin<=requested.yMin&&actual.yMax>=requested.yMax);
    assert.equal(requested.xMin,-10);assert.equal(requested.xMax,10);assert.equal(requested.yMin,-10);assert.equal(requested.yMax,10);
    const a=pointToAnchor([1,0],actual),b=pointToAnchor([0,1],actual),origin=pointToAnchor([0,0],actual);
    close((a.u-origin.u)*extent.width,(b.v-origin.v)*extent.height);
  }
});
