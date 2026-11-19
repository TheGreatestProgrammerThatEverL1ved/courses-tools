import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import type {CalculatorRow,EvaluatedRow} from '../../src/calculator/dependencies.ts';
import {copyPresentationSources,presentationTemplate,presentationLabel} from '../../src/plot/presentation/model.ts';
import type {PresentationField,PresentationValue} from '../../src/plot/presentation/model.ts';
import {presentationResolver} from '../../src/plot/presentation/resolve.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import {createEmptyDocument,createMathItem,createDocumentStore,defaultWorkspaceLayout,requireMathItem} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {calculatorRows,tablePlots} from '../../src/calculator/tables/projection.ts';
import {createTable,copyTable} from '../../src/calculator/tables/model.ts';
import {createNumericRenderer} from '../../src/plot/adapter.ts';
import {defaultCurveStyle,defaultPointStyle} from '../../src/plot/styles.ts';
const runtime=createCalculatorRuntime();
const run=(rows:readonly CalculatorRow[])=>{const out=runtime.evaluate(rows);assert.ok(out.ok,JSON.stringify(out));return out.value.rows;};
const val=(row:EvaluatedRow,field:PresentationField):PresentationValue=>{const r=row.presentationResult?.[field];assert.ok(r?.ok,JSON.stringify(row));return r.value;};
const wire=<T extends object>(out:T)=>({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0});
const viewport={xMin:-5,xMax:5,yMin:-5,yMax:5,width:400,height:400};
test('P4 presentation expressions use dependencies, own point values, lazy conditions and Unicode-safe literal templates',()=>{
 const p={id:'p',source:'P=(a,a^2)',presentation:{pointColor:'hsv(a*60,1,1)',pointSize:'a+2',pointFilled:'a>0',visible:'a=2',pointLabel:'a=${a}; P=${P}; <b>букви</b>',pointLabelVisible:'1'}};
 const rows=run([{id:'a',source:'a=2'},p]),row=rows[1];assert.deepEqual(row.result,{ok:true,value:{kind:'point',coordinates:[2,4]}});
 assert.equal(val(row,'pointSize'),4);assert.equal(val(row,'pointFilled'),1);assert.equal(val(row,'visible'),1);assert.equal(val(row,'pointLabel'),'a=2; P=(2, 4); <b>букви</b>');assert.deepEqual(row.presentationDependencies?.pointLabel,['a','p']);
 const view=presentationResolver({...createMathItem(p.source,'p'),presentation:p.presentation},row).resolve();assert.equal(view.pointStyle.color,'#00ff00');assert.equal(view.pointLabel.visible,true);assert.equal(view.pointLabel.text,'a=2; P=(2, 4); <b>букви</b>');
 const lazy=run([{id:'p',source:'(1,2)',presentation:{visible:'cases(1>0:1,1/0)',pointSize:'cases(1>0:4,1/0)',pointLabel:'literal $x$ <img onerror=bad> 🙂'}}])[0];assert.equal(val(lazy,'pointSize'),4);assert.equal(val(lazy,'visible'),1);assert.equal(val(lazy,'pointLabel'),'literal $x$ <img onerror=bad> 🙂');
});
test('P4 presentation errors remain field-local; source echo prevents a former style from painting an edited item',()=>{
 const presentation={pointColor:'2',pointSize:'1/0',pointLabel:'${',visible:'q',curveOpacity:'2',pointFilled:'3'};
 const row=run([{id:'p',source:'(1,2)',presentation}])[0];assert.ok(row.result.ok);for(const field of Object.keys(presentation) as PresentationField[])assert.equal(row.presentationResult?.[field]?.ok,false,field);
 const item={...createMathItem('(1,2)','p'),presentation},view=presentationResolver(item,row).resolve();assert.equal(view.pointVisible,false);assert.equal(view.curveVisible,false);assert.equal(view.visible,false);assert.equal(view.errors.length,6);
 const pending=presentationResolver({...item,presentation:{pointColor:'rgb(0,0,0)'}},row).resolve();assert.equal(pending.pointVisible,false);assert.equal(pending.errors.length,0);
 const valid=run([{id:'p',source:'(1,2)',presentation:{pointSize:'4'}}])[0];assert.equal(presentationResolver({...createMathItem('(1,2)','other'),presentation:{pointSize:'4'}},valid).resolve().pointVisible,false);
});
test('P4 style lists and template interpolation preserve sparse table positions, order and per-element conditions',()=>{
 const table=createTable(['X_1','Y_1'],3),prepared=copyTable({...table,columns:table.columns.map((c,i)=>({...c,cells:c.cells.map((cell,j)=>({...cell,source:i===0?String(j+1):j===1?'':String((j+1)*2)})),...(i===1?{presentation:{pointColor:'hsv(X_1*60,1,1)',pointLabel:'X=${X_1},Y=${Y_1}',pointLabelVisible:'1',visible:'X_1>1'}}:{})}))});
 const rows=run(calculatorRows([prepared])),item=tablePlots(prepared)[0],row=rows.find(r=>r.id===item.id)!;
 const label=val(row,'pointLabel');assert.ok(typeof label==='object'&&label.kind==='labels');assert.deepEqual(label.values,['X=1,Y=2','X=3,Y=6']);assert.deepEqual(label.slots?.positions,[0,2]);
 const resolver=presentationResolver(item,row);assert.ok(resolver.hasLists);assert.equal(resolver.resolve(0,0).visible,false);assert.equal(resolver.resolve(1,2).visible,true);assert.equal(resolver.resolve(1,2).pointStyle.color,'#00ffff');assert.equal(resolver.resolve(1,2).pointLabel.text,'X=3,Y=6');assert.equal(resolver.resolve(1,1).pointLabel.visible,false);
 const mismatch=run([{id:'p',source:'[(0,0),(1,1)]',presentation:{pointLabel:'${[1,2]} / ${[3]}'}}])[0];assert.equal(mismatch.presentationResult?.pointLabel?.ok,false);
});
test('P4 presentation sources reject getters/oversize atomically, retain invalid drafts and never evaluate literal labels',()=>{
 let reads=0;assert.throws(()=>copyPresentationSources({get visible(){reads++;return '1';}}));assert.equal(reads,0);for(const v of [{unknown:'1'},{visible:1},{pointSize:'x'.repeat(1001)}])assert.throws(()=>copyPresentationSources(v));
 assert.throws(()=>presentationTemplate('${a'));assert.equal(presentationLabel(presentationTemplate('hello ${a}'),[{kind:'scalar',value:2}]),'hello 2');assert.throws(()=>presentationLabel(presentationTemplate('x'.repeat(121)),[]));assert.throws(()=>presentationTemplate(Array.from({length:17},()=> '${a}').join('')));
 const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem('(1,2)','p')]}),before=store.getSnapshot();store.dispatch({type:'set-presentation',id:'p',sources:{pointColor:'rgb('}});const after=store.getSnapshot();assert.equal(after.history.undoDepth,before.history.undoDepth+1);assert.ok(after.versions.mathRevision>before.versions.mathRevision);assert.ok(Object.isFrozen(requireMathItem(after.document,'p').presentation));store.undo();assert.deepEqual(store.getSnapshot().document,before.document);store.redo();assert.deepEqual(store.getSnapshot().document,after.document);
 assert.throws(()=>store.dispatch({type:'set-presentation',id:'p',sources:{visible:'x'.repeat(1001)}}));assert.deepEqual(store.getSnapshot().document,after.document);
});
test('P4 dependent presentation has explicit capability, typed Worker values and portable sources without cached styles',async()=>{
 const p={...createMathItem('(1,2)','p'),presentation:{pointColor:'rgb(width/2,0,0)',pointLabel:'width=${width}',pointLabelVisible:'1'}};
 const work={document:{...createEmptyDocument(),items:[p]},selection:{selectedItemId:'p',selectedEntityId:null,selectedNetworkId:null,numericDraft:null},workspace:defaultWorkspaceLayout,work:newWork(),resources:[]};
 const file=await exportPortable(work),json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.dependent-presentation.v1'));assert.ok(json.requiredCapabilities.includes('calculator.colors.v1'));assert.deepEqual((await readPortable(file)).document.items[0],p);assert.equal(JSON.stringify(json).includes('presentationResult'),false);
 json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='plot.dependent-presentation.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);
 for(const width of [400,500]){const snapshot={rows:calculatorRows([p]),plot:{automatic:true as const,curves:[],viewport:{...viewport,width}}};assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out?.result.ok);assert.ok(isComputeResponse(wire(out)),JSON.stringify(out));assert.equal(val(out.result.value.rows[0],'pointLabel'),'width='+width);
  const bad=structuredClone(wire(out));assert.ok(bad.result.ok);const row=bad.result.value.rows[0];(row as unknown as {presentationResult:unknown}).presentationResult={...row.presentationResult,visible:{ok:true,value:1}};assert.equal(isComputeResponse(bad),false);
 }
});
test('P4 per-element renderer separates styles, endpoint semantics and missing connection endpoints without resizing per element',()=>{
 const created:{kind:string;parents:unknown;attr:Record<string,unknown>;keys:Record<string,string>}[]=[],live=new Set<object>();let resized=0,suspended=0;
 const board={create(kind:string,parents:unknown,attr:Record<string,unknown>){const entry={kind,parents,attr,keys:{}};created.push(entry);const object={setAttribute(){},rendNode:{setAttribute(k:string,v:string){(entry.keys as Record<string,string>)[k]=v;}} as unknown as Element};live.add(object);return object;},removeObject(o:object){live.delete(o);},suspendUpdate(){suspended++;},unsuspendUpdate(){suspended--;},resizeContainer(){resized++;},setBoundingBox(){}};
 const item={...createMathItem('[(0,0),(1,1),(2,2)]','p'),presentation:{pointColor:'hsv([0,120,240],1,1)',curveColor:'hsv([0,120,240],1,1)',visible:'[0,1,1]',pointFilled:'[1,0,1]'}};
 const row=run([item])[0],resolve=presentationResolver(item,row),elementStyles=[0,1,2].map(i=>resolve.resolve(i)),renderer=createNumericRenderer(board,()=>{},'p');
 const geometry=[[[0,0]],[[1,1]],[[2,2]]] as const;
 renderer.render(geometry,viewport,defaultCurveStyle,defaultPointStyle,true,{topology:'points',elementKeys:['a','b','c'],connectionSegments:[[[0,0],[1,1]],[[1,1],[2,2]]],connectionPairs:[['a','b'],['b','c']]},{elementStyles});
 assert.equal(resized,1);const points=created.filter(o=>o.kind==='point'),lines=created.filter(o=>o.kind==='curve');assert.deepEqual(points.map(o=>o.attr.visible),[false,true,true]);assert.deepEqual(points.map(o=>o.attr.strokeColor),['#ff0000','#00ff00','#0000ff']);assert.equal(points[1].attr.fillOpacity,0);assert.equal(lines.length,1);assert.equal(lines[0].attr.strokeColor,'#0000ff');assert.equal(suspended,0);assert.equal(points[2].keys['data-element-key'],'c');
 renderer.render(geometry,viewport,defaultCurveStyle,defaultPointStyle,true,{topology:'points',elementKeys:['a','b','c']});assert.equal(live.size,3);assert.ok(created.slice(-3).every(o=>o.attr.visible===true&&o.attr.strokeColor==='var(--color-focus)'));
 renderer.dispose();assert.equal(live.size,0);
});
test('P4 presentation condition lists lift comparisons and keep decisive boolean branches lazy',()=>{
 const rows=run([{id:'p',source:'(1,2)',presentation:{visible:'[0,2,3]>1 and [0,0,1]=0',pointFilled:'not ([1,2,3]<2)',curveLabelVisible:'[0,0]>1 and 1/0>0',pointLabelVisible:'[2,3]>1 or 1/0>0'}}])[0];
 for(const [field,expected] of [['visible',[0,1,0]],['pointFilled',[0,1,1]],['curveLabelVisible',[0,0]],['pointLabelVisible',[1,1]]] as const){const v=val(rows,field);assert.ok(typeof v==='object'&&v.kind==='list');assert.deepEqual(v.values,expected);}
});
test('P4 NN linked curves retain original binding source and typed style data without publishing private carrier values',async()=>{
 const {teachingNetwork}=await import('../../src/network/presets.ts'),{bindingSource}=await import('../../src/network/bindings.ts'),model=teachingNetwork(),binding={networkId:model.id,neuronId:model.layers.at(-1)!.neurons[0].id,quantity:'a' as const},row={id:'linked',source:bindingSource(binding),presentation:{curveColor:'rgb(0,120,255)',curveWidth:'a+1',curveLabel:'a=${a}',curveLabelVisible:'a>0'}};
 const snapshot={rows:[{id:'a',source:'a=2'},row],network:{model,bindings:[{rowId:'linked',binding}]},plot:{automatic:true as const,curves:[],viewport}};assert.ok(isComputeSnapshot(snapshot));const result=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(result?.result.ok&&isComputeResponse(wire(result)),JSON.stringify(result));
 const linked=result.result.value.rows.find(r=>r.id==='linked')!;assert.equal(linked.source,row.source);assert.ok(linked.result.ok&&linked.result.value.kind==='function');assert.equal(val(linked,'curveWidth'),3);assert.equal(val(linked,'curveLabel'),'a=2');assert.equal(result.result.value.rows.length,2);
 const view=presentationResolver({...createMathItem(row.source,'linked'),binding,presentation:row.presentation},linked).resolve();assert.equal(view.style.color,'#0078ff');assert.equal(view.curveLabel.text,'a=2');
 const missing=await createSnapshotEvaluator()({...snapshot,network:{...snapshot.network,model:undefined}},()=>false);assert.ok(missing?.result.ok&&isComputeResponse(wire(missing)));assert.equal(missing.result.value.rows.find(r=>r.id==='linked')?.result.ok,false);
});
