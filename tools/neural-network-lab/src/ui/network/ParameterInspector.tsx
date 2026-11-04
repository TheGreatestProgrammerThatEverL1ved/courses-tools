import { useState } from 'react';
import type { DocumentStore, StoreSnapshot } from '../../state/store.ts';
import type { PlotDisplay } from '../../plot/session.ts';
import { bindingFormula, neuronLabel } from '../../network/bindings.ts';
import { NumericControl } from './NumericControl.tsx';
import { addLinked } from './NetworkControls.tsx';
import { displayNumber } from './NetworkDiagram.tsx';
import { ControlSection } from './ControlSection.tsx';

type Props = {store:DocumentStore;snapshot:StoreSnapshot;calculation?:PlotDisplay;expanded?:boolean};
export function ParameterInspector(props:Props){
  if(props.expanded)return <ParameterInspectorContent {...props} />;
  const {snapshot}=props,n=snapshot.document.network,selected=snapshot.session.selectedNetworkId;
  const node=n?.inputs.find(i=>i.id===selected)??n?.layers.flatMap(l=>l.neurons).find(i=>i.id===selected||i.bias.id===selected||i.weights.some(w=>w.id===selected));
  const name=n&&node?neuronLabel(n,node.id):'оберіть об’єкт';
  return <ControlSection title={`Параметри · ${name}`} busy={snapshot.history.transactionActive} open={props.expanded} className="parameter-section">
    <ParameterInspectorContent {...props} />
  </ControlSection>;
}
function ParameterInspectorContent({store,snapshot,calculation}:Props){
  const [error,setError]=useState('');
  const n=snapshot.document.network,selected=snapshot.session.selectedNetworkId;
  if(!n)return <p>Нейромережу ще не створено. Поки немає об’єктів для перегляду.</p>;
  const input=n.inputs.find(i=>i.id===selected);
  if(input)return <NumericControl store={store} parameter={input} label={neuronLabel(n,input.id)} />;
  const layer=n.layers.find(l=>l.neurons.some(neuron=>neuron.id===selected||neuron.bias.id===selected||neuron.weights.some(w=>w.id===selected))),neuron=layer?.neurons.find(neuron=>neuron.id===selected||neuron.bias.id===selected||neuron.weights.some(w=>w.id===selected));
  if(!neuron||!layer)return <p>Оберіть нейрон або зв’язок на схемі чи linked-рядок у панелі «Функції».</p>;
  const frame=calculation?.network?.networkId===n.id?calculation.network:undefined,values=frame?.forward;
  const weight=neuron.weights.find(w=>w.id===selected);
  return <div className="parameter-inspector">
    <h3>{neuronLabel(n,neuron.id)}</h3>
    {calculation?.phase==='waiting'?<p role="status">Оновлюється. Попередні z/a не є результатом нових параметрів.</p>:<p className="neuron-values">z = {displayNumber(values?.neurons[neuron.id]?.z)} · a = {displayNumber(values?.neurons[neuron.id]?.a)}</p>}
    <details className="neuron-calculation"><summary>Розрахунок і формула</summary>
    {calculation?.phase!=='waiting'&&<>
      <p data-neuron-substitution>z = {neuron.weights.map(w=>`(${w.value}) × (${n.inputs.some(i=>i.id===w.from)?values?.inputs[w.from]??'—':displayNumber(values?.neurons[w.from]?.a)})`).join(' + ')} + ({neuron.bias.value}) = {displayNumber(values?.neurons[neuron.id]?.z)}</p>
      <p>a = {layer.activation}(z) = {displayNumber(values?.neurons[neuron.id]?.a)}</p>
    </>}
    <p>{bindingFormula(n,{networkId:n.id,neuronId:neuron.id,quantity:'a'})}</p>
    {weight&&<p>Початок: {neuronLabel(n,weight.from)} → кінець: {neuronLabel(n,neuron.id)}; weight = {weight.value}</p>}
    </details>
    {(weight?[weight]:neuron.weights).map(w=><NumericControl key={w.id} store={store} parameter={w} label={`w ${neuronLabel(n,w.from)} → ${neuronLabel(n,neuron.id)}`} />)}
    {!weight&&<NumericControl store={store} parameter={neuron.bias} label={`bias ${neuronLabel(n,neuron.id)}`} />}
    <fieldset disabled={snapshot.history.transactionActive}><legend>Пов’язані формули</legend>{(['z','a'] as const).map(quantity=><button key={quantity} onClick={()=>{try{addLinked(store,{networkId:n.id,neuronId:neuron.id,quantity});setError('');}catch(e){setError((e as Error).message);}}}>Додати {quantity==='z'?'z':neuronLabel(n,neuron.id)}(x)</button>)}</fieldset>
    {error&&<p role="alert">{error}</p>}
  </div>;
}
