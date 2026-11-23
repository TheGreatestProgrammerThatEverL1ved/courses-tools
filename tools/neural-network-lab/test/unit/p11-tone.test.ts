import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { EvaluatedRow } from '../../src/calculator/dependencies.ts';
import { createTonePlayer, scheduleTone } from '../../src/interaction/audio.ts';
import { holdWorkPlayback } from '../../src/interaction/boundary.ts';
import { copyTone, defaultTone, emptyInteraction } from '../../src/interaction/model.ts';
import { createPlayback } from '../../src/interaction/playback.ts';
import { copyPreparedWork } from '../../src/persistence/copy-work.ts';
import { exportPortable, readPortable } from '../../src/persistence/serialize.ts';
import { validateStructure } from '../../src/persistence/validate.ts';
import { defaultCurveLabel } from '../../src/plot/curve-label.ts';
import { defaultPointLabel } from '../../src/plot/point-label.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { defaultCurveStyle, defaultPointStyle } from '../../src/plot/styles.ts';
import { createDocumentStore, createMathItem, defaultViewport } from '../../src/state/index.ts';

const tone={...defaultTone,frequencyItemId:'f',volumeItemId:'g'};
const makeStore=()=>createDocumentStore({entities:[],viewport:defaultViewport,
  items:[createMathItem('f=440','f'),createMathItem('g=0.2','g')],
  interaction:{...emptyInteraction,tone}});
type Store=ReturnType<typeof makeStore>;
function frame(store:Store,values:Readonly<Record<string,number|'point'>>):PlotDisplay{
  const {document,versions}=store.getSnapshot();
  const rows=document.items.flatMap<EvaluatedRow>(item=>{
    if(item.kind!=='math'||!Object.hasOwn(values,item.id))return [];
    const value=values[item.id];
    return [{id:item.id,source:item.source,kind:'variable',parameters:[],dependencies:[],
      result:{ok:true,value:value==='point'?{kind:'point',coordinates:[440,660]}:{kind:'scalar',value}}}];
  });
  return {phase:'ready',message:'',visible:true,style:defaultCurveStyle,pointStyle:defaultPointStyle,
    curveLabel:defaultCurveLabel,pointLabel:defaultPointLabel,calculationVersions:versions,calculation:{ok:true,value:{rows,symbols:[]}}};
}
function audioContext(){
  const calls:(string|number|undefined)[][]=[];
  const param=(label:string)=>({
    setValueAtTime(value:number,time:number){calls.push([label,'set',value,time]);},
    linearRampToValueAtTime(value:number,time:number){calls.push([label,'ramp',value,time]);},
  });
  let gains=0,release=()=>{};
  const oscillator={frequency:param('frequency'),onended:null as (()=>void)|null,
    connect(){},disconnect(){calls.push(['disconnect','oscillator']);},
    start(time:number){calls.push(['start',time]);},stop(time?:number){calls.push(['stop',time]);}};
  const context={
    currentTime:2,destination:{},state:'running',
    resume:()=>new Promise<void>(resolve=>{release=resolve;}),
    async close(){calls.push(['close']);},
    createOscillator(){calls.push(['create oscillator']);return oscillator;},
    createGain(){const label=++gains===1?'envelope':'level';return {gain:param(label),connect(){},disconnect(){calls.push(['disconnect',label]);}};},
  };
  return {context,calls,oscillator,release:()=>release(),audio:createTonePlayer(()=>context as unknown as AudioContext)};
}
const clock={now:()=>0,set:()=>1,clear:()=>{}};

test('P11 Tone keeps one timed voice, independent AudioParams and the original attack/release',()=>{
  const {context,calls}=audioContext();
  const voice=scheduleTone(context as unknown as AudioContext,{...defaultTone,volume:.2},2,true);
  assert.deepEqual(calls,[
    ['create oscillator'],['frequency','set',440,2],['envelope','set',0,2],['envelope','ramp',1,2.005],
    ['envelope','set',1,2.495],['envelope','ramp',0,2.5],['level','set',.2,2],['start',2],['stop',2.5],
  ]);
  context.currentTime=2.1;voice.update(660,.2);
  context.currentTime=2.2;voice.update(660,0);voice.update(660,0);
  assert.throws(()=>voice.update(880,NaN),/гучність/);
  assert.throws(()=>voice.update(Infinity,.1),/частота/);
  context.currentTime=2.5;voice.update(880,1);
  assert.deepEqual(calls.slice(9),[['frequency','set',660,2.1],['level','set',0,2.2]]);
  voice.stop();voice.update(990,1);assert.deepEqual(calls.slice(11),[
    ['stop',undefined],['disconnect','oscillator'],['disconnect','envelope'],['disconnect','level'],
  ]);
  assert.throws(()=>scheduleTone(context as unknown as AudioContext,tone),/обчислені/);
});

