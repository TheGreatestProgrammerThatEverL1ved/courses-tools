import {useEffect,useMemo,useState} from 'react';
import type {DocumentStore,StoreSnapshot} from '../../state/store.ts';
import {neuronLabel} from '../../network/bindings.ts';
import type {NetworkBinding} from '../../network/bindings.ts';
import {numericLiteral} from '../../calculator/scalar-literal.ts';
import {addLinked} from './NetworkControls.tsx';
import {ControlSection} from './ControlSection.tsx';

export function ParameterSliceControls({store,snapshot}:{store:DocumentStore;snapshot:StoreSnapshot}){
 const n=snapshot.document.network!;
 const selected=snapshot.document.items.find(i=>i.id===snapshot.session.selectedItemId),binding=selected?.kind==='math'?selected.binding:undefined;
 const bindingKey=JSON.stringify(binding);
 const outputs=n.layers.at(-1)!.neurons;
 const [parameter,setParameter]=useState(n.layers[0].neurons[0].bias.id),[result,setResult]=useState(outputs[0].id),[quantity,setQuantity]=useState<'a'|'loss'>('a'),[targets,setTargets]=useState<Record<string,string>>({}),[error,setError]=useState('');
 useEffect(()=>{
  if(binding?.networkId===n.id&&binding.parameterId){setParameter(binding.parameterId);setQuantity(binding.quantity==='loss'?'loss':'a');if(binding.quantity==='loss')setTargets(Object.fromEntries(binding.targets.map(t=>[t.neuronId,String(t.value)])));else setResult(binding.neuronId);}
 },[selected?.id,bindingKey,n.id]);
 const owner=useMemo(()=>{
  for(const layer of n.layers)for(const neuron of layer.neurons)
   if(neuron.bias.id===parameter||neuron.weights.some(w=>w.id===parameter))return {layer,neuron,parameterId:parameter};
  return {layer:n.layers[0],neuron:n.layers[0].neurons[0],parameterId:n.layers[0].neurons[0].bias.id};
 },[n,parameter]);
 const {parameterId}=owner;
 const resultLayer=n.layers.find(l=>l.neurons.some(neuron=>neuron.id===result))??n.layers.at(-1)!;
 const resultId=resultLayer.neurons.some(neuron=>neuron.id===result)?result:resultLayer.neurons[0].id;
 const layerLabel=(index:number)=>index===n.layers.length-1?'Вихідний шар':`Прихований шар ${index+1}`;
 const disabled=snapshot.history.transactionActive;
 function save(update:boolean){try{
  const b:NetworkBinding=quantity==='loss'?{networkId:n.id,parameterId,quantity:'loss',targets:outputs.map(o=>{const value=numericLiteral(targets[o.id]??'0');if(value===undefined)throw Error('Target має бути скінченним числом.');return {neuronId:o.id,value};})}:{networkId:n.id,parameterId,quantity:'a',neuronId:resultId};
  if(update&&selected)store.dispatch({type:'set-binding',id:selected.id,binding:b});else addLinked(store,b);
  setError('');
 }catch(e){setError((e as Error).message);}}
 return <ControlSection title="Параметр → нейрон / MSE" busy={disabled}>
  <fieldset disabled={disabled}>
   <label>X: шар<select aria-label="Шар параметра" value={owner.layer.id} onChange={e=>setParameter(n.layers.find(l=>l.id===e.target.value)!.neurons[0].bias.id)}>{n.layers.map((l,i)=><option key={l.id} value={l.id}>{layerLabel(i)}</option>)}</select></label>
   <label>X: нейрон<select aria-label="Нейрон параметра" value={owner.neuron.id} onChange={e=>setParameter(owner.layer.neurons.find(neuron=>neuron.id===e.target.value)!.bias.id)}>{owner.layer.neurons.map(neuron=><option key={neuron.id} value={neuron.id}>{neuronLabel(n,neuron.id)}</option>)}</select></label>
   <label>X: параметр<select aria-label="Параметр уздовж осі X" value={parameterId} onChange={e=>setParameter(e.target.value)}><option value={owner.neuron.bias.id}>bias = {owner.neuron.bias.value}</option>{owner.neuron.weights.map(w=><option key={w.id} value={w.id}>weight від {neuronLabel(n,w.from)} = {w.value}</option>)}</select></label>
   <label>Y: результат<select aria-label="Тип результату параметричного зрізу" value={quantity} onChange={e=>setQuantity(e.target.value as 'a'|'loss')}><option value="a">Нейрон після активації</option><option value="loss">MSE усіх виходів</option></select></label>
   {quantity==='a'&&<><label>Y: шар<select aria-label="Шар результату зрізу" value={resultLayer.id} onChange={e=>setResult(n.layers.find(l=>l.id===e.target.value)!.neurons[0].id)}>{n.layers.map((l,i)=><option key={l.id} value={l.id}>{layerLabel(i)}</option>)}</select></label>
   <label>Y: нейрон<select aria-label="Результат параметричного зрізу" value={resultId} onChange={e=>setResult(e.target.value)}>{resultLayer.neurons.map(neuron=><option key={neuron.id} value={neuron.id}>{neuronLabel(n,neuron.id)} після активації</option>)}</select></label></>}
   {quantity==='loss'&&<><p>MSE = середнє (prediction − target)² по всіх виходах для поточних входів.</p>{outputs.map(o=><label key={o.id}>Target {neuronLabel(n,o.id)}<input aria-label={`Target ${neuronLabel(n,o.id)}`} value={targets[o.id]??'0'} onChange={e=>setTargets({...targets,[o.id]:e.target.value})} /></label>)}</>}
   <p>Входи фіксовані: {n.inputs.map(i=>`${neuronLabel(n,i.id)} = ${i.value}`).join('; ')}. Решта параметрів — поточні значення моделі. Зріз не змінює їх.</p>
   <button type="button" onClick={()=>save(false)}>Додати параметричний зріз</button>
   {binding?.parameterId&&<button type="button" onClick={()=>save(true)}>Оновити вибраний зріз</button>}
  </fieldset>
  {error&&<p role="alert">{error}</p>}
 </ControlSection>;
}
