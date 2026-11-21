import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent, RefObject } from 'react';
import { createUuid } from '../ids.ts';
import { anchorToPoint, displayViewport } from '../plot/coordinates/transform.ts';
import type { PlotViewport } from '../plot/sampling/contract.ts';
import type { DocumentStore } from '../state/index.ts';
import { Inspector } from '../ui/Inspector.tsx';
import { prepareImage } from './bytes.ts';
import { copyImagePlacements, IMAGE_MEDIA_TYPES, MAX_IMAGE_PLACEMENTS } from './images.ts';
import type { ImagePlacement } from './images.ts';
import type { ResourceAsset } from './store.ts';
import { onPauseWorkPlayback, workPlaybackHeld } from '../interaction/boundary.ts';

const fields = [
  ['x','Центр X'],['y','Центр Y'],['width','Ширина'],['height','Висота'],['rotation','Поворот (°)'],['opacity','Непрозорість (0–1)'],
] as const;
const none:readonly ImagePlacement[]=Object.freeze([]);
const numeric=(text:string)=>/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(text.trim())?Number(text.trim().replace(',','.')):NaN;
const errorText=(error:unknown)=>error instanceof Error?error.message:'Не вдалося змінити зображення.';
type ClipboardImage = { image:ImagePlacement; blob:Blob };
type Notice = { error:boolean; text:string };

function initialPlacement(asset:ResourceAsset,viewport:PlotViewport|undefined):ImagePlacement {
  if(!viewport)throw Error('Дочекайтеся готовності координатної площини.');
  const d=displayViewport(viewport), [x,y]=anchorToPoint({u:.5,v:.5},viewport);
  const scale=Math.min(viewport.width/(4*asset.width),viewport.height/(4*asset.height));
  return {id:createUuid(),resourceId:asset.id,x,y,width:asset.width*scale/viewport.width*(d.xMax-d.xMin),
    height:asset.height*scale/viewport.height*(d.yMax-d.yMin),rotation:0,opacity:1};
}

export function useImageControls(store:DocumentStore,epoch:number,disabled:boolean,board:RefObject<HTMLDivElement|null>,viewport:()=>PlotViewport|undefined){
  const mounted=useRef<symbol|null>(null), pending=useRef<symbol|null>(null);
  const clipboard=useRef<ClipboardImage|null>(null);
  const [copied,setCopied]=useState(false),[busy,setBusy]=useState(false);
  const [selected,setSelected]=useState(''),[notice,setNotice]=useState<Notice|null>(null);
  useLayoutEffect(()=>{
    mounted.current=Symbol();pending.current=null;clipboard.current=null;
    setBusy(false);setCopied(false);setSelected('');setNotice(null);
    const off=onPauseWorkPlayback(store,()=>{
      if(pending.current){pending.current=null;setBusy(false);setNotice(null);}
    });
    return ()=>{off();mounted.current=null;pending.current=null;clipboard.current=null;};
  },[store,epoch]);
  const live=()=>mounted.current!==null&&store.getSnapshot().versions.documentEpoch===epoch;
  const writable=()=>live()&&!disabled&&!store.getSnapshot().history.transactionActive&&!workPlaybackHeld(store);
  const writableSnapshot=()=>{
    if(!writable())throw Error('Робота змінилася або триває інша дія.');
    return store.getSnapshot();
  };
  const ensureRoom=()=>{
    if((writableSnapshot().document.images?.length??0)>=MAX_IMAGE_PLACEMENTS)throw Error('До 128 зображень на роботу.');
  };
  const run=(work:()=>void)=>{
    if(!writable()||pending.current)return;
    setNotice(null);
    try{work();}catch(error){setNotice({error:true,text:errorText(error)});}
  };
  function currentImage(image:ImagePlacement){
    const s=writableSnapshot(),current=s.document.images?.find(i=>i.id===image.id);
    if(!current||current.resourceId!==image.resourceId||fields.some(([key])=>!Object.is(current[key],image[key])))
      throw Error('Зображення змінилося; повторіть дію.');
    return s.resources.find(a=>a.id===image.resourceId);
  }
  function put(image:ImagePlacement,asset?:ResourceAsset){
    const [checked]=copyImagePlacements([image]);
    const changed=store.dispatch({type:'put-image',image:checked,...(asset?{asset}:{})});
    if(!changed&&!store.getSnapshot().document.images?.some(i=>i.id===checked.id))throw Error('Не вдалося додати зображення до роботи.');
    setSelected(checked.id);
  }
  function upload(blob:Blob,fromClipboard?:ClipboardImage){
    run(()=>{
      ensureRoom();
      const scope=mounted.current,token=Symbol();
      const cancelled=()=>mounted.current!==scope||pending.current!==token||!live();
      pending.current=token;setBusy(true);
      void (async()=>{
        try{
          const checked=await prepareImage(blob,createUuid(),cancelled);
          if(cancelled())return;
          ensureRoom();
          const shared=fromClipboard&&store.getSnapshot().resources.find(a=>a.id===fromClipboard.image.resourceId&&a.blob===blob);
          const placement=fromClipboard
            ?{...fromClipboard.image,id:createUuid(),resourceId:shared?shared.id:checked.id}
            :initialPlacement(checked,viewport());
          put(placement,shared?undefined:checked);
          setNotice({error:false,text:'Зображення додано.'});
        }catch(error){if(!cancelled())setNotice({error:true,text:errorText(error)});}
        finally{if(!cancelled()){pending.current=null;setBusy(false);}}
      })();
    });
  }
  return {
    onPaste(event:ClipboardEvent<HTMLDivElement>){
      if(event.defaultPrevented||event.target!==board.current||!event.clipboardData.files.length||!writable())return;
      event.preventDefault();
      if(event.clipboardData.files.length!==1){
        setNotice({error:true,text:'Вставляйте одне зображення за раз.'});return;
      }
      upload(event.clipboardData.files[0]);
    },
    props:{busy,disabled:disabled||busy,copied,selected,notice,select:setSelected,upload,
      apply(image:ImagePlacement,patch:Pick<ImagePlacement,typeof fields[number][0]>){
        run(()=>{currentImage(image);put({...image,...patch});});
      },
      duplicate(image:ImagePlacement){
        run(()=>{ensureRoom();if(!currentImage(image))throw Error('Відсутні байти зображення.');put({...image,id:createUuid()});});
      },
      remove(image:ImagePlacement){
        run(()=>{currentImage(image);store.dispatch({type:'remove-image',id:image.id});setSelected('');});
      },
      copy(image:ImagePlacement){
        run(()=>{const asset=currentImage(image);if(!asset)throw Error('Відсутні байти зображення.');
          clipboard.current={image,blob:asset.blob};setCopied(true);setNotice({error:false,text:'Зображення скопійовано в цій роботі.'});});
      },
      paste(){const from=clipboard.current;if(from)upload(from.blob,from);},
    },
  };
}

