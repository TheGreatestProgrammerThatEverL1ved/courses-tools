import type {PresentationSources} from '../plot/presentation/model.ts';
import {copyTable,duplicateTable} from '../calculator/tables/model.ts';
import type {TableItem} from '../calculator/tables/model.ts';
import {copyFeatureBinding,remapFeatureBranches} from '../math/analysis/feature-binding.ts';
import {remapShuffleOrders} from '../math/shuffle-orders.ts';
import type {ShuffleOrders} from '../math/shuffle-orders.ts';
import {copyRandomSamples} from '../math/analysis/random-state.ts';
import type {RandomSamples} from '../math/analysis/random-state.ts';
import type { SliderBounds } from '../calculator/sliders/bounds.ts';
import type { ParameterBounds } from '../plot/coordinates/parameter-bounds.ts';
import { createUuid } from '../ids.ts';
import { copyRandomSettings } from '../network/initialization.ts';
import type { RandomSettings } from '../network/initialization.ts';
import { copyNetwork, resizeNetwork, setNetworkValue, setNetworkSlider } from '../network/model.ts';
import type { Network } from '../network/model.ts';
import type { ActivationName } from '../math/activations.ts';
import type { NetworkBinding } from '../network/bindings.ts';
import { bindingFormula, bindingSource } from '../network/bindings.ts';
import { createMathItem } from './items.ts';
import { scalarLiteral, scalarSource } from '../calculator/scalar-literal.ts';
import { requireItem, requireMathItem, mathItems } from './items.ts';
import type { CalculatorItem, MathItem, SliderSettings } from './items.ts';
import type { CurveLabel } from '../plot/curve-label.ts';
import { copyDocument, requireEntity } from './document.ts';
import type { EntityId, LabDocument, NumericEntity, Viewport } from './document.ts';
import type { PointStyle } from '../plot/styles.ts';
import type { CurveStyle } from '../plot/styles.ts';
import type { PointLabel } from '../plot/point-label.ts';
import type { InteractionSettings } from '../interaction/model.ts';
import type { ImagePlacement } from '../resources/images.ts';
import type { ResourceAsset } from '../resources/store.ts';

export type DocumentCommand =
  | { readonly type:'set-interaction'; readonly settings:InteractionSettings }
  | { readonly type:'put-image'; readonly image:ImagePlacement; readonly asset?:ResourceAsset }
  | { readonly type:'remove-image'; readonly id:string }
  | { readonly type:'set-complex-mode'; readonly enabled:boolean }
  | { readonly type: 'network-initialization'; readonly settings:RandomSettings }
  | { readonly type: 'set-network'; readonly network?: Network }
  | { readonly type: 'resize-network'; readonly inputs:number; readonly hidden:readonly number[]; readonly outputs:number }
  | { readonly type: 'network-value'; readonly id:string; readonly value:number }
  | { readonly type: 'network-slider'; readonly id:string; readonly settings:SliderSettings }
  | { readonly type: 'network-activation'; readonly layerId:string; readonly activation:ActivationName }
  | { readonly type: 'network-sweep'; readonly id:string }
  | { readonly type: 'set-binding'; readonly id:string; readonly binding:NetworkBinding }
  | { readonly type: 'copy-linked'; readonly id:string }
  | {readonly type:'set-presentation';readonly id:string;readonly sources?:PresentationSources}
  | {readonly type:'set-table';readonly table:TableItem}
  | { readonly type: 'batch'; readonly commands:readonly DocumentCommand[] }
  | { readonly type: 'add'; readonly entity: NumericEntity }
  | { readonly type: 'delete'; readonly id: EntityId }
  | { readonly type: 'set-values'; readonly values: readonly Readonly<{ id: EntityId; value: number }>[] }
  | { readonly type: 'rename'; readonly id: EntityId; readonly label: string }
  | { readonly type: 'set-visible'; readonly id: EntityId; readonly visible: boolean }
  | { readonly type: 'reorder'; readonly ids: readonly EntityId[] }
  | { readonly type: 'set-viewport'; readonly viewport: Viewport }
  | { readonly type: 'add-items'; readonly items: readonly CalculatorItem[]; readonly afterId?: string }
  | { readonly type: 'delete-item'; readonly id: string }
  | { readonly type: 'duplicate-item'; readonly id: string }
  | { readonly type: 'reorder-items'; readonly ids: readonly string[] }
  | { readonly type: 'update-item'; readonly id: string; readonly patch: Partial<Pick<CalculatorItem,'parentId'>> & { readonly source?: string; readonly text?: string; readonly collapsed?: boolean } }
  | { readonly type:'set-parameter-bounds';readonly id:string;readonly bounds:ParameterBounds }
  | {readonly type:'set-point-connections';readonly id:string;readonly enabled:boolean}
  | {readonly type:'set-shuffle-orders';readonly id:string;readonly orders:ShuffleOrders}
  | {readonly type:'set-random-samples';readonly id:string;readonly samples:RandomSamples}
  | { readonly type:'set-slider-bounds';readonly id:string;readonly bounds:SliderBounds }
  | { readonly type: 'set-slider'; readonly id: string; readonly settings: SliderSettings }
  | { readonly type: 'set-item-value'; readonly id: string; readonly value: number }
  | { readonly type: 'set-item-values'; readonly updates:readonly Readonly<{id:string;value:number}>[] }
  | { readonly type: 'set-expression-visible'; readonly id?: string; readonly visible: boolean }
  | { readonly type: 'set-curve-label'; readonly id?: string; readonly label: CurveLabel }
  | { readonly type: 'set-point-label'; readonly id?: string; readonly label: PointLabel }
  | { readonly type: 'set-curve-style'; readonly id?: string; readonly style: CurveStyle }
  | { readonly type: 'set-point-style'; readonly id?: string; readonly style: PointStyle };