test('P11 Tone gates drafts and stale publications; invalid, missing, history, stop and epoch never restart it',async()=>{
  const store=makeStore(),{context,calls,audio,release,oscillator}=audioContext();
  const initial=frame(store,{f:440,g:.2});let display=initial;
  const player=createPlayback(store,()=>display,clock,audio);
  const show=(value:PlotDisplay)=>{display=value;player.refreshTone();};
  const count=(name:string)=>calls.filter(([key])=>key===name).length;
  assert.equal(count('create oscillator'),0);
  const starting=player.toggleTone();
  store.beginTransaction(['f']);
  store.updateTransaction({type:'set-item-value',id:'f',value:550});
  show(frame(store,{f:550,g:.2}));assert.equal(count('frequency'),0);
  store.cancelTransaction();
  store.dispatch({type:'set-item-value',id:'f',value:660});
  show(initial);assert.equal(count('frequency'),0);
  show(frame(store,{f:660,g:.2}));release();await starting;
  assert.deepEqual(calls.filter(([key])=>key==='frequency'),[['frequency','set',660,2]],'resume rechecks the latest accepted values');
  const ended=oscillator.onended!;
  context.currentTime=2.1;
  store.dispatch({type:'set-item-value',id:'g',value:0});
  const muted=frame(store,{f:660,g:0});
  show({...muted,phase:'waiting'});show({...muted,analysisPhase:'waiting'});
  assert.equal(count('level'),1);
  show(muted);assert.deepEqual(calls.filter(([key])=>key==='level'),[['level','set',.2,2],['level','set',0,2.1]]);
  store.setItemSource('f','f=10');show(muted);assert.equal(player.getSnapshot().tone,true);
  show(frame(store,{f:10,g:0}));assert.match(player.getSnapshot().errors.tone,/частота/);
  assert.equal(count('frequency'),1);assert.equal(player.getSnapshot().tone,false);
  store.setItemSource('f','f=440');show(frame(store,{f:440,g:0}));
  ended();assert.equal(count('create oscillator'),1);
  const pending=player.toggleTone();
  const old=display;
  const releaseHold=holdWorkPlayback(store);
  release();await pending;
  await player.toggleTone();assert.match(player.getSnapshot().errors.tone,/відкриття/);
  const snapshot=store.getSnapshot();
  store.replaceWork({document:snapshot.document,work:snapshot.work,workspace:snapshot.workspace,resources:snapshot.resources});
  releaseHold();show(old);
  await player.toggleTone();assert.match(player.getSnapshot().errors.tone,/актуального/);
  show(frame(store,{f:440,g:0}));assert.equal(count('create oscillator'),1);
  const second=player.toggleTone();release();await second;
  store.setItemSource('f','(440,660)');show(frame(store,{f:'point',g:0}));
  assert.match(player.getSnapshot().errors.tone,/скінченним числом/);
  store.setItemSource('f','f=440');
  show(frame(store,{f:440,g:0}));
  const third=player.toggleTone();release();await third;
  store.dispatch({type:'delete-item',id:'f'});
  assert.match(player.getSnapshot().errors.tone,/відсутній/);
  store.undo();show(frame(store,{f:440,g:0}));assert.equal(player.getSnapshot().tone,false);
  store.redo();assert.equal(player.getSnapshot().tone,false);
  assert.equal(count('create oscillator'),3);
  player.dispose();
});

test('P11 Tone fields are inert data; binding capability and copy preserve live and dangling row identities',async t=>{
  let accessed=false;
  assert.throws(()=>copyTone({...tone,get frequencyItemId(){accessed=true;return 'f';}}),/дані/);
  assert.equal(accessed,false);
  for(const bad of [null,false,'',' '.repeat(6),'x'.repeat(129),{row:'f'},undefined]){
    assert.throws(()=>copyTone({...tone,volumeItemId:bad}),/ідентифікатор/);
  }
  const store=makeStore();
  store.dispatch({type:'set-interaction',settings:{...emptyInteraction,tone:{...tone,volumeItemId:'A'}}});
  const s=store.getSnapshot();
  const blob=await exportPortable({...s,selection:s.session}),file=JSON.parse(await blob.text());
  const capability='calculator.tone-binding.v1';
  assert.equal(file.schemaVersion,1);assert.ok(file.requiredCapabilities.includes(capability));
  assert.throws(()=>validateStructure({...file,requiredCapabilities:file.requiredCapabilities.filter((c:string)=>c!==capability)}),/calculator\.tone-binding\.v1/);
  const forbidden=structuredClone(file);forbidden.document.interaction.volumeItemId='g';
  assert.throws(()=>validateStructure(forbidden),/поля/);
  const opened=await readPortable(blob);
  assert.deepEqual(opened.document.interaction?.tone,{...tone,volumeItemId:'A'});
  assert.deepEqual(JSON.parse(await (await exportPortable(opened)).text()),file);
  let candidate=0;
  t.mock.method(globalThis.crypto,'getRandomValues',(bytes:Uint16Array)=>bytes.fill(candidate++));
  const copy=copyPreparedWork(opened,'Копія тону'),copied=copy.document.interaction!.tone!;
  assert.equal(copied.frequencyItemId,'B','the first candidate A was reserved even though the source is missing');
  assert.equal(copied.frequencyItemId,copy.document.items[0].id);
  assert.notEqual(copied.volumeItemId,'A');assert.ok(!copy.document.items.some(item=>item.id===copied.volumeItemId));
  assert.deepEqual((await readPortable(await exportPortable(copy))).document.interaction?.tone,copied);
});

test('P11 Tone leaves the base canonical V1 golden and P7 fixed Tone export bytes unchanged',async()=>{
  // The committed input fixtures are noncanonical; these are the exact
  // import/re-export bytes from the unchanged f426c699 serializer.
  for(const [fixture,sha] of [
    ['v1-golden','4efe8d9f2efb505f8ea0cbb01d4f4cffc1e85d7e6f5bbb8dbd44e8c54d39606a'],
    ['c2-interactive','4e243f410ceb3a0205898553f7b78c817e461813fb6568d3d458fe200fd74d09'],
  ]){
    const input=await readFile(new URL(`../fixtures/persistence/${fixture}.nnlab.json`,import.meta.url));
    const decode=async()=>({width:2,height:2,close(){}});
    const work=await readPortable(new Blob([Uint8Array.from(input)]),()=>false,decode);
    const bytes=await (await exportPortable(work,()=>false,decode)).bytes();
    assert.equal(createHash('sha256').update(bytes).digest('hex'),sha,fixture);
  }
});
