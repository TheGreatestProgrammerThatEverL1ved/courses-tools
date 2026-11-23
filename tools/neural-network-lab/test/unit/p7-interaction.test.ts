import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDocumentStore, createMathItem, defaultViewport, requireMathItem } from '../../src/state/index.ts';
import { planAction } from '../../src/interaction/actions.ts';
import { copyInteraction, emptyInteraction } from '../../src/interaction/model.ts';
import type { Action, InteractionSettings } from '../../src/interaction/model.ts';
import { animationStep } from '../../src/interaction/slider-animation.ts';
import { createPlayback } from '../../src/interaction/playback.ts';
import { createTonePlayer } from '../../src/interaction/audio.ts';
import { createFileController } from '../../src/persistence/controller.ts';
import type { PersistenceClient } from '../../src/persistence/client.ts';
import type { EvaluatedRow } from '../../src/calculator/dependencies.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { defaultCurveStyle, defaultPointStyle } from '../../src/plot/styles.ts';
import { defaultCurveLabel } from '../../src/plot/curve-label.ts';
import { defaultPointLabel } from '../../src/plot/point-label.ts';
import { scalarLiteral } from '../../src/calculator/scalar-literal.ts';
import { boundResourceHistory, emptyHistory, recordChange, stepHistory } from '../../src/state/history.ts';
import { assertPlacedPixelBudget } from '../../src/resources/store.ts';
import type { ResourceAsset } from '../../src/resources/store.ts';

const settings={min:0,max:3,step:1};
const action:Action={id:'step',label:'Крок',assignments:[{targetId:'b',operation:'add',operand:{value:1}}]};
const interaction:InteractionSettings={...emptyInteraction,actions:[action],ticker:{actionId:'step',intervalMs:100},
  animations:[{itemId:'a',mode:'once',stepsPerSecond:10}],tone:{waveform:'sine',frequency:440,duration:.5,volume:.2}};
const storeFixture=()=>createDocumentStore({entities:[],viewport:defaultViewport,items:[
  {...createMathItem('a=0','a'),sliderBounds:{min:'0',max:'m',step:'1'}},createMathItem('b=0','b'),createMathItem('m=3','m'),createMathItem('c=a+1','c')],interaction});
function frame(store:ReturnType<typeof storeFixture>):PlotDisplay{
  const {document,versions}=store.getSnapshot();
  const rows:EvaluatedRow[]=document.items.filter(item=>item.kind==='math').map(item=>({
    id:item.id,source:item.source,kind:'variable',parameters:[],dependencies:item.id==='c'?['a']:[],
    result:{ok:true,value:{kind:'scalar',value:scalarLiteral(item.source)?.value??1}},
    ...(item.sliderBounds?{sliderBounds:item.sliderBounds,sliderResult:{ok:true as const,value:settings},sliderDependencies:['m']}:{}),
  }));
  return {phase:'ready',message:'',visible:true,style:defaultCurveStyle,pointStyle:defaultPointStyle,
    curveLabel:defaultCurveLabel,pointLabel:defaultPointLabel,calculationVersions:versions,calculation:{ok:true,value:{rows,symbols:[]}}};
}
const value=(store:ReturnType<typeof storeFixture>,id:string)=>{
  const item=store.getSnapshot().document.items.find(i=>i.id===id);
  return item?.kind==='math'?scalarLiteral(item.source)?.value:undefined;
};
function manualClock(){
  let now=0,next=0;
  const pending=new Map<number,{due:number;cb:()=>void}>();
  return {clock:{now:()=>now,set(cb:()=>void,delay:number){const id=++next;pending.set(id,{due:now+delay,cb});return id;},clear(id:number){pending.delete(id);}},
    pending,
    advance(ms:number){now+=ms;for(const [id,timer] of [...pending])if(timer.due<=now){pending.delete(id);timer.cb();}}};
}

test('P7 action plans one pre-frame transaction and rejects invalid target, duplicate write, cycles and moving bounds',()=>{
  const store=storeFixture(),state=frame(store),result=state.calculation!;
  assert.ok(result.ok);
  const rows=new Map(result.value.rows.map(row=>[row.id,row])),before=store.getSnapshot(),version=before.versions.mathRevision;
  const plan=(assignments:Action['assignments'])=>planAction({...action,assignments},store.getSnapshot().document,rows);
  const set=(targetId:string,operand:Action['assignments'][number]['operand'])=>({targetId,operation:'set' as const,operand});
  assert.throws(()=>plan([set('b',{value:1}),set('deleted',{value:2})]),/Ціль/);
  assert.throws(()=>plan([set('b',{value:1}),set('b',{value:2})]),/повторену/);
  assert.throws(()=>plan([set('a',{itemId:'b'}),set('b',{itemId:'c'})]),/Цикл/);
  assert.throws(()=>plan([set('a',{value:1}),set('m',{value:2})]),/межі/);
  assert.throws(()=>plan([set('a',{value:4})]),/поза межами/);
  assert.equal(store.getSnapshot(),before);
  const commands=plan([set('a',{value:2}),set('b',{itemId:'c'})]);
  assert.equal(commands[1].value,1,'operand is the pre-action c, not a newly recomputed value');
  store.dispatch({type:'set-item-values',updates:commands});
  assert.deepEqual([value(store,'a'),value(store,'b')],[2,1]);
  assert.equal(store.getSnapshot().versions.mathRevision,version+1);
  assert.equal(store.getSnapshot().history.undoDepth,1);
  store.undo();assert.deepEqual([value(store,'a'),value(store,'b')],[0,0]);
  store.redo();assert.deepEqual([value(store,'a'),value(store,'b')],[2,1]);
});

