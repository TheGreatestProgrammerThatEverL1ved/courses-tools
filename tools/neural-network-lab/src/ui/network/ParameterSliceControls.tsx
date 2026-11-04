import {useEffect,useState} from 'react';
import type {DocumentStore,StoreSnapshot} from '../../state/store.ts';
import {parameterEntries,neuronLabel} from '../../network/bindings.ts';
import type {NetworkBinding} from '../../network/bindings.ts';
import {numericLiteral} from '../../calculator/scalar-literal.ts';
import {addLinked} from './NetworkControls.tsx';
import {ControlSection} from './ControlSection.tsx';

export function ParameterSliceControls({store,snapshot}:{store:DocumentStore;snapshot:StoreSnapshot}){
 const n=snapshot.document.network!;
 const selected=snapshot.document.items.find(i=>i.id===snapshot.session.selectedItemId),binding=selected?.kind==='math'?selected.binding:undefined;
 const bindingKey=JSON.stringify(binding);
 const entries=parameterEntries(n),outputs=n.layers.at(-1)!.neurons;
 const [parameter,setParameter]=useState(entries[0].parameter.id),[result,setResult]=useState(outputs[0].id),[targets,setTargets]=useState<Record<string,string>>({}),[error,setError]=useState('');
 useEffect(()=>{
  if(binding?.networkId===n.id&&binding.parameterId){setParameter(binding.parameterId);setResult(binding.quantity==='loss'?'loss':binding.neuronId);if(binding.quantity==='loss')setTargets(Object.fromEntries(binding.targets.map(t=>[t.neuronId,String(t.value)])));}
 },[selected?.id,bindingKey,n.id]);
 const parameterId=entries.some(e=>e.parameter.id===parameter)?parameter:entries[0].parameter.id;
 const resultId=result==='loss'||n.layers.some(l=>l.neurons.some(neuron=>neuron.id===result))?result:outputs[0].id;
 const disabled=snapshot.history.transactionActive;
 function save(update:boolean){try{
  const b:NetworkBinding=resultId==='loss'?{networkId:n.id,parameterId,quantity:'loss',targets:outputs.map(o=>{const value=numericLiteral(targets[o.id]??'0');if(value===undefined)throw Error('Target має бути скінченним числом.');return {neuronId:o.id,value};})}:{networkId:n.id,parameterId,quantity:'a',neuronId:resultId};
  if(update&&selected)store.dispatch({type:'set-binding',id:selected.id,binding:b});else addLinked(store,b);
  setError('');
 }catch(e){setError((e as Error).message);}}
 return <ControlSection title="Параметр → нейрон / MSE" busy={disabled}>
  <fieldset disabled={disabled}>
   <label>X: параметр<select aria-label="Параметр уздовж осі X" value={parameterId} onChange={e=>setParameter(e.target.value)}>{entries.map(e=><option key={e.parameter.id} value={e.parameter.id}>{e.label} = {e.parameter.value}</option>)}</select></label>
   <label>Y: результат<select aria-label="Результат параметричного зрізу" value={resultId} onChange={e=>setResult(e.target.value)}><option value="loss">MSE усіх виходів</option>{n.layers.flatMap(l=>l.neurons.map(neuron=><option key={neuron.id} value={neuron.id}>{neuronLabel(n,neuron.id)} після активації</option>))}</select></label>
   {resultId==='loss'&&<><p>MSE = середнє (prediction − target)² по всіх виходах для поточних входів.</p>{outputs.map(o=><label key={o.id}>Target {neuronLabel(n,o.id)}<input aria-label={`Target ${neuronLabel(n,o.id)}`} value={targets[o.id]??'0'} onChange={e=>setTargets({...targets,[o.id]:e.target.value})} /></label>)}</>}
   <p>Входи фіксовані: {n.inputs.map(i=>`${neuronLabel(n,i.id)} = ${i.value}`).join('; ')}. Решта параметрів — поточні значення моделі. Зріз не змінює їх.</p>
   <button type="button" onClick={()=>save(false)}>Додати параметричний зріз</button>
   {binding?.parameterId&&<button type="button" onClick={()=>save(true)}>Оновити вибраний зріз</button>}
  </fieldset>
  {error&&<p role="alert">{error}</p>}
 </ControlSection>;
}
