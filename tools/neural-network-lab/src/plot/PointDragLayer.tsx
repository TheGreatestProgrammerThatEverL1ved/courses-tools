import {useEffect,useRef,useState} from 'react';
import type {DocumentStore} from '../state/index.ts';
import type {PlotDisplay} from './session.ts';
import type {Point,PlotViewport} from './sampling/contract.ts';
import {pointInViewport} from './preview.ts';
import {pointLabelScreenPosition} from './point-label-position.ts';
import {createPointDrag,pointDragPlan,pointFromScreen} from './drag-point.ts';
import type {PointDragPlan} from './drag-point.ts';

type Drag={controller:ReturnType<typeof createPointDrag>;cancel:()=>void;finish:()=>void};
function PointHandle({plan,viewport,store,disabled,onActive,report}:{plan:PointDragPlan;viewport:PlotViewport;store:DocumentStore;disabled:boolean;onActive:(id:string|null)=>void;report:(message:string)=>void}){
 const active=useRef<Drag|undefined>(undefined),button=useRef<HTMLButtonElement>(null);
 const screen=pointLabelScreenPosition(plan.coordinates,viewport);
 useEffect(()=>()=>active.current?.cancel(),[store,plan.id]);
 useEffect(()=>{active.current?.cancel();},[viewport.width,viewport.height,viewport.xMin,viewport.xMax,viewport.yMin,viewport.yMax,JSON.stringify(viewport.coordinates)]);
 function begin(kind:'mouse'|'keyboard',event:React.PointerEvent<HTMLButtonElement>|React.KeyboardEvent<HTMLButtonElement>){
  if(active.current||disabled)return;
  const element=event.currentTarget,host=element.closest('.plot-board') as HTMLDivElement,rect=host.getBoundingClientRect();
  if(Math.floor(rect.width)!==viewport.width||Math.floor(rect.height)!==viewport.height)return;
  const pointer=kind==='mouse'?event as React.PointerEvent<HTMLButtonElement>:undefined;
  const keyboard=kind==='keyboard'?event as React.KeyboardEvent<HTMLButtonElement>:undefined;
  const id=pointer?.pointerId,held=keyboard?.key;
  const origin=pointer?[pointer.clientX,pointer.clientY]:undefined;
  // A stationary pointer must keep the exact authored coordinate, not
  // round-trip through subtracting its hit offset from fractional pixels.
  const fromPointer=(e:PointerEvent):Point=>[
   screen[0]+(e.clientX-origin![0]),
   screen[1]+(e.clientY-origin![1]),
  ];
  let latest:Point=screen,frame:number|undefined,closed=false,controller:ReturnType<typeof createPointDrag>;
  function cleanup(){
   if(closed)return;closed=true;if(frame!==undefined)cancelAnimationFrame(frame);
   active.current=undefined;onActive(null);
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancelPointer);
   window.removeEventListener('keydown',key,true);window.removeEventListener('keyup',keyUp,true);window.removeEventListener('blur',cancel);window.removeEventListener('resize',cancel);
   document.removeEventListener('visibilitychange',hidden);element.removeEventListener('lostpointercapture',cancelPointer);observer.disconnect();
   if(id!==undefined&&element.hasPointerCapture(id))element.releasePointerCapture(id);
  }
  const observer=new ResizeObserver(()=>{const r=host.getBoundingClientRect();if(r.width!==rect.width||r.height!==rect.height)cancel();});
  function cancel(){controller?.cancel();}
  function hidden(){if(document.hidden)cancel();}
  function apply(){
   if(!controller.owned())return;
   const r=host.getBoundingClientRect();if(r.left!==rect.left||r.top!==rect.top||r.width!==rect.width||r.height!==rect.height){cancel();return;}
   try{const target=pointFromScreen(viewport,plan.axes.includes(0)?latest[0]:screen[0],plan.axes.includes(1)?latest[1]:screen[1]);controller.update(target.map((n,axis)=>latest[axis]===screen[axis]||!plan.axes.includes(axis as 0|1)?plan.coordinates[axis]:n) as unknown as Point);report('');}catch(error){report((error as Error).message);}
  }
  function schedule(){if(frame===undefined)frame=requestAnimationFrame(()=>{frame=undefined;if(!closed)apply();});}
  function move(e:PointerEvent){if(e.pointerId!==id||closed)return;if(!(e.buttons&1)){cancel();return;}latest=fromPointer(e);schedule();}
  function up(e:PointerEvent){if(e.pointerId!==id||e.button!==0||closed)return;latest=fromPointer(e);apply();controller.finish();}
  function cancelPointer(e:PointerEvent){if(e.pointerId===id)cancel();}
  function key(e:KeyboardEvent){
   if(closed)return;
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();return;}
   if(kind!=='keyboard'||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey)return;
   e.preventDefault();e.stopPropagation();step(e.key,e.shiftKey);
  }
  function keyUp(e:KeyboardEvent){if(kind==='keyboard'&&e.key===held&&!closed){e.preventDefault();e.stopPropagation();apply();controller.finish();}}
  function step(key:string,shift:boolean){const amount=shift?40:10;latest=[latest[0]+(key==='ArrowLeft'?-amount:key==='ArrowRight'?amount:0),latest[1]+(key==='ArrowUp'?-amount:key==='ArrowDown'?amount:0)];schedule();}
  try{controller=createPointDrag(store,plan,cleanup);}catch(error){report((error as Error).message);return;}
  active.current={controller,cancel,finish:()=>{apply();controller.finish();}};onActive(plan.id);observer.observe(host);
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancelPointer);
  window.addEventListener('keydown',key,true);window.addEventListener('keyup',keyUp,true);window.addEventListener('blur',cancel);window.addEventListener('resize',cancel);
  document.addEventListener('visibilitychange',hidden);element.addEventListener('lostpointercapture',cancelPointer);
  if(id!==undefined){try{element.setPointerCapture(id);}catch{cancel();return;}}
  if(keyboard)step(keyboard.key,keyboard.shiftKey);
  event.preventDefault();event.stopPropagation();report('');
 }
 return <button ref={button} type="button" className="plot-point-handle" data-drag-point={plan.id} disabled={disabled&&!active.current}
  style={{left:screen[0],top:screen[1]}} aria-label={`Перемістити точку ${plan.label}: ${plan.coordinates.join(', ')}; ${plan.axes.length===2?'X і Y':plan.axes[0]===0?'X':'Y'}`}
  aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Escape" title="Перетягніть точку або рухайте стрілками; Esc скасовує жест"
  onFocus={()=>{if(store.getSnapshot().session.selectedItemId!==plan.id)store.selectItem(plan.id);}}
  onPointerDown={event=>{if(event.pointerType==='mouse'&&event.isPrimary&&event.button===0){event.currentTarget.focus({preventScroll:true});begin('mouse',event);}}}
  onKeyDown={event=>{if(event.defaultPrevented||event.repeat||event.altKey||event.ctrlKey||event.metaKey)return;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))begin('keyboard',event);}}
  onBlur={()=>{if(document.hasFocus())active.current?.finish();else active.current?.cancel();}}/>;
}
export function PointDragLayer({state,store,report}:{state:PlotDisplay;store:DocumentStore;report:(message:string)=>void}){
 const [active,setActive]=useState<string|null>(null),last=useRef<{plans:PointDragPlan[];viewport:PlotViewport}|undefined>(undefined);
 const snapshot=store.getSnapshot();
 if(state.phase!=='waiting'&&state.calculation?.ok&&state.viewport){
  const visible=new Set(state.plots?.filter(p=>p.point&&p.visible&&pointInViewport(p.point,state.viewport!)).map(p=>p.id));
  const plans=state.calculation.value.rows.filter(r=>visible.has(r.id)||r.id===active&&snapshot.history.transactionActive).flatMap(row=>{const p=pointDragPlan(row,state.calculation!.ok?state.calculation!.value:{rows:[],symbols:[]},snapshot.document);return p?[p]:[];});
  // An owned gesture may itself make the marker invisible. Keep its captured
  // handle until release/cancel; unmounting it here would roll the edit back.
  // New gestures still require a visible, in-viewport accepted point.
  last.current={viewport:state.viewport,plans};
 }
 if(state.phase!=='waiting'&&(!state.calculation?.ok||!state.viewport))last.current=undefined;
 const cache=last.current,plans=state.phase==='waiting'?cache?.plans.filter(p=>p.id===active)??[]:cache?.plans??[];
 return <div className="plot-point-handles" data-updating={state.phase==='waiting'}>{cache&&plans.map(plan=><PointHandle key={plan.id} plan={plan} viewport={cache.viewport} store={store} report={report} onActive={setActive} disabled={snapshot.history.transactionActive&&plan.id!==active||state.phase==='waiting'&&plan.id!==active}/>)}</div>;
}
