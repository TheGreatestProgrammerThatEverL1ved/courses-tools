import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holdWorkPlayback } from '../../src/interaction/boundary.ts';
import { copyInteraction, emptyInteraction } from '../../src/interaction/model.ts';
import type { Action } from '../../src/interaction/model.ts';
import { createPlayback } from '../../src/interaction/playback.ts';
import { copyPreparedWork } from '../../src/persistence/copy-work.ts';
import { exportPortable, readPortable } from '../../src/persistence/serialize.ts';
import { validateStructure } from '../../src/persistence/validate.ts';
import { defaultCurveLabel } from '../../src/plot/curve-label.ts';
import { defaultPointLabel } from '../../src/plot/point-label.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { defaultCurveStyle, defaultPointStyle } from '../../src/plot/styles.ts';
import { createDocumentStore, createMathItem, defaultViewport, requireMathItem } from '../../src/state/index.ts';

const items=[createMathItem('a=1','slider'),createMathItem('(a,a^2)','point'),createMathItem('y=-5','curve')];
const action=(id:string,kind:'plot'|'image',source:string):Action=>({
  id,label:id,assignments:[{targetId:'slider',operation:'add',operand:{value:1}}],clickSource:{kind,id:source},
});
const plotAction=action('step','plot','point');
const fixture=(actions:readonly Action[]=[plotAction])=>createDocumentStore({
  entities:[],viewport:defaultViewport,items,interaction:{...emptyInteraction,actions},
});
const capture=(store:ReturnType<typeof fixture>)=>{
  const {document,session:selection,workspace,work,resources}=store.getSnapshot();
  return {document,selection,workspace,work,resources};
};
const source=(store:ReturnType<typeof fixture>)=>requireMathItem(store.getSnapshot().document,'slider').source;
const cap='plot.click-actions.v1';

test('P11 click binding is inert, unique per object; stable missing IDs survive deletion, Undo and portable load',async()=>{
  let read=false;
  assert.throws(()=>copyInteraction({...emptyInteraction,actions:[{...plotAction,clickSource:{kind:'plot',get id(){read=true;return 'point';}}}]}));
  assert.equal(read,false);
  assert.throws(()=>fixture([plotAction,action('other','plot','point')]),/Повторений/);
  assert.throws(()=>copyInteraction({...emptyInteraction,actions:[{...plotAction,clickSource:{...plotAction.clickSource,script:'x'}}]}));
  const base=fixture(),settings=()=>base.getSnapshot().document.interaction!;
  base.dispatch({type:'delete-item',id:'point'});
  assert.deepEqual(settings().actions[0].clickSource,plotAction.clickSource);
  assert.deepEqual((await readPortable(await exportPortable(capture(base)))).document.interaction,settings());
  base.undo();
  assert.equal(requireMathItem(base.getSnapshot().document,'point').source,'(a,a^2)');
  assert.deepEqual(settings().actions[0].clickSource,plotAction.clickSource);
  base.dispatch({type:'set-interaction',settings:{...settings(),actions:[]}});
  base.undo();
  assert.deepEqual(settings().actions,[plotAction]);
});

