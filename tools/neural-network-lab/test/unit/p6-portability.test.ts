import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocumentStore} from '../../src/state/store.ts';
import {createMathItem,createTextItem,requireMathItem} from '../../src/state/items.ts';
import {createEmptyDocument} from '../../src/state/document.ts';
import {copyTable,createTable,tableSourceLength} from '../../src/calculator/tables/model.ts';
import type {TableItem} from '../../src/calculator/tables/model.ts';
import {appendTableRow,removeTableRow} from '../../src/calculator/tables/edit.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {DOCUMENT_LIMITS} from '../../src/calculator/limits.ts';
import {REAL_LIMITS} from '../../src/math/contract.ts';
import {randomSamplesLength} from '../../src/math/analysis/random-state.ts';
import type {RandomSamples} from '../../src/math/analysis/random-state.ts';
import {exportPortable,portableState,preparePortable,readPortable} from '../../src/persistence/serialize.ts';
import {validateStructure} from '../../src/persistence/validate.ts';
import type {PortableWork} from '../../src/persistence/schema.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';

const statistics='calculator.statistics.v1',random='calculator.random-samples.v1',extended='calculator.extended-real.v1';
const storeWith=(...items:ReturnType<typeof createEmptyDocument>['items'])=>createDocumentStore({...createEmptyDocument(),items});
const capture=(store:ReturnType<typeof createDocumentStore>)=>{
 const {document,workspace,session:selection,work,resources}=store.getSnapshot();
 return {document,workspace,selection,work,resources};
};
const withMarkers=(data:PortableWork,markers:readonly string[])=>({...data,requiredCapabilities:markers});
const without=<T extends {readonly requiredCapabilities:readonly string[]}>(data:T,...markers:string[])=>
 ({...data,requiredCapabilities:data.requiredCapabilities.filter(c=>!markers.includes(c))});
const file=(data:unknown)=>new Blob([JSON.stringify(data)],{type:'application/json'});
const primary=(store:ReturnType<typeof createDocumentStore>)=>requireMathItem(store.getSnapshot().document,'sample');
const tableFrom=(store:ReturnType<typeof createDocumentStore>,id:string)=>{
 const table=store.getSnapshot().document.items.find(i=>i.id===id);
 assert.ok(table?.kind==='table');return table;
};
// Portable metadata fixtures, not claims about a particular runtime AST path.
const samples:RandomSamples=[
  {site:'',recipe:'["random",2]',scalar:false,values:[0.25,0.875]},
  {site:'/1',recipe:'["samplerandom","point-list"]',scalar:true,values:[{kind:'point',coordinates:[-3,2]}]},
  {site:'/2',recipe:'["samplerandom","color-list",1]',scalar:false,values:[{kind:'color',rgb:[0.25,0.5,1]}]},
];

test('math realization is detached, revisioned, undoable and compatible with live drafts',()=>{
 const store=storeWith(createMathItem('A=random(2)','sample'));
 const revision=()=>store.getSnapshot().versions.mathRevision;
  const before=revision(),caller=[{site:'',recipe:'["random",2]',scalar:false,values:[-0,0.875]}];
 assert.ok(store.dispatch({type:'set-random-samples',id:'sample',samples:caller}));
 assert.equal(revision(),before+1);
 assert.notEqual(primary(store).randomSamples,caller);
 caller[0].values[1]=0.5;
 assert.deepEqual(primary(store).randomSamples?.[0].values,[0,0.875]);
 assert.ok(Object.isFrozen(primary(store).randomSamples?.[0].values));
 const realized=primary(store).randomSamples!;
 assert.equal(store.dispatch({type:'set-random-samples',id:'sample',samples:realized}),false);
 assert.equal(store.getSnapshot().history.undoDepth,1);
 store.setItemSource('sample','A=random(3)');
 store.dispatch({type:'set-expression-visible',id:'sample',visible:false});
 const afterEdit=revision();
 assert.deepEqual(primary(store).randomSamples,realized);
 assert.ok(store.undo());assert.equal(revision(),afterEdit);
 assert.ok(store.undo());assert.equal(revision(),afterEdit+1);
 assert.equal(primary(store).source,'A=random(3)');
 assert.equal(primary(store).randomSamples,undefined);
 assert.ok(store.redo());assert.equal(revision(),afterEdit+2);
 assert.deepEqual(primary(store).randomSamples,realized);
 assert.deepEqual(calculatorRows(store.getSnapshot().document.items)[0].randomSamples,realized);
 assert.ok(store.dispatch({type:'set-random-samples',id:'sample',samples:[]}));
 assert.equal(primary(store).randomSamples,undefined);
 assert.ok(store.undo());assert.deepEqual(primary(store).randomSamples,realized);
});