test('P7 settings guard is inert and animation traversal has explicit end, restart and reverse',()=>{
  let called=false;
  assert.throws(()=>copyInteraction({...interaction,get tone(){called=true;return interaction.tone;}}),/дані/);
  assert.equal(called,false);
  assert.throws(()=>copyInteraction({...interaction,playing:true}),/поля/);
  assert.throws(()=>copyInteraction({...interaction,ticker:{...interaction.ticker,intervalMs:1}}),/інтервал/);
  assert.throws(()=>copyInteraction({...interaction,tone:{...interaction.tone,volume:2}}),/гучність/);
  assert.deepEqual(animationStep(3,settings,'loop',1),{value:0,direction:1,finished:false});
  assert.deepEqual(animationStep(3,settings,'bounce',1),{value:2,direction:-1,finished:false});
  assert.deepEqual(animationStep(0,settings,'bounce',-1),{value:1,direction:1,finished:false});
  assert.deepEqual(animationStep(2,settings,'once',1),{value:3,direction:1,finished:true});
  assert.deepEqual(animationStep(8,settings,'bounce',1),{value:3,direction:1,finished:false});
  assert.throws(()=>animationStep(1e20,{min:0,max:2e20,step:1},'loop',1),/не змінює/);
});

test('P7 single timer applies no backlog against stale publications; pause, undo and import invalidate delivered closures',async()=>{
  const store=storeFixture(),clock=manualClock();let accepted=frame(store),traces=0;
  const player=createPlayback(store,()=>accepted,clock.clock,{play:async()=>true,update(){},stop(){traces++;},dispose(){}});
  player.toggleTicker();player.toggleSlider('a');assert.equal(clock.pending.size,1);
  clock.advance(10000);
  assert.deepEqual([value(store,'a'),value(store,'b')],[1,1]);
  assert.equal(store.getSnapshot().history.undoDepth,1);
  clock.advance(10000);clock.advance(10000);
  assert.deepEqual([value(store,'a'),value(store,'b')],[1,1]);
  assert.equal(clock.pending.size,1);
  accepted=frame(store);clock.advance(50);
  assert.deepEqual([value(store,'a'),value(store,'b')],[2,2]);
  assert.equal(store.getSnapshot().history.undoDepth,1,'adjacent automatic updates coalesce');
  const late=[...clock.pending.values()][0].cb;
  player.pauseAll();accepted=frame(store);player.toggleTicker();late();
  assert.equal(clock.pending.size,1);assert.equal(value(store,'b'),2);
  store.undo();assert.equal(clock.pending.size,0);assert.deepEqual([value(store,'a'),value(store,'b')],[0,0]);
  store.redo();assert.deepEqual([value(store,'a'),value(store,'b')],[2,2]);
  accepted=frame(store);player.toggleTicker();const beforeImport=[...clock.pending.values()][0].cb;
  let release!:(work:Parameters<typeof store.replaceWork>[0])=>void;
  const client={prepare:()=>new Promise(resolve=>{release=resolve;}),cancel(){},dispose(){}} as unknown as PersistenceClient;
  const files=createFileController(store,client,()=>{});
  const opened=files.open(new Blob(['pending']));
  assert.equal(clock.pending.size,0);beforeImport();player.toggleTicker();await player.toggleTone();
  assert.equal(player.getSnapshot().ticker,false);assert.equal(player.getSnapshot().tone,false);
  const previous=store.getSnapshot();
  store.replaceDocument({entities:[],viewport:defaultViewport,items:[createMathItem('z=7','z')]});
  release({document:previous.document,workspace:previous.workspace,work:previous.work,resources:previous.resources});
  await opened;
  assert.equal(files.getSnapshot().phase,'error');
  assert.equal(value(store,'z'),7);assert.equal(clock.pending.size,0);
  assert.ok(traces>=3);
  files.dispose();player.dispose();late();assert.equal(clock.pending.size,0);
});

test('P7 pending AudioContext resume cannot schedule a stopped or disposed voice',async()=>{
  let resume!:()=>void,closeCount=0,nodeCount=0;
  const context={state:'running',resume:()=>new Promise<void>(resolve=>{resume=resolve;}),close:async()=>{closeCount++;},
    createOscillator(){nodeCount++;throw Error('stale audio work');}} as unknown as AudioContext;
  const player=createTonePlayer(()=>context);
  const first=player.play(interaction.tone!,()=>assert.fail('stale tone ended'));
  player.stop();resume();assert.equal(await first,false);
  const second=player.play(interaction.tone!,()=>assert.fail('disposed tone ended'));
  player.dispose();resume();assert.equal(await second,false);
  assert.equal(closeCount,2);assert.equal(nodeCount,0);
});

