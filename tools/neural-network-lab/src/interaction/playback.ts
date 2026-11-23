import type { EvaluatedRow } from '../calculator/dependencies.ts';
import type { PlotDisplay } from '../plot/session.ts';
import type { DocumentStore, StoreSnapshot } from '../state/store.ts';
import { dependencyClosure, planAction, writableSlider } from './actions.ts';
import type { CurrentRows, ValueCommand } from './actions.ts';
import { createTonePlayer } from './audio.ts';
import { onPauseWorkPlayback, workPlaybackHeld } from './boundary.ts';
import { emptyInteraction, hasToneBinding, toneSignal } from './model.ts';
import type { SliderAnimation, TickerSettings, ToneParameters, ToneSettings } from './model.ts';
import { animationStep } from './slider-animation.ts';
import { visibleClickSource } from '../plot/click-actions.ts';
import type { PlotActionRequest } from '../plot/click-actions.ts';

type Clock={now():number;set(callback:()=>void,delay:number):number;clear(id:number):void};
const browserClock:Clock={now:()=>performance.now(),set:(callback,delay)=>window.setTimeout(callback,delay),clear:id=>window.clearTimeout(id)};
type Player=Pick<ReturnType<typeof createTonePlayer>,'play'|'update'|'stop'|'dispose'>;
export type PlaybackView=Readonly<{animations:readonly string[];ticker:boolean;tone:boolean;errors:Readonly<Record<string,string>>}>;
export const stoppedPlayback:PlaybackView=Object.freeze({animations:Object.freeze([]),ticker:false,tone:false,errors:Object.freeze({})});

function tonePublication(snapshot:StoreSnapshot,state:PlotDisplay|undefined){
  if(snapshot.history.transactionActive||!state||state.phase==='waiting'||state.analysisPhase==='waiting'||
    state.calculationVersions!==snapshot.versions)return;
  return state.calculation;
}

export function toneSourceOptions(snapshot:StoreSnapshot,state:PlotDisplay|undefined){
  const frame=tonePublication(snapshot,state);
  if(!frame?.ok)return [];
  const rows=new Map(frame.value.rows.map(row=>[row.id,row]));
  let index=0;
  return snapshot.document.items.flatMap(item=>{
    if(item.kind!=='math')return [];
    const row=rows.get(item.id),title=`${++index}. ${item.source.slice(0,70)}`;
    return toneSourceValue(item.source,row)!==undefined?[{id:item.id,title}]:[];
  });
}

function toneSourceValue(source:string,row:EvaluatedRow|undefined){
  if(row?.source===source&&row.result.ok&&row.result.value.kind==='scalar'&&Number.isFinite(row.result.value.value))
    return row.result.value.value;
}

// Only scalar results from the accepted calculator document can provide a
// value. The authored item is used solely to check identity, never to compute.
function resolveTone(tone:ToneSettings,snapshot:StoreSnapshot,state:PlotDisplay|undefined):ToneParameters|undefined{
  const {waveform,duration,frequency,volume,frequencyItemId,volumeItemId}=tone;
  if(!hasToneBinding(tone))return {waveform,duration,frequency,volume};
  if(snapshot.history.transactionActive)return;
  const source=(id:string|undefined,name:string)=>{
    if(id===undefined)return;
    const item=snapshot.document.items.find(candidate=>candidate.id===id);
    if(item?.kind!=='math')throw Error(`Рядок для параметра «${name}» відсутній.`);
    if(!item.source.trim())throw Error(`Рядок для параметра «${name}» порожній.`);
    return item;
  };
  const hz=source(frequencyItemId,'частота'),gain=source(volumeItemId,'гучність');
  const frame=tonePublication(snapshot,state);
  if(!frame)return;
  if(!frame.ok)throw Error('Не вдалося обчислити джерела тону.');
  const read=(item:NonNullable<typeof hz>,name:string)=>{
    const value=toneSourceValue(item.source,frame.value.rows.find(row=>row.id===item.id));
    if(value===undefined)throw Error(`Джерело для параметра «${name}» не є скінченним числом.`);
    return value;
  };
  return {waveform,duration,...toneSignal(hz?read(hz,'частота'):frequency,gain?read(gain,'гучність'):volume)};
}