test('table realization addresses formula, cell and plot owners and prunes only retired owners',async()=>{
 const table=createTable(['X_1','Y_1'],2),[x,y]=table.columns;
 const original=copyTable({...table,columns:[x,{...y,formula:'random(2)',presentation:{pointSize:'random()'}}]});
 const store=storeWith(original),cell=x.cells[0].id,remaining=x.cells[1].id;
 const owners=[cell,remaining,y.id,y.plotId];
 for(const id of owners)assert.ok(store.dispatch({type:'set-random-samples',id,samples}));
 assert.equal(store.getSnapshot().versions.mathRevision,owners.length);
 const old=tableFrom(store,table.id);
 const outcomes=(t:TableItem)=>new Map(t.randomSamples?.map(entry=>[entry.rowId,entry.samples]));
 assert.equal(outcomes(old).size,owners.length);
 for(const id of owners)assert.deepEqual(calculatorRows([old]).find(r=>r.id===id)?.randomSamples,samples);
 const afterAdd=appendTableRow(old);
 assert.deepEqual(outcomes(afterAdd),outcomes(old));
 const hidden=copyTable({...old,columns:[{...x,formula:'[1,2]'},old.columns[1]]});
 assert.equal(calculatorRows([hidden]).some(r=>r.id===cell),false);
 assert.deepEqual(outcomes(hidden),outcomes(old));
 assert.ok(store.dispatch({type:'set-table',table:removeTableRow(old,table.rowIds[0])}));
 assert.equal(outcomes(tableFrom(store,table.id)).has(cell),false);
 for(const id of owners.slice(1))assert.deepEqual(outcomes(tableFrom(store,table.id)).get(id),samples);
 assert.ok(store.undo());assert.deepEqual(outcomes(tableFrom(store,table.id)),outcomes(old));
 assert.ok(store.redo());assert.equal(outcomes(tableFrom(store,table.id)).has(cell),false);
 assert.ok(store.undo());
 assert.ok(store.dispatch({type:'duplicate-item',id:table.id}));
 const duplicate=store.getSnapshot().document.items.find(i=>i.id!==table.id);
 assert.ok(duplicate?.kind==='table');
 const [dx,dy]=duplicate.columns;
 for(const id of [dx.cells[0].id,dx.cells[1].id,dy.id,dy.plotId])assert.deepEqual(outcomes(duplicate).get(id),samples);
 for(const id of owners)assert.equal(outcomes(duplicate).has(id),false);
 assert.deepEqual((await readPortable(await exportPortable(capture(store)))).document,capture(store).document);
});

test('defensive registration and the shared source budget cover outcomes on items and tables',()=>{
 const store=storeWith(createMathItem('1','sample')),before=store.getSnapshot();
 const dispatch=(id:string,value:unknown)=>store.dispatch({type:'set-random-samples',id,samples:value as RandomSamples});
 assert.throws(()=>dispatch('',samples));
 assert.throws(()=>dispatch('missing',samples));
 assert.throws(()=>dispatch('sample',[{...samples[0],values:[NaN]}]));
 let invoked=false;
 const bad={...createMathItem('1','bad'),get randomSamples(){invoked=true;return samples;}};
 assert.throws(()=>store.dispatch({type:'add-items',items:[bad]}));
 assert.throws(()=>store.dispatch({type:'set-random-samples',id:'sample',get samples(){invoked=true;return samples;}}));
 assert.equal(invoked,false);
 assert.equal(store.getSnapshot(),before);

 const table=createTable(['X_1','Y_1'],1),rowId=table.columns[0].cells[0].id;
 const realized=copyTable({...table,randomSamples:[{rowId,samples}]});
 const units=randomSamplesLength(samples);
 assert.ok(units>0);assert.equal(tableSourceLength(realized)-tableSourceLength(table),rowId.length+units);
 const fill=(length:number)=>Array.from({length:Math.ceil(length/REAL_LIMITS.maxSourceLength)},(_,i)=>createMathItem('1'.repeat(Math.min(REAL_LIMITS.maxSourceLength,length-i*REAL_LIMITS.maxSourceLength)),`fill-${i}`));
 const math=fill(DOCUMENT_LIMITS.maxTotalSourceLength-units+1);
 assert.throws(()=>storeWith(...math.slice(1),{...math[0],randomSamples:samples}),/ліміт/);
 const tableDoc=storeWith(...fill(DOCUMENT_LIMITS.maxTotalSourceLength-tableSourceLength(table)),table);
 const unchanged=tableDoc.getSnapshot();
 assert.throws(()=>tableDoc.dispatch({type:'set-random-samples',id:rowId,samples}),/ліміт/);
 assert.equal(tableDoc.getSnapshot(),unchanged);
});