function ImageEditor({image,props}:{image:ImagePlacement;props:ReturnType<typeof useImageControls>['props']}){
  const [draft,setDraft]=useState<Partial<Record<typeof fields[number][0],string>>>({});
  const [error,setError]=useState('');
  const base=useRef(image);
  const errorId=useId();
  function apply(event:FormEvent){
    event.preventDefault();
    try{
      if(fields.some(([key])=>!Object.is(base.current[key],image[key]))||base.current.resourceId!==image.resourceId){
        setDraft({});throw Error('Зображення змінилося; введіть значення знову.');
      }
      const values=fields.map(([key])=>draft[key]===undefined?image[key]:numeric(draft[key]));
      const [x,y,width,height,rotation,opacity]=values;
      copyImagePlacements([{...image,x,y,width,height,rotation,opacity}]);
      props.apply(image,{x,y,width,height,rotation,opacity});setDraft({});setError('');
    }catch(error){setError(errorText(error));}
  }
  return <form onSubmit={apply}>
    <fieldset disabled={props.disabled} aria-describedby={error?errorId:undefined}
      style={{display:'flex',flexWrap:'wrap',gap:6,minWidth:0}}>
      <legend>Розміщення зображення</legend>
      {fields.map(([key,label])=><label key={key} style={{display:'grid'}}>
        {label}<input type="text" inputMode="decimal" size={8} maxLength={32}
          value={draft[key]??String(image[key])}
          aria-invalid={error!==''&&(draft[key]!==undefined)}
          onChange={event=>{if(!Object.keys(draft).length)base.current=image;setDraft({...draft,[key]:event.target.value});setError('');}}/>
      </label>)}
      <button type="submit" disabled={!Object.keys(draft).length}>Застосувати розміщення</button>
      <button type="button" onClick={()=>props.duplicate(image)}>Дублювати зображення</button>
      <button type="button" onClick={()=>props.copy(image)}>Копіювати зображення</button>
      <button type="button" onClick={()=>props.remove(image)}>Видалити зображення</button>
      {error&&<p id={errorId} role="alert">{error}</p>}
    </fieldset>
  </form>;
}

export function ImageControls({images=none,...props}:ReturnType<typeof useImageControls>['props'] & {images?:readonly ImagePlacement[]}){
  const [open,setOpen]=useState(false);
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const image=images.find(i=>i.id===props.selected)??images[0];
  const notice=props.busy?<p role="status">Перевіряємо зображення…</p>:props.notice&&
    <p role={props.notice.error?'alert':'status'}>{props.notice.text}</p>;
  return <div className="coordinate-controls" ref={root}>
    <button type="button" ref={trigger} aria-haspopup="dialog" style={{margin:0,minHeight:32}} onClick={()=>setOpen(true)}>Зображення{images.length?` (${images.length})`:''}</button>
    {open&&trigger.current&&<Inspector title="Зображення на площині" returnFocus={trigger.current} fallbackFocus={root} onClose={()=>setOpen(false)}>
        <p>PNG, JPEG або WebP. Файл також можна вставити, коли фокус на площині. Розміри задаються в одиницях осей (на log-осі — у декадах).</p>
        <label>Додати зображення <input type="file" accept={IMAGE_MEDIA_TYPES.join(',')} disabled={props.disabled}
          style={{maxWidth:'100%'}} onChange={event=>{
            const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)props.upload(file);
          }}/></label>{' '}
        <button type="button" disabled={props.disabled||!props.copied} onClick={props.paste}>Вставити копію зображення</button>
        {image&&<>
          <div><label>Редагувати зображення <select value={image.id} onChange={event=>props.select(event.target.value)}>
            {images.map((i,index)=><option key={i.id} value={i.id}>Зображення {index+1}</option>)}
          </select></label></div>
          <ImageEditor key={image.id} image={image} props={props}/>
        </>}
        {notice}
    </Inspector>}
    {!open&&notice&&<div className={props.notice?.error?'plot-pan-error':'visually-hidden'}>{notice}</div>}
  </div>;
}