export function createPlayback(store:DocumentStore,readDisplay:()=>PlotDisplay|undefined,clock=browserClock,audio:Player=createTonePlayer()){
  type Lane={due:number;serviced:number};
  type Animated=Lane&{settings:SliderAnimation;direction:1|-1};
  type Tick=Lane&{settings:TickerSettings;actionKey:string};
  const animations=new Map<string,Animated>();
  let ticker:Tick|undefined;
  let voice:{key:string;tone:ToneSettings;signal:ToneParameters}|undefined;
  let view=stoppedPlayback,errors:Record<string,string>=Object.create(null);
  const listeners=new Set<()=>void>();
  let generation=0,handle:number|undefined,disposed=false,group:object={},lastService=0;
  let epoch=store.getSnapshot().versions.documentEpoch;
  const settings=()=>store.getSnapshot().document.interaction??emptyInteraction;
  const actionKey=(id:string|null)=>{
    const action=settings().actions.find(a=>a.id===id);
    return action?JSON.stringify([action.label,action.assignments]):'';
  };
  const message=(key:string,error:unknown)=>{errors[key]=error instanceof Error?error.message:String(error);};
  function publish(){
    if(disposed)return;
    view=Object.freeze({animations:Object.freeze([...animations.keys()]),ticker:!!ticker,tone:!!voice,errors:Object.freeze({...errors})});
    for(const listener of listeners)listener();
  }
  function readRows():CurrentRows|undefined{
    const state=readDisplay();
    const snapshot=store.getSnapshot();
    if(!state||state.phase==='waiting'||state.analysisPhase==='waiting'||!state.calculation?.ok||
      state.calculationVersions!==snapshot.versions||snapshot.history.transactionActive||workPlaybackHeld(store))return;
    return new Map(state.calculation.value.rows.map(row=>[row.id,row]));
  }
  function unschedule(){
    ++generation;
    if(handle!==undefined){clock.clear(handle);handle=undefined;}
  }
  function schedule(){
    unschedule();
    if(disposed||(!animations.size&&!ticker))return;
    const next=Math.min(ticker?.due??Infinity,...[...animations.values()].map(animation=>animation.due));
    const ticket=generation;
    handle=clock.set(()=>{
      // An already-delivered callback from a previous pause/restart cannot
      // clear the new handle, change state or start a second scheduler.
      if(disposed||ticket!==generation)return;
      handle=undefined;advance();
    },Math.max(0,next-clock.now()));
  }
  function pauseAll(){
    const changed=animations.size>0||!!ticker||!!voice;
    unschedule();animations.clear();ticker=undefined;voice=undefined;group={};
    audio.stop();if(changed)publish();
  }
  function refreshTone(){
    const ticket=voice,snapshot=store.getSnapshot();
    if(disposed||!ticket||!hasToneBinding(ticket.tone)||snapshot.versions.documentEpoch!==epoch||workPlaybackHeld(store)||
      ticket.key!==JSON.stringify(settings().tone))return;
    try{
      const next=resolveTone(ticket.tone,snapshot,readDisplay());
      if(!next||next.frequency===ticket.signal.frequency&&next.volume===ticket.signal.volume)return;
      audio.update(next.frequency,next.volume);ticket.signal=next;
    }catch(error){voice=undefined;audio.stop();message('tone',error);publish();}
  }
  function advance(){
    const now=clock.now(),rows=readRows(),snapshot=store.getSnapshot();
    const lanes:({type:'ticker';lane:Tick}|{type:'animation';lane:Animated;id:string})[]=[];
    if(ticker&&ticker.due<=now)lanes.push({type:'ticker',lane:ticker});
    for(const [id,lane] of animations)if(lane.due<=now)lanes.push({type:'animation',lane,id});
    if(!rows){
      // Backpressure: wait for the current publication, not a growing queue
      // of timer jobs. Missed deadlines never replay after a slow frame.
      for(const {lane} of lanes)lane.due=now+50;
      schedule();return;
    }
    const commands:ValueCommand[]=[];
    const written=new Set<string>(),protectedBounds=new Set<string>();
    let newStatus=false;
    const conflicts=(id:string,bounds:Set<string>)=>written.has(id)||protectedBounds.has(id)||[...bounds].some(dependency=>written.has(dependency));
    function add(command:ValueCommand,bounds:Set<string>){
      commands.push(command);written.add(command.id);for(const dependency of bounds)protectedBounds.add(dependency);
    }
    // Service the least recently served due lane first, including ticker. A
    // dependent lane deferred twice across a slow Worker frame still gets its
    // turn, without adding timers or evaluating on a stale publication.
    for(const job of lanes.sort((a,b)=>a.lane.serviced-b.lane.serviced)){
      if(job.type==='ticker'){
        const tick=job.lane;
        try{
          const action=settings().actions.find(a=>a.id===tick.settings.actionId);
          if(!action)throw Error('Дія ticker відсутня.');
          const writes=planAction(action,snapshot.document,rows).map(command=>({command,
            bounds:dependencyClosure(rows,writableSlider(snapshot.document,rows,command.id).boundDependencies)}));
          if(writes.some(({command,bounds})=>conflicts(command.id,bounds))){tick.due=now+50;continue;}
          for(const {command,bounds} of writes)add(command,bounds);
          tick.due=now+tick.settings.intervalMs;tick.serviced=++lastService;
        }catch(error){message('ticker',error);ticker=undefined;newStatus=true;}
      }else{
        const {id,lane}=job;
        try{
          const target=writableSlider(snapshot.document,rows,id),bounds=dependencyClosure(rows,target.boundDependencies);
          if(conflicts(id,bounds)){lane.due=now+50;continue;}
          const next=animationStep(target.value,target.settings,lane.settings.mode,lane.direction);
          if(next.value!==target.value)add({type:'set-item-value',id,value:next.value},bounds);
          lane.direction=next.direction;lane.due=now+1000/lane.settings.stepsPerSecond;lane.serviced=++lastService;
          if(next.finished){animations.delete(id);newStatus=true;}
        }catch(error){message(`slider:${id}`,error);animations.delete(id);newStatus=true;}
        }
    }
    if(commands.length)try{store.dispatchPlayback(commands,group);}
    catch(error){message('playback',error);pauseAll();return;}
    if(!animations.size&&!ticker)group={};
    if(newStatus)publish();
    schedule();
  }
  const offPause=onPauseWorkPlayback(store,pauseAll);
  const offStore=store.subscribe(snapshot=>{
    if(snapshot.versions.documentEpoch!==epoch){
      epoch=snapshot.versions.documentEpoch;errors=Object.create(null);pauseAll();publish();return;
    }
    let changed=false;
    for(const [id,animation] of animations){
      if(!snapshot.document.items.some(item=>item.kind==='math'&&item.id===id)||
        JSON.stringify(settings().animations.find(a=>a.itemId===id))!==JSON.stringify(animation.settings)){
        animations.delete(id);changed=true;
      }
    }
    if(ticker&&(JSON.stringify(ticker.settings)!==JSON.stringify(settings().ticker)||ticker.actionKey!==actionKey(ticker.settings.actionId))){
      ticker=undefined;changed=true;
    }
    if(voice&&voice.key!==JSON.stringify(settings().tone)){voice=undefined;audio.stop();changed=true;}
    if(changed){if(!animations.size&&!ticker)group={};schedule();publish();}
    refreshTone();
  });
  function perform(key:string,action:()=>void){
    if(disposed)return;
    delete errors[key];
    try{action();}catch(error){message(key,error);}
    publish();
  }
  const requireRows=()=>{const rows=readRows();if(!rows)throw Error('Дочекайтеся актуального обчислення.');return rows;};
  function run(id:string){
    perform(`action:${id}`,()=>{
      const action=settings().actions.find(a=>a.id===id);if(!action)throw Error('Дія відсутня.');
      const commands=planAction(action,store.getSnapshot().document,requireRows());
      store.dispatch({type:'set-item-values',updates:commands});
    });
  }
  return {
    getSnapshot:()=>view,
    subscribe(listener:()=>void){listeners.add(listener);return ()=>listeners.delete(listener);},
    pauseAll,
    refreshTone,
    run,
    runFromPlot({actionId,source,document,display}:PlotActionRequest){
      const snapshot=store.getSnapshot();
      if(disposed||store.isNotifying()||snapshot.document!==document||readDisplay()!==display||
        display.calculationVersions!==snapshot.versions||!display.calculation?.ok||display.phase==='waiting'||
        display.analysisPhase==='waiting'||snapshot.history.transactionActive||workPlaybackHeld(store))return;
      const binding=snapshot.document.interaction?.actions.find(action=>action.id===actionId)?.clickSource;
      if(binding===source&&visibleClickSource(source,document,display))run(actionId);
    },
    toggleSlider(id:string){perform(`slider:${id}`,()=>{
      if(animations.delete(id)){if(!animations.size&&!ticker)group={};schedule();return;}
      const config=settings().animations.find(a=>a.itemId===id);
      if(!config)throw Error('Спочатку збережіть параметри анімації.');
      const slider=writableSlider(store.getSnapshot().document,requireRows(),id);
      if(config.mode==='once'&&slider.value===slider.settings.max)throw Error('Для повторного проходу встановіть значення нижче максимуму.');
      animations.set(id,{settings:config,due:clock.now()+1000/config.stepsPerSecond,direction:1,serviced:0});schedule();
    });},
    toggleTicker(){perform('ticker',()=>{
      if(ticker){ticker=undefined;if(!animations.size)group={};schedule();return;}
      const config=settings().ticker,action=settings().actions.find(a=>a.id===config?.actionId);
      if(!config||!action)throw Error('Оберіть збережену дію для ticker.');
      planAction(action,store.getSnapshot().document,requireRows());
      ticker={settings:config,actionKey:actionKey(config.actionId),due:clock.now()+config.intervalMs,serviced:0};schedule();
    });},
    async toggleTone(){
      if(disposed)return;
      delete errors.tone;
      if(voice){voice=undefined;audio.stop();publish();return;}
      if(workPlaybackHeld(store)){message('tone','Спочатку завершіть відкриття роботи.');publish();return;}
      const tone=settings().tone;
      if(!tone){message('tone','Спочатку збережіть параметри тону.');publish();return;}
      const read=()=>{
        const signal=resolveTone(tone,store.getSnapshot(),readDisplay());
        if(!signal)throw Error('Дочекайтеся актуального обчислення джерел тону.');
        return signal;
      };
      try{
        const ticket={key:JSON.stringify(tone),tone,signal:read()};voice=ticket;publish();
        if(disposed||voice!==ticket||workPlaybackHeld(store))return;
        const finished=()=>{if(!disposed&&voice===ticket){voice=undefined;publish();}};
        try{
          const live=hasToneBinding(tone)?{read:()=>ticket.signal=read(),gain:tone.volumeItemId!==undefined}:undefined;
          if(!await audio.play(ticket.signal,finished,live))finished();
        }catch(error){if(!disposed&&voice===ticket){message('tone',error);finished();}}
      }catch(error){message('tone',error);publish();}
    },
    dispose(){if(disposed)return;disposed=true;unschedule();offPause();offStore();audio.dispose();animations.clear();ticker=undefined;voice=undefined;listeners.clear();},
  };
}
export type Playback=ReturnType<typeof createPlayback>;