test('P6 sample data round-trips exactly through file and replacement, independently of authored statistics',async()=>{
 const store=storeWith(createMathItem('A=random(2)','sample'));
 assert.ok(store.dispatch({type:'set-random-samples',id:'sample',samples}));
 assert.ok(store.dispatch({type:'duplicate-item',id:'sample'}));
  const exported=await exportPortable(capture(store)),text=await exported.text(),data=JSON.parse(text) as PortableWork;
  assert.equal(data.mathSemanticsVersion,2);
 assert.ok(data.requiredCapabilities.includes(statistics));
 assert.ok(data.requiredCapabilities.includes(random));
 assert.ok(data.requiredCapabilities.includes(extended));
 const imported=await readPortable(exported);
 assert.deepEqual(imported.document,capture(store).document);
 const clean=createDocumentStore();
 clean.replaceWork(imported);
 assert.equal(clean.getSnapshot().versions.documentEpoch,1);
 assert.equal(clean.getSnapshot().history.undoDepth,0);
 assert.deepEqual(JSON.parse(await (await exportPortable(capture(clean))).text()),data);
 // A stale outcome is inert data gated by the authored recipe in the runtime.
 const edited=storeWith({...createMathItem('A=1','sample'),randomSamples:samples});
 const saved=portableState(capture(edited),[]);
 assert.ok(saved.requiredCapabilities.includes(random));assert.ok(!saved.requiredCapabilities.includes(statistics));
 assert.throws(()=>validateStructure(without(saved,extended)),/calculator\.extended-real\.v1/);
 assert.deepEqual((await preparePortable(saved)).document,capture(edited).document);
});

test('P6 distinguishes a P5 implicit product from a statistics file with a removed marker',async()=>{
  const store=storeWith(createMathItem('m=2','m'),createMathItem('a=5','a'),createMathItem('n=7','n'),createMathItem('q=mean(2)','legacy'));
  const current=portableState(capture(store),[]);
  assert.equal(current.mathSemanticsVersion,2);
  assert.throws(()=>validateStructure(without(current,statistics)),/calculator\.statistics\.v1/);
  assert.throws(()=>validateStructure({...current,mathSemanticsVersion:1}),/mathSemanticsVersion/);
  const old={...without(current,statistics),mathSemanticsVersion:1};
  const opened=await preparePortable(old);
  assert.equal(requireMathItem(opened.document,'legacy').preStatistics,true);
  const check=async(work:typeof opened)=>{
    const out=await createSnapshotEvaluator()({rows:calculatorRows(work.document.items)},()=>false);
    assert.ok(out?.result.ok);
    const result=out.result.value.rows.find(r=>r.id==='legacy')!.result;
    assert.ok(result.ok&&result.value.kind==='scalar',JSON.stringify(result));
    assert.ok(Math.abs(result.value.value-140*Math.E)<1e-12);
  };
  await check(opened);
  await check(await readPortable(await exportPortable(opened)));
});

test('P6 cannot omit the capability for a TeX command or relabel a realized scalar/list on import',()=>{
  const authored=createMathItem('q=\\mean([1,2])','stat');
  const item={...createMathItem('A=random(2)','sample'),randomSamples:samples};
  const store=storeWith(authored,item);
  const file=portableState(capture(store),[]);
  assert.equal(file.mathSemanticsVersion,2);
  assert.throws(()=>validateStructure(without(file,statistics)),/calculator\.statistics\.v1/);
  for(const patch of [{scalar:true,values:[.42]},{values:[.125,42]},{values:[.125]}]){
    const forged={...item,randomSamples:[{...samples[0],...patch}]};
    assert.throws(()=>validateStructure(JSON.parse(JSON.stringify({...file,document:{...file.document,items:[authored,forged]}}))),/тип|розмір/);
  }
  const distribution={...createMathItem('R=normaldist().random()','R'),randomSamples:[{
    site:'',recipe:'["samplerandom",["normaldist"]]',scalar:true,values:[{kind:'point',coordinates:[1,2]}],
  }]};
  assert.throws(()=>validateStructure(JSON.parse(JSON.stringify({...file,document:{...file.document,items:[distribution]}}))),/тип|розмір/);
});

