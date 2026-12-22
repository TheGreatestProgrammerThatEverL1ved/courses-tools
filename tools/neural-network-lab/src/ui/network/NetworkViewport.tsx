import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { zoomDiagram, type DiagramCamera } from './diagram-camera.ts';

type View={kind:'auto'|'fit'|'natural'}|{kind:'custom';camera:DiagramCamera};
type Point={x:number;y:number};
const metric=(points:Map<number,Point>)=>{
  const [a,b]=[...points.values()];
  return {center:b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2}:a,distance:b?Math.hypot(b.x-a.x,b.y-a.y):0};
};

/** This camera belongs only to the diagram; it never edits the mathematical viewport. */
export function NetworkViewport({width,height,fitWidth,fitHeight,children,help}:{
  width:number;height:number;fitWidth:boolean;fitHeight:boolean;children:ReactNode;help?:ReactNode;
}){
  const host=useRef<HTMLDivElement>(null),[extent,setExtent]=useState({width:0,height:0});
  const [view,setView]=useState<View>({kind:'auto'}),viewRef=useRef(view);
  const suppressClick=useRef(false),pointing=useRef(false),cancel=useRef<()=>void>(()=>{});
  const [dragging,setDragging]=useState(false);
  const resolve=(v:View):DiagramCamera=>{
    if(v.kind==='custom')return v.camera;
    const scale=v.kind==='natural'?1:Math.min(1,
      (v.kind==='fit'||fitWidth)&&extent.width>0?extent.width/width:1,
      (v.kind==='fit'||fitHeight)&&extent.height>0?extent.height/height:1);
    return {x:0,y:0,scale};
  };
  const camera=resolve(view),context=useRef({resolve,extent});
  context.current={resolve,extent};
  const publish=(v:View)=>{viewRef.current=v;setView(v);};
  useLayoutEffect(()=>{
    const element=host.current!;
    const observer=new ResizeObserver(([entry])=>{
      cancel.current();setExtent({width:entry.contentRect.width,height:entry.contentRect.height});
    });
    observer.observe(element);return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    const element=host.current!,points=new Map<number,Point>();
    let gesture:{before:View;base:DiagramCamera;start:ReturnType<typeof metric>;moved:boolean}|undefined,blocked=false;
    const current=()=>context.current.resolve(viewRef.current);
    const point=(e:PointerEvent|WheelEvent):Point=>{const r=element.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
    const release=(id:number)=>{if(element.hasPointerCapture(id))element.releasePointerCapture(id);};
    const abort=()=>{
      if(!gesture)return;
      publish(gesture.before);gesture=undefined;blocked=points.size>0;suppressClick.current=true;setDragging(false);
      for(const id of points.keys())release(id);
    };
    cancel.current=abort;
    const beginLeg=()=>{if(gesture){gesture.base=current();gesture.start=metric(points);}};
    const down=(e:PointerEvent)=>{
      if(e.button!==0||!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY))return;
      if(!points.size){blocked=false;suppressClick.current=false;}
      points.set(e.pointerId,point(e));pointing.current=true;
      if(points.size>2){abort();blocked=true;return;}
      if(blocked)return;
      if(!gesture)gesture={before:viewRef.current,base:current(),start:metric(points),moved:false};else beginLeg();
    };
    const move=(e:PointerEvent)=>{
      if(!points.has(e.pointerId)||blocked||!gesture)return;
      const p=point(e);if(![p.x,p.y].every(Number.isFinite))return;points.set(e.pointerId,p);
      const now=metric(points),g=gesture,dx=now.center.x-g.start.center.x,dy=now.center.y-g.start.center.y;
      if(!g.moved&&Math.hypot(dx,dy)<3&&Math.abs(now.distance-g.start.distance)<3)return;
      g.moved=true;suppressClick.current=true;setDragging(true);
      for(const id of points.keys())if(!element.hasPointerCapture(id))element.setPointerCapture(id);
      if(e.cancelable)e.preventDefault();
      const zoomed=points.size===2&&g.start.distance>0?zoomDiagram(g.base,g.start.center,now.distance/g.start.distance):g.base;
      const next={...zoomed,x:zoomed.x+dx,y:zoomed.y+dy};
      if(![next.x,next.y,next.scale].every(Number.isFinite)){abort();return;}
      publish({kind:'custom',camera:next});
    };
    const up=(e:PointerEvent)=>{
      if(!points.delete(e.pointerId))return;
      release(e.pointerId);
      if(!points.size){gesture=undefined;blocked=false;pointing.current=false;setDragging(false);}else if(!blocked)beginLeg();
    };
    const cancelled=(e:PointerEvent)=>{if(points.has(e.pointerId)){abort();points.delete(e.pointerId);if(!points.size){blocked=false;pointing.current=false;}}};
    const lost=(e:PointerEvent)=>{if(e.target===element&&points.has(e.pointerId))abort();};
    const wheel=(e:WheelEvent)=>{
      if(!e.cancelable||e.altKey||e.metaKey||e.shiftKey||!Number.isFinite(e.deltaY)||!e.deltaY)return;
      const anchor=point(e);if(![anchor.x,anchor.y].every(Number.isFinite))return;
      e.preventDefault();if(points.size)return;
      const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?context.current.extent.height:1);
      publish({kind:'custom',camera:zoomDiagram(current(),anchor,2**(-Math.max(-1200,Math.min(1200,pixels))/600))});
    };
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&gesture){e.preventDefault();abort();}};
    const blur=()=>{abort();points.clear();blocked=false;pointing.current=false;};
    element.addEventListener('pointerdown',down);
    element.addEventListener('wheel',wheel,{passive:false});
    element.addEventListener('lostpointercapture',lost);
    window.addEventListener('pointermove',move,{passive:false});
    window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancelled);
    window.addEventListener('keydown',key);window.addEventListener('blur',blur);
    return ()=>{
      gesture=undefined;pointing.current=false;cancel.current=()=>{};
      for(const id of points.keys())release(id);
      element.removeEventListener('pointerdown',down);element.removeEventListener('wheel',wheel);element.removeEventListener('lostpointercapture',lost);
      window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancelled);
      window.removeEventListener('keydown',key);window.removeEventListener('blur',blur);
    };
  },[]);
  function zoom(factor:number){cancel.current();publish({kind:'custom',camera:zoomDiagram(context.current.resolve(viewRef.current),{x:extent.width/2,y:extent.height/2},factor)});}
  function reset(kind:'fit'|'natural'){cancel.current();publish({kind});}
  return <>
    <div className="network-scale" aria-label="Вигляд схеми">
      {help}
      <button type="button" aria-label="Збільшити схему" onClick={()=>zoom(2)}>+</button>
      <button type="button" aria-label="Зменшити схему" onClick={()=>zoom(.5)}>−</button>
      <button type="button" aria-pressed={view.kind==='fit'||view.kind==='auto'&&(fitWidth||fitHeight)} onClick={()=>reset('fit')}>Вписати схему</button>
      <button type="button" aria-pressed={view.kind==='natural'||view.kind==='auto'&&!fitWidth&&!fitHeight} onClick={()=>reset('natural')}>1:1</button>
      <output aria-label="Масштаб схеми">{Number((camera.scale*100).toPrecision(3))}%</output>
    </div>
    <div className="network-svg-scroll" ref={host} tabIndex={0} role="application" aria-label="Навігація схеми нейромережі"
      title="Коліщатко — масштаб; перетягування — рух; два пальці — рух і масштаб"
      data-fit-width={fitWidth} data-fit-height={fitHeight} data-network-scale={camera.scale} data-network-x={camera.x} data-network-y={camera.y}
      data-network-width={width} data-network-height={height} data-dragging={dragging||undefined}
      onFocusCapture={e=>{
        const target=e.target as Element;if(pointing.current||!target.matches('[role=button]:focus-visible'))return;
        const r=target.getBoundingClientRect(),v=e.currentTarget.getBoundingClientRect();
        const shift=(a:number,b:number,lo:number,hi:number)=>b-a>hi-lo?(lo+hi-a-b)/2:a<lo?lo-a:b>hi?hi-b:0;
        const dx=shift(r.left,r.right,v.left+4,v.right-4),dy=shift(r.top,r.bottom,v.top+4,v.bottom-4);
        if(dx||dy){const c=context.current.resolve(viewRef.current);publish({kind:'custom',camera:{...c,x:c.x+dx,y:c.y+dy}});}
      }}
      onClickCapture={e=>{if(e.detail>0&&suppressClick.current){suppressClick.current=false;e.preventDefault();e.stopPropagation();}}}
      onKeyDown={e=>{
        if(e.key==='+'||e.key==='='){e.preventDefault();zoom(2);}else if(e.key==='-'){e.preventDefault();zoom(.5);}else if(e.key==='Home'){e.preventDefault();reset('fit');}
        else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
          e.preventDefault();cancel.current();const c=context.current.resolve(viewRef.current),step=e.shiftKey?40:10;
          publish({kind:'custom',camera:{...c,x:c.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),y:c.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)}});
        }
      }}>
      <svg width="100%" height="100%" aria-label="Схема нейромережі" role="group"><g data-network-camera transform={`translate(${camera.x} ${camera.y}) scale(${camera.scale})`}>{children}</g></svg>
    </div>
  </>;
}