test('P7 playback Undo and Redo retain later MathLive edits of the same target',()=>{
  const store=storeFixture();
  const update={type:'set-item-value' as const,id:'a',value:2},group={};
  store.dispatchPlayback([update],group);
  store.setItemSource('a','a=x+6');
  assert.ok(store.undo());assert.equal(requireMathItem(store.getSnapshot().document,'a').source,'a=x+6');
  const second=storeFixture();
  second.dispatchPlayback([update],group);
  assert.ok(second.undo());
  second.setItemSource('a','a=x+6');
  assert.ok(second.redo());assert.equal(requireMathItem(second.getSnapshot().document,'a').source,'a=x+6');
});

test('P7 ticker and animation both advance across interleaved 75ms accepted frames with conflicting bounds',()=>{
  const store=storeFixture(),clock=manualClock();
  store.dispatch({type:'set-interaction',settings:{...interaction,actions:[{...action,assignments:[{targetId:'m',operation:'multiply',operand:{value:-1}}]}]}});
  let accepted=frame(store);
  const player=createPlayback(store,()=>accepted,clock.clock,{play:async()=>true,update(){},stop(){},dispose(){}});
  player.toggleTicker();player.toggleSlider('a');
  clock.advance(100);assert.deepEqual([value(store,'a'),value(store,'m')],[0,-3]);
  clock.advance(50);assert.deepEqual([value(store,'a'),value(store,'m')],[0,-3]);
  clock.advance(25);accepted=frame(store);
  clock.advance(25);assert.deepEqual([value(store,'a'),value(store,'m')],[1,-3]);
  clock.advance(50);assert.deepEqual([value(store,'a'),value(store,'m')],[1,-3]);
  clock.advance(25);accepted=frame(store);
  clock.advance(25);assert.deepEqual([value(store,'a'),value(store,'m')],[1,3]);
  assert.equal(clock.pending.size,1);
  assert.equal(store.getSnapshot().history.undoDepth,2);
  player.dispose();
});

test('P7 reentrant pause at the Tone status notification cannot create an audio voice',async()=>{
  const store=storeFixture();let starts=0;
  const player=createPlayback(store,()=>frame(store),manualClock().clock,{play:async()=>{starts++;return true;},update(){},stop(){},dispose(){}});
  player.subscribe(()=>{if(player.getSnapshot().tone)player.pauseAll();});
  await player.toggleTone();assert.equal(starts,0);assert.equal(player.getSnapshot().tone,false);
  player.dispose();
});

test('P7 shared current/Undo/Redo compressed budget and unique placed pixel budget',()=>{
  const asset=(id:string):ResourceAsset=>({id,mediaType:'image/png',blob:new Blob([id],{type:'image/png'}),byteLength:id.length,width:3,height:2,sha256:'0'.repeat(64)});
  const [a,b,c]=['aaa','bbb','ccc'].map(asset);
  const image=(id:string,resourceId:string)=>({id,resourceId,x:0,y:0,width:1,height:1,rotation:0,opacity:1});
  assert.doesNotThrow(()=>assertPlacedPixelBudget([image('a',a.id),image('a2',a.id)],[a,b],6));
  assert.throws(()=>assertPlacedPixelBudget([image('a',a.id),image('b',b.id)],[a,b],11),/бюджет/);
  const document=storeFixture().getSnapshot().document;
  const additions=recordChange(recordChange(recordChange(emptyHistory(),document,[a]),document,[b]),document,[]);
  const bounded=boundResourceHistory(additions,[c],6);
  assert.equal(bounded.past.length,2);
  const undone=stepHistory(bounded,document,[c],'undo')!;
  const reachable=new Set([...undone.resources,...undone.history.past.flatMap(e=>e.resources),...undone.history.future.flatMap(e=>e.resources)]);
  assert.deepEqual([...reachable].map(a=>a.id).sort(),['bbb','ccc']);
  assert.equal([...reachable].reduce((bytes,a)=>bytes+a.byteLength,0),6);
});

test('P7 library savepoint only marks its captured snapshot clean and never crosses epochs',async()=>{
  const store=storeFixture(),fileController=createFileController(store,undefined,()=>{});
  const savingClient={export:async()=>new Blob(['validated'],{type:'application/json'})} as unknown as PersistenceClient;
  store.setItemSource('a','a=1');
  let persisted!:()=>void,received!:()=>void;
  const capture=new Promise<void>(resolve=>{received=resolve;});
  const saving=fileController.saveToLibrary(async()=>{
    received();await new Promise<void>(resolve=>{persisted=resolve;});
  },savingClient);
  await capture;
  store.setItemSource('a','a=2');persisted();await saving;
  assert.equal(fileController.getSnapshot().dirty,true);
  const before=store.getSnapshot();
  await assert.rejects(fileController.saveToLibrary(async()=>{throw Error('storage declined');},savingClient),/declined/);
  assert.equal(fileController.getSnapshot().dirty,true);assert.equal(store.getSnapshot(),before);
  fileController.dispose();
});
