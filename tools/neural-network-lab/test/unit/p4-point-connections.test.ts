import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isPlotGeometry} from '../../src/workers/protocol.ts';
import {createDocumentStore,createEmptyDocument,createMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {displayPoint,displayViewport} from '../../src/plot/coordinates/transform.ts';
const viewport={xMin:-1,xMax:5,yMin:-1,yMax:5,width:400,height:400};
test('P4 connected point sets preserve authored order, open geometry and finite clipping',async()=>{
 const out=await createSnapshotEvaluator()({rows:[{id:'p',source:'[(0,0),(3,4),(3,4),(4,0)]',connectPoints:true}],plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const r=out.geometry.curves[0].result;assert.ok(r.ok&&!('kind' in r.value));const g=r.value;assert.equal(g.status,'sampled');assert.equal(g.segments.length,4);assert.equal(g.connectionSegments?.length,2);assert.deepEqual(g.connectionSegments[0][0],[0,0]);assert.deepEqual(g.connectionSegments[0].at(-1),[3,4]);assert.deepEqual(g.connectionSegments[1].at(-1),[4,0]);for(const [x,y] of g.connectionSegments[0])assert.ok(Math.abs(4*x-3*y)<1e-12);for(const [x,y] of g.connectionSegments[1])assert.ok(Math.abs(y-(16-4*x))<1e-12);
 const bad=structuredClone(out.geometry);const s=bad.curves[0].result;assert.ok(s.ok&&!('kind' in s.value));(s.value as any).connectionSegments=[[[0,0],[Infinity,1]]];assert.equal(isPlotGeometry(bad),false);
});
test('P4 point connections have conservative log display error and no artificial closing edge',async()=>{
 const v={...viewport,xMin:1,xMax:100,yMin:1,yMax:100,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log' as const},y:{...defaultCoordinates.y,scale:'log' as const}}};
 const out=await createSnapshotEvaluator()({rows:[{id:'p',source:'[(1,10),(100,100)]',connectPoints:true}],plot:{automatic:true,curves:[],viewport:v}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind' in result.value));assert.equal(result.value.status,'sampled');assert.equal(result.value.connectionSegments?.length,1);const d=displayViewport(v);
 for(const path of result.value.connectionSegments)for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],ad=displayPoint(a,v),bd=displayPoint(b,v),mid=displayPoint([(a[0]+b[0])/2,(a[1]+b[1])/2],v);assert.ok(Math.hypot((mid[0]-(ad[0]+bd[0])/2)*v.width/(d.xMax-d.xMin),(mid[1]-(ad[1]+bd[1])/2)*v.height/(d.yMax-d.yMin))<=.51);}
});
test('P4 connection setting is a math/history change with strict capability roundtrip and preserved points on edge budget refusal',async()=>{
 const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem('[(0,0),(3,4),(4,0)]','p')]}),before=store.getSnapshot();store.dispatch({type:'set-point-connections',id:'p',enabled:true});const saved=store.getSnapshot();assert.equal(saved.versions.mathRevision,before.versions.mathRevision+1);assert.equal(saved.history.undoDepth,before.history.undoDepth+1);store.undo();assert.deepEqual(store.getSnapshot().document,before.document);store.redo();assert.deepEqual(store.getSnapshot().document,saved.document);
 const state={document:saved.document,selection:saved.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()},file=await exportPortable(state),read=await readPortable(file);assert.deepEqual(read.document,saved.document);const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.point-connections.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='plot.point-connections.v1');await assert.rejects(readPortable(new Blob([JSON.stringify(json)])),/capability/);
 const out=await createSnapshotEvaluator()({rows:[{id:'p',source:'[(0,0),(3,4),(4,0)]',connectPoints:true}],plot:{automatic:true,curves:[],viewport,budget:{maxVertices:3}}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind' in result.value));assert.equal(result.value.status,'budget-exhausted');assert.equal(result.value.segments.length,3);assert.equal(result.value.connectionSegments?.length,0);
});
