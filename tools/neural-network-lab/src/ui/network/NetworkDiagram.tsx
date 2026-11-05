import {memo,useMemo} from 'react';
import {diagramPositions,closestDiagramEdge} from '../../network/diagram-layout.ts';
import {useDiagramRaster} from './useDiagramRaster.ts';
import {LargeNetworkPicker} from './LargeNetworkPicker.tsx';
import type { DocumentStore, StoreSnapshot } from '../../state/store.ts';
import type { PlotDisplay } from '../../plot/session.ts';
import { neuronLabel } from '../../network/bindings.ts';
import type { Result } from '../../math/contract.ts';
import { NetworkViewport } from './NetworkViewport.tsx';
const compactNumber=(value:number)=>Number(value.toPrecision(6)).toString();
export const displayNumber=(value:Result<number>|undefined)=>!value?'—':value.ok?String(value.value):'недоступно';
function NetworkDiagramView({store,snapshot,calculation}:{store:DocumentStore;snapshot:StoreSnapshot;calculation?:PlotDisplay}){
  const n=snapshot.document.network;
  // Keep the hook owner mounted across empty/imported models.
  return n?<NetworkDiagramBody key={snapshot.versions.documentEpoch} store={store} snapshot={snapshot} calculation={calculation} />:<p className="empty-state">Створіть мережу в розділі «Архітектура» пульта.</p>;
}
function NetworkDiagramBody({store,snapshot,calculation}:{store:DocumentStore;snapshot:StoreSnapshot;calculation?:PlotDisplay}){
  const n=snapshot.document.network!;
  const large=n.layers.reduce((sum,l)=>sum+l.neurons.reduce((sum,node)=>sum+node.weights.length,0),0)>512;
  const raster=useDiagramRaster(n,large);
  const frame=calculation?.network?.networkId===n.id?calculation.network:undefined;
  const layers=useMemo(()=>[n.inputs,...n.layers.map(l=>l.neurons)],[n]),width=Math.max(330,layers.length*110),height=Math.max(180,Math.max(...layers.map(l=>l.length))*70+50);
  const fitWidth=n.layers.length-1>3,fitHeight=layers.some(layer=>layer.length>4);

  const positions=useMemo(()=>diagramPositions(n),[n]);
  const selected=snapshot.session.selectedNetworkId;
  function activate(id:string){store.selectNetwork(id);}
  return <div className="network-diagram" data-network-id={n.id} aria-busy={calculation?.phase==='waiting'||raster.pending} data-network-render={large?'raster':'svg'}>
    <p role="status" className={large?'network-preparation':frame&&calculation?.phase!=='waiting'?'visually-hidden':undefined} title={raster.error}>{raster.error??(raster.pending?'Готується схема…':calculation?.phase==='waiting'?'Оновлюється — показано попередній кадр.':frame?'Значення поточного вектора входів.':'Очікування обчислення мережі.')}</p>
    <details className="network-legend"><summary aria-label="Як читати схему" title="Як читати схему">?</summary><p>Стрілка: вхід → нейрон. Ваги підписано зі знаком; колір і товщина не кодують чисел. Підписи округлено до 6 значущих цифр; точні числа — в інспекторі. Натисніть нейрон або зв’язок, щоб обрати його параметри. Коліщатко масштабує навколо курсора; перетягування рухає схему. Один палець — рух, два — рух і масштаб. У фокусі схеми: стрілки — рух, +/− — масштаб, Home — вписати; Esc скасовує перетягування.</p></details>
    {large&&<>{raster.error&&<button type="button" onClick={raster.retry}>Повторити підготовку схеми</button>}<LargeNetworkPicker model={n} selected={selected} store={store} /></>}
    <NetworkViewport key={`${snapshot.versions.documentEpoch}:${n.id}:${width}:${height}`} width={width} height={height} fitWidth={fitWidth} fitHeight={fitHeight}>
      <defs><marker id="network-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="currentColor" /></marker></defs>
      {layers.map((_,l)=><text key={l} x={55+l*110} y="20" textAnchor="middle">{l===0?'Входи':l===layers.length-1?'Вихід':`Шар ${l}`}</text>)}
      {large?<>
        {raster.url&&<image data-network-raster href={raster.url} width={width} height={height} preserveAspectRatio="none" aria-label="Зв’язки нейромережі" onClick={event=>{
          const matrix=event.currentTarget.getScreenCTM();if(!matrix||!raster.result)return;
          const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
          const edge=closestDiagramEdge(raster.result.edges,point.x,point.y,8/Math.hypot(matrix.a,matrix.b));if(edge)activate(edge.id);
        }} />}
        {raster.result?.edges.filter(e=>e.id===selected).map(e=><g key={e.id} data-network-edge={e.id} aria-label={`weight ${e.value}`}><line className="network-edge selected" x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} /><text x={e.x1*.6+e.x2*.4-4.2} y={e.y1*.6+e.y2*.4-5} textAnchor="middle">{e.value>=0?'+':''}{e.value}</text></g>)}
      </>:n.layers.flatMap(layer=>layer.neurons.flatMap(neuron=>neuron.weights.map(w=>{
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
    </NetworkViewport>
    <div className="network-outputs" data-network-outputs role="region" aria-label="Виходи мережі" tabIndex={0}>{n.layers.at(-1)!.neurons.map(neuron=><output key={neuron.id} data-output-id={neuron.id}>{neuronLabel(n,neuron.id)} = {displayNumber(frame?.forward?.neurons[neuron.id]?.a)}</output>)}</div>
  </div>;
}

export const NetworkDiagram=memo(NetworkDiagramView,(a,b)=>a.store===b.store&&a.snapshot.document.network===b.snapshot.document.network&&a.snapshot.versions.documentEpoch===b.snapshot.versions.documentEpoch&&a.snapshot.session.selectedNetworkId===b.snapshot.session.selectedNetworkId&&a.calculation?.network===b.calculation?.network&&(a.calculation?.phase==='waiting')===(b.calculation?.phase==='waiting'));