// Весь кандидат створюється/перевіряється до публікації; жодного запису в старий документ.
export function applyCommand(document: LabDocument, command: DocumentCommand): LabDocument {
  let network=document.network,initialization=document.initialization;
  const requireNetwork=()=>{if(!network)throw Error('Мережу не створено.');return network;};
  let entities = document.entities;
  let viewport = document.viewport;
  let complexMode=document.complexMode;
  let interaction=document.interaction,images=document.images;
  let items=document.items;
  function patchMath(id:string|undefined,patch:Partial<MathItem>){
    const item=id?requireMathItem(document,id):mathItems(document)[0];
    if(!item)throw Error('Потрібний математичний рядок.');
    items=items.map(i=>i.id===item.id?{...item,...patch}:i);
  }
  switch (command.type) {
    case 'set-interaction': interaction=command.settings;break;
    case 'put-image':
      images=[...(images??[]).map(image=>image.id===command.image.id?command.image:image),
        ...(!images?.some(image=>image.id===command.image.id)?[command.image]:[])];break;
    case 'remove-image': images=images?.filter(image=>image.id!==command.id);break;
    case 'set-complex-mode':
      if(typeof command.enabled!=='boolean')throw Error('Некоректний комплексний режим.');
      complexMode=command.enabled?true:undefined;break;
    case 'network-initialization':initialization=copyRandomSettings(command.settings);break;
    case 'set-network':network=command.network?copyNetwork(command.network):undefined;break;
    case 'resize-network':network=resizeNetwork(requireNetwork(),command.inputs,command.hidden,command.outputs);break;
    case 'network-value':network=setNetworkValue(requireNetwork(),command.id,command.value);break;
    case 'network-slider':network=setNetworkSlider(requireNetwork(),command.id,command.settings);break;
    case 'network-activation': {const n=requireNetwork();if(!n.layers.some(l=>l.id===command.layerId))throw Error('Шар відсутній.');network=copyNetwork({...n,layers:n.layers.map(l=>l.id===command.layerId?{...l,activation:command.activation}:l)});break;}
    case 'network-sweep':network=copyNetwork({...requireNetwork(),sweepInputId:command.id});break;
    case 'set-binding': {const item=requireMathItem(document,command.id);if(!item.binding)throw Error('Потрібний linked-рядок.');patchMath(command.id,{binding:command.binding,source:bindingSource(command.binding)});break;}
    case 'copy-linked': {const item=requireMathItem(document,command.id);if(!item.binding)throw Error('Потрібний linked-рядок.');const source='y='+bindingFormula(requireNetwork(),item.binding,true);items=[...items,createMathItem(source)];break;}
    case 'set-presentation':patchMath(command.id,{presentation:command.sources});break;
    case 'set-table':{if(requireItem(document,command.table.id).kind!=='table')throw Error('Потрібна таблиця.');const table=copyTable(command.table);items=items.map(i=>i.id===table.id?table:i);break;}
    case 'batch':return command.commands.reduce((doc,next)=>applyCommand(doc,next),document);
    case 'add':
      entities = [...entities, command.entity];
      break;
    case 'delete':
      requireEntity(document, command.id);
      entities = entities.filter(entity => entity.id !== command.id);
      break;
    case 'set-values': {
      const values = new Map<EntityId, number>();
      for (const update of command.values) {
        requireEntity(document, update.id);
        if (values.has(update.id)) throw new Error('Повторний ID у зміні значень.');
        if (!Number.isFinite(update.value)) throw new Error('Значення має бути скінченним числом.');
        values.set(update.id, update.value);
      }
      entities = entities.map(entity => values.has(entity.id)
        ? { ...entity, value: values.get(entity.id)! } : entity);
      break;
    }
    case 'rename':
      requireEntity(document, command.id);
      entities = entities.map(entity => entity.id === command.id ? { ...entity, label: command.label } : entity);
      break;
    case 'set-visible':
      requireEntity(document, command.id);
      entities = entities.map(entity => entity.id === command.id ? { ...entity, visible: command.visible } : entity);
      break;
    case 'reorder':
      if (command.ids.length !== entities.length || new Set(command.ids).size !== entities.length) {
        throw new Error('Порядок має містити кожний ID рівно один раз.');
      }
      entities = command.ids.map(id => requireEntity(document, id));
      break;
    case 'set-viewport':
      viewport = command.viewport;
      break;
    case 'set-expression-visible':
      patchMath(command.id,{visible:command.visible});
      break;
    case 'set-curve-label':
      patchMath(command.id,{curveLabel:command.label});
      break;
    case 'set-point-label':
      patchMath(command.id,{pointLabel:command.label});
      break;
    case 'set-point-style':
      patchMath(command.id,{pointStyle:command.style});
      break;
    case 'set-curve-style':
      patchMath(command.id,{curveStyle:command.style});
      break;
    case 'add-items': {
      const index=command.afterId===undefined?items.length:items.findIndex(i=>i.id===command.afterId)+1;
      if(command.afterId!==undefined&&!index)throw Error('Місце вставлення відсутнє.');
      items=[...items.slice(0,index),...command.items,...items.slice(index)];break;
    }
    case 'delete-item': {
      requireItem(document,command.id);const removed=new Set([command.id]);
      for(let changed=true;changed;){changed=false;for(const i of items)if(i.parentId&&removed.has(i.parentId)&&!removed.has(i.id)){removed.add(i.id);changed=true;}}
      items=items.filter(i=>!removed.has(i.id));break;
    }
    case 'duplicate-item': {
      const root=requireItem(document,command.id),descendants=new Set([root.id]);
      for(let changed=true;changed;){changed=false;for(const i of items)if(i.parentId&&descendants.has(i.parentId)&&!descendants.has(i.id)){descendants.add(i.id);changed=true;}}
      const selected=items.filter(i=>descendants.has(i.id));const ids=new Map(selected.map(i=>[i.id,createUuid()]));
      const copies=selected.map(i=>i.kind==='table'?duplicateTable(i,ids.get(i.id)!,i.parentId&&ids.has(i.parentId)?ids.get(i.parentId)!:i.parentId):({...i,id:ids.get(i.id)!,parentId:i.parentId&&ids.has(i.parentId)?ids.get(i.parentId)!:i.parentId,...(i.kind==='math'&&i.featureBinding?{featureBinding:copyFeatureBinding({...i.featureBinding,sources:i.featureBinding.sources.map(id=>ids.get(id)??id),...(i.featureBinding.branches?{branches:remapFeatureBranches(i.featureBinding.branches,ids)}:{})})}:{}),...(i.kind==='math'&&i.shuffleOrders?{shuffleOrders:remapShuffleOrders(i.shuffleOrders,ids)}:{})}));
      const index=items.indexOf(root)+1;items=[...items.slice(0,index),...copies,...items.slice(index)];break;
    }
    case 'reorder-items':
      if(command.ids.length!==items.length||new Set(command.ids).size!==items.length)throw Error('Порядок має містити кожний item рівно один раз.');
      items=command.ids.map(id=>requireItem(document,id));break;
    case 'update-item': {
      const item=requireItem(document,command.id);
      if('source' in command.patch&&item.kind==='math'&&(item.binding||item.featureBinding))throw Error('Жива формула змінюється через параметри моделі.');
      if('source' in command.patch&&item.kind!=='math'||('text' in command.patch&&(item.kind==='math'||item.kind==='table'))||('collapsed' in command.patch&&item.kind!=='folder'))throw Error('Властивість не відповідає типу item.');
      items=items.map(i=>i.id===command.id?{...i,...command.patch} as CalculatorItem:i);break;
    }
    case 'set-parameter-bounds':patchMath(command.id,{parameterBounds:command.bounds});break;
    case 'set-point-connections':if(typeof command.enabled!=='boolean')throw Error('Потрібне boolean з’єднання точок.');patchMath(command.id,{connectPoints:command.enabled?true:undefined});break;
    case 'set-shuffle-orders': {
      const owner=items.find(i=>i.kind==='table'&&i.columns.some(c=>c.id===command.id||c.plotId===command.id||c.cells.some(cell=>cell.id===command.id)));
      if(owner?.kind==='table')items=items.map(i=>i===owner?copyTable({...owner,shuffleOrders:[...(owner.shuffleOrders??[]).filter(entry=>entry.rowId!==command.id),{rowId:command.id,orders:command.orders}].sort((a,b)=>a.rowId.localeCompare(b.rowId))}):i);
      else patchMath(command.id,{shuffleOrders:command.orders});break;
    }
    case 'set-random-samples': {
      const key=Object.getOwnPropertyDescriptor(command,'id'),data=Object.getOwnPropertyDescriptor(command,'samples');
      if(!key||!('value' in key)||typeof key.value!=='string'||!key.value||!data||!('value' in data))throw Error('Некоректна команда збереження випадкової вибірки.');
      const id=key.value;
      const samples=copyRandomSamples(data.value);
      const owner=items.find(i=>i.kind==='table'&&i.columns.some(c=>c.id===id||c.plotId===id||c.cells.some(cell=>cell.id===id)));
      if(owner?.kind==='table'){
        const manifest=(owner.randomSamples??[]).filter(entry=>entry.rowId!==id);
        if(samples.length)manifest.push({rowId:id,samples});
        items=items.map(i=>i===owner?copyTable({...owner,randomSamples:manifest}):i);
      }else patchMath(id,{randomSamples:samples});
      break;
    }
    case 'set-slider-bounds':patchMath(command.id,{sliderBounds:command.bounds,slider:undefined});break;
    case 'set-slider':patchMath(command.id,{slider:command.settings,sliderBounds:undefined});break;
    case 'set-item-value':
    case 'set-item-values': {
      const sources=new Map<string,string>();
      for(const {id,value} of command.type==='set-item-value'?[command]:command.updates){
        const item=requireMathItem(document,id),literal=scalarLiteral(item.source);
        if(!literal||item.binding||item.featureBinding||!Number.isFinite(value)||sources.has(id))throw Error('Потрібне скінченне значення унікального числового scalar-визначення.');
        if(item.slider&&(value<item.slider.min||value>item.slider.max))throw Error('Значення поза межами слайдера.');
        // Numeric no-op should not rewrite the authored source/precision.
        sources.set(id,value===literal.value?item.source:scalarSource(literal.head,value));
      }
      items=items.map(i=>i.kind==='math'&&sources.has(i.id)?{...i,source:sources.get(i.id)!}:i);break;
    }
    default: {
      const unreachable: never = command;
      throw new Error(`Невідома команда: ${String(unreachable)}`);
    }
  }
  return copyDocument({ entities, viewport, items, network, initialization, interaction, images,...(complexMode?{complexMode}:{}) });
}
