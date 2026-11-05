import {useMemo} from 'react';
import type {Network} from '../../network/model.ts';
import type {DocumentStore} from '../../state/index.ts';
import {neuronLabel} from '../../network/bindings.ts';
/** Bounded keyboard alternative to thousands of edge tab stops. */
export function LargeNetworkPicker({model:n,selected,store}:{model:Network;selected:string|null;store:DocumentStore}){
 const owner=useMemo(()=>{for(const layer of n.layers)for(const neuron of layer.neurons)if(neuron.id===selected||neuron.bias.id===selected||neuron.weights.some(w=>w.id===selected))return {layer,neuron};return {layer:n.layers[0],neuron:n.layers[0].neurons[0]};},[n,selected]);
 const current=selected&&(selected===owner.neuron.id||selected===owner.neuron.bias.id||owner.neuron.weights.some(w=>w.id===selected))?selected:owner.neuron.id;
 return <details className="network-legend network-picker"><summary>Обрати нейрон або зв’язок</summary>
  <label>Шар<select aria-label="Шар вибору на схемі" value={owner.layer.id} onChange={e=>store.selectNetwork(n.layers.find(l=>l.id===e.target.value)!.neurons[0].id)}>{n.layers.map((l,i)=><option key={l.id} value={l.id}>{i===n.layers.length-1?'Вихідний шар':`Прихований шар ${i+1}`}</option>)}</select></label>
  <label>Нейрон<select aria-label="Нейрон вибору на схемі" value={owner.neuron.id} onChange={e=>store.selectNetwork(e.target.value)}>{owner.layer.neurons.map(node=><option key={node.id} value={node.id}>{neuronLabel(n,node.id)}</option>)}</select></label>
  <label>Елемент<select aria-label="Елемент вибору на схемі" value={current} onChange={e=>store.selectNetwork(e.target.value)}><option value={owner.neuron.id}>Нейрон {neuronLabel(n,owner.neuron.id)}</option><option value={owner.neuron.bias.id}>bias = {owner.neuron.bias.value}</option>{owner.neuron.weights.map(w=><option key={w.id} value={w.id}>weight від {neuronLabel(n,w.from)} = {w.value}</option>)}</select></label>
 </details>;
}
