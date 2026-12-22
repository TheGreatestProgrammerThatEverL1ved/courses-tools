import { ParameterSliceControls } from './ParameterSliceControls.tsx';
import { memo,useEffect, useState } from 'react';
import type { DocumentStore, StoreSnapshot } from '../../state/store.ts';
import { createMathItem } from '../../state/items.ts';
import { createNetwork } from '../../network/model.ts';
import type { Network } from '../../network/model.ts';
import { neuronLabel, bindingSource } from '../../network/bindings.ts';
import type { NetworkBinding } from '../../network/bindings.ts';
import { teachingNetwork, randomize } from '../../network/presets.ts';
import type { RandomSettings, RandomSpec } from '../../network/presets.ts';
import { ACTIVATIONS, ACTIVATION_NAMES } from '../../math/activations.ts';
import type { ActivationName } from '../../math/activations.ts';
import { ControlSection } from './ControlSection.tsx';
import { NumericControl } from './NumericControl.tsx';
import { numericLiteral } from '../../calculator/scalar-literal.ts';

export function addLinked(store:DocumentStore,binding:NetworkBinding){
  const old=store.getSnapshot().document.items.find(i=>i.kind==='math'&&i.binding?.networkId===binding.networkId&&bindingSource(i.binding)===bindingSource(binding));
  if(old){store.selectItem(old.id);return;}
  const item={...createMathItem(bindingSource(binding)),binding};store.dispatch({type:'add-items',items:[item]});store.selectItem(item.id);
}
function NetworkControlsView({store,snapshot}:{store:DocumentStore;snapshot:StoreSnapshot}){
  const n=snapshot.document.network,[error,setError]=useState('');
  const [shape,setShape]=useState<{inputs:string;hidden:string;outputs:string}|null>(null);
  const settings=snapshot.document.initialization;
  const asDraft=()=>({weights:{...settings.weights,scale:String(settings.weights.scale),offset:String(settings.weights.offset)},biases:{...settings.biases,scale:String(settings.biases.scale),offset:String(settings.biases.offset)}});
  const [specs,setSpecs]=useState(asDraft);
  useEffect(()=>setSpecs(asDraft()),[settings.weights.distribution,settings.weights.scale,settings.weights.offset,settings.biases.distribution,settings.biases.scale,settings.biases.offset,snapshot.versions.documentEpoch]);
  const disabled=snapshot.history.transactionActive;
  function perform(action:()=>void){try{action();setError('');}catch(e){setError((e as Error).message);}}
  function install(network:Network){
    const binding:NetworkBinding={networkId:network.id,neuronId:network.layers.at(-1)!.neurons[0].id,quantity:'a'};
    store.dispatch({type:'batch',commands:[{type:'set-network',network},{type:'add-items',items:[{...createMathItem(bindingSource(binding)),binding}]}]});
    store.selectNetwork(binding.neuronId);setShape(null);
  }
  function preset(hidden:readonly number[],teaching=false){perform(()=>install(teaching?teachingNetwork():createNetwork(1,hidden,1)));}
  const sizes=n?{inputs:String(n.inputs.length),hidden:n.layers.slice(0,-1).map(l=>l.neurons.length).join(', '),outputs:String(n.layers.at(-1)!.neurons.length)}:{inputs:'1',hidden:'2',outputs:'1'};
  return <div className="network-controls">
    <ControlSection title="Архітектура" busy={disabled} open={!n}>
      <fieldset disabled={disabled}>
        <label>Кількість входів<input aria-label="Кількість входів" value={(shape??sizes).inputs} onChange={e=>setShape({...shape??sizes,inputs:e.target.value})} /></label>
        <label>Приховані шари (через кому; порожньо — без них)<input aria-label="Приховані шари" value={(shape??sizes).hidden} onChange={e=>setShape({...shape??sizes,hidden:e.target.value})} /></label>
        <label>Кількість виходів<input aria-label="Кількість виходів" value={(shape??sizes).outputs} onChange={e=>setShape({...shape??sizes,outputs:e.target.value})} /></label>
        <button className="button-primary" onClick={()=>perform(()=>{const draft=shape??sizes;
          const inputs=numericLiteral(draft.inputs),outputs=numericLiteral(draft.outputs),hidden=draft.hidden.trim()?draft.hidden.split(',').map(s=>numericLiteral(s)):[];
          if(inputs===undefined||outputs===undefined||hidden.some(v=>v===undefined))throw Error('Введіть цілі розміри шарів.');
          if(n)store.dispatch({type:'resize-network',inputs,hidden:hidden as number[],outputs});
          else install(createNetwork(inputs,hidden as number[],outputs));
          setShape(null);
        })}>{n?'Застосувати архітектуру':'Створити мережу'}</button>
        <details className="control-explanation"><summary>Що зміниться</summary><p>Зберігаються вцілілі входи, початкові приховані шари й вихідний шар. Нові weights = 1, biases та inputs = 0. Видалені ID не використовуються повторно.</p></details>
        {n&&<button className="button-danger" onClick={()=>perform(()=>{store.dispatch({type:'set-network'});setShape(null);})}>Видалити мережу</button>}
      </fieldset>
      <details className="network-presets"><summary>Нова мережа з пресету</summary>
        <p>Замінює поточну мережу новою. Попередні пов’язані рядки залишаються з позначкою missing-source; скасування відновлює джерело.</p>
        <fieldset disabled={disabled}><button onClick={()=>preset([2])}>Створити 1–2–1</button><button onClick={()=>preset([2,2])}>Створити 1–2–2–1</button><button onClick={()=>preset([2],true)}>Контрольний приклад</button></fieldset>
      </details>
    </ControlSection>
    {n&&<>
      <ControlSection title="Активації шарів" busy={disabled}>
      <fieldset disabled={disabled}><legend className="visually-hidden">Активації шарів</legend>{n.layers.map((l,index)=><label key={l.id}>{index===n.layers.length-1?'Вихідний шар':`Прихований шар ${index+1}`}<select aria-label={`Активація шару ${index+1}`} value={l.activation} onChange={e=>perform(()=>{store.dispatch({type:'network-activation',layerId:l.id,activation:e.target.value as ActivationName});})}>
        {ACTIVATION_NAMES.map(name=><option key={name} value={name}>{ACTIVATIONS[name].label}</option>)}</select></label>)}</fieldset></ControlSection>
      <ControlSection title="Поточні входи" busy={disabled}><fieldset><legend className="visually-hidden">Поточні входи</legend>{n.inputs.map((input,index)=><NumericControl key={input.id} parameter={input} label={`x${index+1}`} store={store} />)}</fieldset></ControlSection>
      <ControlSection title="Зріз і виходи на графіку" busy={disabled}><fieldset disabled={disabled}><legend className="visually-hidden">Зріз і виходи на графіку</legend>
        <label>Вхід уздовж осі x<select aria-label="Змінний вхід зрізу" value={n.sweepInputId} onChange={e=>perform(()=>{store.dispatch({type:'network-sweep',id:e.target.value});})}>
          {n.inputs.map((input,index)=><option key={input.id} value={input.id}>x{index+1}</option>)}</select></label>
        <p data-slice-label>2D-зріз: {neuronLabel(n,n.sweepInputId)} змінюється вздовж осі x; {n.inputs.filter(i=>i.id!==n.sweepInputId).map(i=>`${neuronLabel(n,i.id)} = ${i.value}`).join('; ')||'інших входів немає'}. Точка відповідає поточному вектору входів.</p>
        {n.layers.at(-1)!.neurons.map(neuron=>{const item=snapshot.document.items.find(i=>i.kind==='math'&&i.binding?.networkId===n.id&&i.binding.neuronId===neuron.id&&i.binding.quantity==='a'&&!i.binding.parameterId);return <label key={neuron.id}><input type="checkbox" aria-label={`Показати ${neuronLabel(n,neuron.id)}`} checked={item?.kind==='math'&&item.visible||false} onChange={e=>perform(()=>{
          if(item)store.dispatch({type:'set-expression-visible',id:item.id,visible:e.target.checked});else addLinked(store,{networkId:n.id,neuronId:neuron.id,quantity:'a'});
        })} />{neuronLabel(n,neuron.id)}</label>;})}
      </fieldset></ControlSection>
      <ParameterSliceControls key={n.id} store={store} snapshot={snapshot} />
      <ControlSection title="Випадкові параметри" busy={disabled}><fieldset disabled={disabled}>
        {(['weights','biases'] as const).map(kind=><div key={kind}><h3>{kind}</h3><label>Розподіл<select aria-label={`Розподіл ${kind}`} value={specs[kind].distribution} onChange={e=>setSpecs({...specs,[kind]:{...specs[kind],distribution:e.target.value as RandomSpec['distribution']}})}><option value="uniform">Uniform [−1,1)</option><option value="normal">Normal (0,1)</option></select></label>
          {(['scale','offset'] as const).map(key=><label key={key}>{key}<input aria-label={`${key} ${kind}`} value={specs[kind][key]} onChange={e=>setSpecs({...specs,[kind]:{...specs[kind],[key]:e.target.value}})} /></label>)}</div>)}
        <p>Нове значення = offset + scale × вибірка. Входи та активації зберігаються.</p>
        <button onClick={()=>perform(()=>{const settings={} as Record<'weights'|'biases',RandomSpec>;
          for(const kind of ['weights','biases'] as const){const scale=numericLiteral(specs[kind].scale),offset=numericLiteral(specs[kind].offset);if(scale===undefined||offset===undefined)throw Error('Введіть скінченні scale й offset.');settings[kind]={distribution:specs[kind].distribution as RandomSpec['distribution'],scale,offset};}
          store.dispatch({type:'batch',commands:[{type:'network-initialization',settings:settings as RandomSettings},{type:'set-network',network:randomize(n,settings as RandomSettings)}]});
        })}>Рандомізувати параметри</button>
      </fieldset></ControlSection>
    </>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

export const NetworkControls=memo(NetworkControlsView,(a,b)=>a.store===b.store&&a.snapshot.document.network===b.snapshot.document.network&&a.snapshot.document.items===b.snapshot.document.items&&JSON.stringify(a.snapshot.document.initialization)===JSON.stringify(b.snapshot.document.initialization)&&a.snapshot.versions.documentEpoch===b.snapshot.versions.documentEpoch&&a.snapshot.session.selectedItemId===b.snapshot.session.selectedItemId&&a.snapshot.session.selectedNetworkId===b.snapshot.session.selectedNetworkId&&a.snapshot.history.transactionActive===b.snapshot.history.transactionActive);
