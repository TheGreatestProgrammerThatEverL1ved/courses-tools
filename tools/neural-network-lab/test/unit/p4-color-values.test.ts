import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {colorHex} from '../../src/math/colors.ts';
import {hasColorSource} from '../../src/math/colors/source.ts';
import {createRealRuntime} from '../../src/math/runtime.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import {createEmptyDocument,createMathItem,createDocumentStore,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {prepareDocumentPaste} from '../../src/calculator/editor/clipboard.ts';
import type {CalculatorValue} from '../../src/calculator/dependencies.ts';
const value=(source:string,definitions:readonly {id:string;source:string}[]=[]):CalculatorValue=>{
 const out=createCalculatorRuntime().evaluate([...definitions,{id:'value',source}]);assert.ok(out.ok,JSON.stringify(out));const result=out.value.rows.at(-1)!.result;assert.ok(result.ok,JSON.stringify(result));return result.value;
};
const hex=(value:CalculatorValue)=>{assert.ok(value.kind==='color');return colorHex(value);};
const palette=(value:CalculatorValue)=>{assert.ok(value.kind==='list'&&value.elementType==='color');return value.values.map(v=>{assert.ok(typeof v!=='number'&&v.kind==='color');return colorHex(v);});};
const wire=<T extends object>(out:T)=>({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0});
test('P4 color values use the ordinary parser, dependencies, functions and lazy branches with hue independent of angle mode',()=>{
 for(const [source,expected] of [['rgb(255,0,0)','#ff0000'],['hsv(120,1,1)','#00ff00'],['okhsv(0,0,1)','#ffffff'],['oklab(.5,0,0)','#636363'],['oklch(0,0,0)','#000000']] as const)assert.equal(hex(value(source)),expected);
 assert.equal(hex(value('c',[{id:'a',source:'a=86'},{id:'c',source:'c=rgb(a,101,179)'}])),'#5665b3');
 assert.equal(hex(value('f(255)',[{id:'f',source:'f(t)=rgb(t,0,0)'}])),'#ff0000');assert.equal(hex(value('cases(1>0:rgb(0,0,255),1/0)')),'#0000ff');
 for(const angle of ['radians','degrees'] as const){const out=createCalculatorRuntime(angle).evaluate([{id:'c',source:'c=hsv(120,1,1)'}]);assert.ok(out.ok);const result=out.value.rows[0].result;assert.ok(result.ok);assert.equal(hex(result.value),'#00ff00');}
 const paste=prepareDocumentPaste('c=rgb(255,0,0)\nd=okhsv(230,.52,.7)');assert.ok(paste.ok);assert.equal(hex(value(paste.sources[1].split('=')[1])),'#5591ad');
});
test('P4 homogeneous color lists retain keys through lifting, indexing, joins, repeat, unique, sorting and finite For',()=>{
 assert.deepEqual(palette(value('hsv([0,120,240],1,1)')),['#ff0000','#00ff00','#0000ff']);
 const defs=[{id:'C',source:'C=[rgb(255,0,0),rgb(0,0,255)]'}];assert.equal(hex(value('C[2]',defs)),'#0000ff');
 assert.deepEqual(palette(value('repeat(C,[2,1])',defs)),['#ff0000','#ff0000','#0000ff']);assert.deepEqual(palette(value('unique(join(C,C))',defs)),['#ff0000','#0000ff']);assert.deepEqual(palette(value('sort(C,[2,1])',defs)),['#0000ff','#ff0000']);
 assert.deepEqual(palette(value('rgb(a,0,0) for a=[0,255]')),['#000000','#ff0000']);assert.deepEqual(palette(value('c for c=C',defs)),['#ff0000','#0000ff']);
 const source='C=hsv([0,120,240],1,1)',a=value('C',[{id:'C',source}]),b=value('C',[{id:'C',source}]);assert.ok(a.kind==='list'&&b.kind==='list');assert.deepEqual(a.keys,b.keys);assert.equal(new Set(a.keys).size,3);
});
test('P4 numeric/point/boolean consumers reject typed color misuse and budgets cannot be hidden by color lists',()=>{
 for(const source of ['rgb(1,2,3)+1','(rgb(1,2,3),0)','sin(rgb(1,2,3))','[1,rgb(1,2,3)]','[rgb(1,2,3),(0,0)]','cases(rgb(1,2,3):1,2)','sort([rgb(1,2,3)])','rgb(1,2)','rgb=1']){
  const out=createCalculatorRuntime().evaluate([{id:'v',source}]);assert.ok(out.ok);assert.ok(!out.value.rows[0].result.ok,source);
 }
 const out=createRealRuntime().evaluateValue({source:'color',rawAst:['Oklab',.6,.4,.4],symbols:[]},{},{maxOperations:8});assert.ok(!out.ok&&out.diagnostic.code==='operation-budget');
});
test('P4 Worker transports strict color values and palettes without plotting them; dimension changes invalidate dependent colors',async()=>{
 const evaluate=createSnapshotEvaluator(),viewport={xMin:0,xMax:300,yMin:-1,yMax:1,width:400,height:400,coordinates:defaultCoordinates};
 const rows=[{id:'c',source:'c=rgb(width/2,0,0)'},{id:'C',source:'C=hsv([0,120,240],1,1)'},{id:'p',source:'(1,0)'}];
 for(const width of [400,500]){
  const snapshot={rows,plot:{automatic:true as const,curves:[],viewport:{...viewport,width}}};assert.ok(isComputeSnapshot(snapshot));const out=await evaluate(snapshot,()=>false);assert.ok(out?.result.ok);assert.ok(isComputeResponse(wire(out)),JSON.stringify(out));assert.equal(hex(out.result.value.rows[0].result.ok?out.result.value.rows[0].result.value:assert.fail()),width===400?'#c80000':'#fa0000');assert.deepEqual(out.geometry?.curves.map(r=>r.id),['p']);
  const bad=structuredClone(wire(out));assert.ok(bad.result.ok);const row=bad.result.value.rows[0];assert.ok(row.result.ok&&row.result.value.kind==='color');(row.result.value.rgb as unknown as number[])[0]=2;assert.equal(isComputeResponse(bad),false);
 }
});
test('P4 color source has explicit capability, preserves invalid drafts and shared history, and reads released scalar products',async()=>{
 const item=createMathItem('c=rgb(1,2,3)','c'),store=createDocumentStore({...createEmptyDocument(),items:[item,createMathItem('d=oklch(','draft')]});store.dispatch({type:'update-item',id:'c',patch:{source:'c=hsv(120,1,1)'}});store.undo();assert.equal(store.getSnapshot().document.items[0].kind,'math');store.redo();
 const work={document:store.getSnapshot().document,selection:store.getSnapshot().session,workspace:defaultWorkspaceLayout,work:newWork(),resources:[]},file=await exportPortable(work),json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('calculator.colors.v1'));assert.deepEqual((await readPortable(file)).document.items,work.document.items);
 json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='calculator.colors.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/colors/);
 assert.equal(hasColorSource('c_{rgb}=2'),false);assert.equal(hasColorSource('c=\\operatorname{rgb}('),true);assert.equal(hasColorSource('c=oklch('),true);
 const released=createCalculatorRuntime().evaluate([{id:'r',source:'r=2',legacySyntax:true},{id:'g',source:'g=3',legacySyntax:true},{id:'b',source:'b=4',legacySyntax:true},{id:'v',source:'r*g*b',legacySyntax:true}]);assert.ok(released.ok);assert.deepEqual(released.value.rows.at(-1)!.result,{ok:true,value:{kind:'scalar',value:24}});
});
