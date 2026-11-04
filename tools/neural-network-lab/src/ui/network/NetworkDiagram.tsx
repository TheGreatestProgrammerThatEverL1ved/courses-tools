import type { DocumentStore, StoreSnapshot } from '../../state/store.ts';
import type { PlotDisplay } from '../../plot/session.ts';
import { neuronLabel } from '../../network/bindings.ts';
import type { Result } from '../../math/contract.ts';
import { useLayoutEffect, useRef, useState } from 'react';
const compactNumber=(value:number)=>Number(value.toPrecision(6)).toString();
export const displayNumber=(value:Result<number>|undefined)=>!value?'—':value.ok?String(value.value):'недоступно';
export function NetworkDiagram({store,snapshot,calculation}:{store:DocumentStore;snapshot:StoreSnapshot;calculation?:PlotDisplay}){
  const n=snapshot.document.network;
  const viewport=useRef<HTMLDivElement>(null),[extent,setExtent]=useState({width:0,height:0});
  const [naturalSize,setNaturalSize]=useState(false);
  useLayoutEffect(()=>{
    if(!viewport.current)return;
    const observer=new ResizeObserver(([entry])=>setExtent({width:entry.contentRect.width,height:entry.contentRect.height}));
    observer.observe(viewport.current);return ()=>observer.disconnect();
  },[n?.id]);
  if(!n)return <p className="empty-state">Створіть мережу в розділі «Архітектура» пульта.</p>;
  const frame=calculation?.network?.networkId===n.id?calculation.network:undefined;
  const layers=[n.inputs,...n.layers.map(l=>l.neurons)],width=Math.max(330,layers.length*110),height=Math.max(180,Math.max(...layers.map(l=>l.length))*70+50);
  const fitWidth=n.layers.length-1>3,fitHeight=layers.some(layer=>layer.length>4),large=fitWidth||fitHeight;
  const scale=naturalSize?1:Math.min(1,fitWidth&&extent.width>0?extent.width/width:1,fitHeight&&extent.height>0?extent.height/height:1);
  const positions=new Map(layers.flatMap((layer,l)=>layer.map((node,j)=>[node.id,{x:55+l*110,y:50+j*(height-100)/Math.max(1,layer.length-1)}] as const)));
  const selected=snapshot.session.selectedNetworkId;
  function activate(id:string){store.selectNetwork(id);}
  return <div className="network-diagram" data-network-id={n.id} aria-busy={calculation?.phase==='waiting'}>
    <p role="status" className={frame&&calculation?.phase!=='waiting'?'visually-hidden':undefined}>{calculation?.phase==='waiting'?'Оновлюється — показано попередній кадр.':frame?'Значення поточного вектора входів.':'Очікування обчислення мережі.'}</p>
    <details className="network-legend"><summary>Як читати схему</summary><p>Стрілка: вхід → нейрон. Ваги підписано зі знаком; колір і товщина не кодують чисел. Підписи округлено до 6 значущих цифр; точні числа — в інспекторі. Натисніть нейрон або зв’язок, щоб обрати його параметри.</p></details>
    {large&&<div className="network-scale"><button type="button" aria-pressed={!naturalSize} onClick={()=>setNaturalSize(false)}>Вписати схему</button><button type="button" aria-pressed={naturalSize} onClick={()=>setNaturalSize(true)}>1:1</button></div>}
    <div className="network-svg-scroll" ref={viewport} data-fit-width={fitWidth} data-fit-height={fitHeight} data-network-scale={scale}><svg width={width*scale} height={height*scale} viewBox={`0 0 ${width} ${height}`} aria-label="Схема нейромережі" role="group">
      <defs><marker id="network-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="currentColor" /></marker></defs>
      {layers.map((_,l)=><text key={l} x={55+l*110} y="20" textAnchor="middle">{l===0?'Входи':l===layers.length-1?'Вихід':`Шар ${l}`}</text>)}
      {n.layers.flatMap(layer=>layer.neurons.flatMap(neuron=>neuron.weights.map(w=>{
        const a=positions.get(w.from)!,b=positions.get(neuron.id)!;
        return <g key={w.id} role="button" tabIndex={0} aria-pressed={selected===w.id} aria-label={`${neuronLabel(n,w.from)} → ${neuronLabel(n,neuron.id)}, weight ${w.value}`} data-network-edge={w.id}
          onClick={()=>activate(w.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate(w.id);}}}>
          <line className="network-edge-hit" x1={a.x+27} y1={a.y} x2={b.x-30} y2={b.y} />
          <line className={selected===w.id?'network-edge selected':'network-edge'} x1={a.x+27} y1={a.y} x2={b.x-30} y2={b.y} markerEnd="url(#network-arrow)" />
          <text x={a.x*.6+b.x*.4} y={a.y*.6+b.y*.4-5} textAnchor="middle">{w.value>=0?'+':''}{compactNumber(w.value)}</text>
        </g>;
      })))}
      {layers.flatMap(layer=>layer.map(node=>{
        const p=positions.get(node.id)!,input=n.inputs.find(i=>i.id===node.id),value=input?frame?.forward?.inputs[input.id]:undefined,activation=frame?.forward?.neurons[node.id]?.a;
        return <g key={node.id} role="button" tabIndex={0} aria-pressed={selected===node.id} aria-label={`Нейрон ${neuronLabel(n,node.id)}`} data-network-neuron={node.id}
          onClick={()=>activate(node.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate(node.id);}}}>
          <circle className={selected===node.id?'network-node selected':'network-node'} cx={p.x} cy={p.y} r="27" />
          <text x={p.x} y={p.y+4} textAnchor="middle">{neuronLabel(n,node.id)}</text>
          <text x={p.x} y={p.y+46} textAnchor="middle" className="network-node-value">{input?value===undefined?'—':compactNumber(value):activation?.ok?compactNumber(activation.value):displayNumber(activation)}</text>
        </g>;
      }))}
    </svg></div>
    <div className="network-outputs" data-network-outputs>{n.layers.at(-1)!.neurons.map(neuron=><output key={neuron.id} data-output-id={neuron.id}>{neuronLabel(n,neuron.id)} = {displayNumber(frame?.forward?.neurons[neuron.id]?.a)}</output>)}</div>
  </div>;
}