test('statistics discovery covers authored locations but excludes literal labels and explicit legacy source',()=>{
 const table=createTable(['X_1','Y_1'],1),[x,y]=table.columns;
 const capable=[
  createMathItem('mean([1,2])'),
  createMathItem('mean('), // Invalid drafts still declare the lexical profile.
  {...createMathItem('(t,t)'),parameterBounds:{min:'0',max:'mean([1,2])'}},
  {...createMathItem('a=1'),sliderBounds:{min:'0',max:'3',step:'mean([1,2])'}},
  {...createMathItem('(1,2)'),presentation:{pointLabel:'${mean([1,2])'}},
  copyTable({...table,columns:[{...x,cells:[{...x.cells[0],source:'mean([1,2])'}]},y]}),
  copyTable({...table,columns:[x,{...y,formula:'mean([1,2])'}]}),
  copyTable({...table,columns:[x,{...y,presentation:{pointSize:'mean([1,2])'}}]}),
 ];
 for(const item of capable){
  const data=portableState(capture(storeWith(item)),[]);
  assert.ok(data.requiredCapabilities.includes(statistics),JSON.stringify(item));
  assert.ok(!data.requiredCapabilities.includes(random));
  assert.throws(()=>validateStructure(without(data,statistics)),/calculator\.statistics\.v1/);
  assert.throws(()=>validateStructure(without(data,statistics,extended)),/calculator\.extended-real\.v1/);
 }
 const old=storeWith(createMathItem('a_{mean}=2'),createMathItem('a_{mean}'),
  {...createMathItem('mean(2)'),legacySyntax:true},{...createMathItem('(1,2)'),presentation:{pointLabel:'literal mean([1,2])'}},
  createTextItem('note','mean([1,2]) and random()'));
 const data=portableState(capture(old),[]);
 assert.ok(!data.requiredCapabilities.includes(statistics));assert.ok(!data.requiredCapabilities.includes(random));
 assert.equal(validateStructure(data),data);
});

test('missing/unknown markers and malformed state are rejected before document replacement',async()=>{
 const table=createTable(['X_1','Y_1'],1),rowId=table.columns[0].cells[0].id;
 const store=storeWith({...createMathItem('random(2)','sample'),randomSamples:samples},copyTable({...table,randomSamples:[{rowId,samples}]}));
 const data=JSON.parse(await (await exportPortable(capture(store))).text()) as PortableWork;
 const before=store.getSnapshot();
 const replace=async(candidate:unknown)=>store.replaceWork(await readPortable(file(candidate)));
 await assert.rejects(replace(without(data,random)),/calculator\.random-samples\.v1/);
 await assert.rejects(replace(withMarkers(data,[...data.requiredCapabilities,'calculator.random-samples.v2'])),/capability/);
 await assert.rejects(replace(withMarkers(data,[...data.requiredCapabilities,statistics])),/capability/);
 const change=(index:number,value:unknown)=>({...data,document:{...data.document,items:data.document.items.map((i,j)=>j===index?{...i,randomSamples:value}:i)}});
 const replaceEntry=(entry:unknown)=>change(0,[entry]);
 for(const entry of [
  {...samples[0],seed:99},{...samples[0],scalar:'false'},
  {...samples[0],values:['0.25']},{...samples[0],values:[{kind:'point',coordinates:[1]}]},
  {...samples[0],scalar:true,values:[1,2]},
 ])await assert.rejects(replace(replaceEntry(entry)));
 assert.throws(()=>validateStructure(replaceEntry({...samples[0],values:[Infinity]})),/нескінченне/);
 for(const list of [
  [{rowId:'foreign',samples}],[{rowId:table.rowIds[0],samples}],[{rowId,samples,extra:0}],
  [{rowId,samples},{rowId,samples}],
 ])await assert.rejects(replace(change(1,list)));
 await assert.rejects(replace(without(change(1,[]),random)),/calculator\.random-samples\.v1/);
 assert.equal(store.getSnapshot(),before);
});