test('P11 JSON capability gates click data; independent copy remaps Action and live and dangling source IDs',async()=>{
  const store=fixture([plotAction,action('curve-action','plot','curve'),action('missing','image','deleted')]);
  const work=capture(store),file=await exportPortable(work),json=JSON.parse(await file.text());
  assert.ok(json.requiredCapabilities.includes(cap));
  const without=structuredClone(json);
  without.requiredCapabilities=without.requiredCapabilities.filter((c:string)=>c!==cap);
  assert.throws(()=>validateStructure(without),/plot\.click-actions\.v1/);
  for(const wrong of [{kind:'image',id:'point'},{kind:'plot',id:'step'}]){
    const bad=structuredClone(json);bad.document.interaction.actions[0].clickSource=wrong;
    assert.throws(()=>validateStructure(bad),/не відповідає типу/);
  }
  const legacy=await exportPortable(capture(fixture([{id:'manual',label:'Manual',assignments:plotAction.assignments}])));
  assert.equal(JSON.parse(await legacy.text()).requiredCapabilities.includes(cap),false);
  const reopened=await readPortable(file);
  assert.deepEqual(reopened.document.interaction,work.document.interaction);
  const opened=await readPortable(await exportPortable(copyPreparedWork(reopened,'Незалежна копія')));
  const [point,curve,missing]=opened.document.interaction!.actions;
  assert.ok(opened.document.interaction!.actions.every(a=>!work.document.interaction!.actions.some(old=>old.id===a.id)));
  assert.deepEqual([point.clickSource,curve.clickSource],[
    {kind:'plot',id:opened.document.items[1].id},{kind:'plot',id:opened.document.items[2].id},
  ]);
  assert.equal(point.assignments[0].targetId,opened.document.items[0].id);
  assert.notEqual(point.clickSource!.id,'point');
  assert.notEqual(missing.clickSource!.id,'deleted');
  assert.equal(opened.document.items.some(i=>i.id===missing.clickSource!.id),false);
});

test('P11 graph Action checks fresh document, publication, hold, visibility and target before one atomic Undo',()=>{
  const store=fixture(),makeDisplay=():PlotDisplay=>{
    const versions=store.getSnapshot().versions,a=Number(source(store).slice(2));
    const style={style:defaultCurveStyle,pointStyle:defaultPointStyle,curveLabel:defaultCurveLabel,pointLabel:defaultPointLabel,phase:'ready' as const,message:'',visible:true};
    return {...style,calculationVersions:versions,plots:[{...style,id:'point',source:'(a,a^2)',point:{kind:'point',coordinates:[a,a*a]}}],
      calculation:{ok:true,value:{symbols:[],rows:[{id:'slider',source:`a=${a}`,kind:'variable',parameters:[],dependencies:[],result:{ok:true,value:{kind:'scalar',value:a}}}]}}};
  };
  let display=makeDisplay();
  const player=createPlayback(store,()=>display,undefined,{play:async()=>true,update(){},stop(){},dispose(){}});
  const request=()=>{
    const {document}=store.getSnapshot(),a=document.interaction!.actions[0];
    return {document,display,actionId:a.id,source:a.clickSource!};
  };
  const before=request();
  const release=holdWorkPlayback(store);player.runFromPlot(before);release();
  store.beginTransaction();player.runFromPlot(before);store.commitTransaction();
  display={...display,analysisPhase:'waiting'};player.runFromPlot(request());
  display=makeDisplay();player.runFromPlot(before);
  player.runFromPlot({...request(),source:{kind:'plot',id:'curve'}});
  display={...display,plots:[]};player.runFromPlot(request());
  assert.equal(store.getSnapshot().history.undoDepth,0);
  display=makeDisplay();player.runFromPlot(request());
  assert.equal(source(store),'a=2');assert.equal(store.getSnapshot().history.undoDepth,1);
  player.runFromPlot(request());assert.equal(source(store),'a=2','new math requires another accepted publication');
  store.undo();display=makeDisplay();assert.equal(source(store),'a=1');
  store.replaceWork(capture(store));display=makeDisplay();player.runFromPlot(before);
  assert.equal(source(store),'a=1','old epoch cannot act even when IDs match');
  store.dispatch({type:'set-interaction',settings:{...emptyInteraction,actions:[{...plotAction,assignments:[...plotAction.assignments,{targetId:'missing',operation:'add',operand:{value:1}}]}]}});
  const initial=store.getSnapshot();player.runFromPlot(request());
  assert.equal(store.getSnapshot(),initial,'invalid target prevents all writes');
  assert.match(player.getSnapshot().errors['action:step'],/Ціль/);
  player.dispose();
});
