import { copyCoordinates } from '../plot/coordinates/settings.ts';
import type { CoordinateSettings } from '../plot/coordinates/settings.ts';
import { createUuid } from '../ids.ts';
import { copyRandomSettings, defaultRandomSettings } from '../network/initialization.ts';
import type { RandomSettings } from '../network/initialization.ts';
import { copyNetwork } from '../network/model.ts';
import type { Network } from '../network/model.ts';
import { copyItems, createMathItem, mathItems, PRIMARY_ITEM_ID } from './items.ts';
import type { CalculatorItem } from './items.ts';
import { defaultCurveLabel } from '../plot/curve-label.ts';
import type { CurveLabel } from '../plot/curve-label.ts';
import { defaultCurveStyle } from '../plot/styles.ts';
import { defaultPointStyle } from '../plot/styles.ts';
import type { PointStyle } from '../plot/styles.ts';
import type { CurveStyle } from '../plot/styles.ts';
import { defaultPointLabel } from '../plot/point-label.ts';
import type { PointLabel } from '../plot/point-label.ts';
import { copyInteraction } from '../interaction/model.ts';
import type { InteractionSettings } from '../interaction/model.ts';
import { copyImagePlacements } from '../resources/images.ts';
import type { ImagePlacement } from '../resources/images.ts';

declare const entityIdBrand: unique symbol;
export type EntityId = string & { readonly [entityIdBrand]: true };

// Числові записи E1.2, без архітектури мережі, AST чи persistence-схеми.
export type NumericEntity = Readonly<{
  id: EntityId;
  kind: 'parameter' | 'input';
  label: string;
  value: number;
  visible: boolean;
}>;

export type Viewport = Readonly<{ xMin: number; xMax: number; yMin: number; yMax: number; coordinates?: CoordinateSettings }>;
export const defaultViewport: Viewport = Object.freeze({ xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
export type LabDocument = Readonly<{
  initialization: RandomSettings;
  network?: Network;
  entities: readonly NumericEntity[];
  items: readonly CalculatorItem[];
  viewport: Viewport;
  complexMode?: true;
  interaction?: InteractionSettings;
  images?: readonly ImagePlacement[];
  expressionSource: string;
  expressionVisible: boolean;
  curveStyle: CurveStyle;
  pointStyle: PointStyle;
  pointLabel: PointLabel;
  curveLabel: CurveLabel;
}>;

export type LabDocumentInput = LabDocument | Omit<LabDocument,'items'> | (Pick<LabDocument,'items'|'entities'|'viewport'|'network'|'complexMode'|'interaction'|'images'> & Partial<Pick<LabDocument,'initialization'>>);

export function createNumericEntity(
  data: Pick<NumericEntity, 'kind' | 'label' | 'value'>,
): NumericEntity {
  const entity = { ...data, id: createUuid() as EntityId, visible: true };
  validateEntity(entity);
  return Object.freeze(entity);
}

export function createEmptyDocument(): LabDocument {
  return copyDocument({ entities: [], viewport: defaultViewport, items:[createMathItem('',PRIMARY_ITEM_ID)] });
}

function validateEntity(entity: NumericEntity): void {
  if (typeof entity.id !== 'string' || !entity.id.trim()) throw new Error('Потрібен ID сутності.');
  if (entity.kind !== 'parameter' && entity.kind !== 'input') throw new Error('Невідомий тип сутності.');
  if (typeof entity.label !== 'string' || typeof entity.visible !== 'boolean') {
    throw new Error('Некоректні дані відображення.');
  }
  if (!Number.isFinite(entity.value)) throw new Error('Значення має бути скінченним числом.');
}

// Копія на межі store: caller не отримує змоги змінити snapshot своїми посиланнями.
// Це перевірка внутрішнього типізованого API, не валідатор зовнішнього файла E5.
export function copyDocument(document: LabDocumentInput): LabDocument {
  // Normalize the former single-row construction API once. Stored documents
  // contain only items; legacy properties below are nonenumerable read views.
  const projected=['expressionSource','expressionVisible','curveStyle','pointStyle','pointLabel','curveLabel'] as const;
  let items:readonly CalculatorItem[]=('items' in document?document.items:undefined)??[createMathItem('',PRIMARY_ITEM_ID)];
  const patch:Record<string,unknown>={};
  for(const key of projected){const d=Object.getOwnPropertyDescriptor(document,key);if(d&&'value' in d)patch[key==='expressionSource'?'source':key==='expressionVisible'?'visible':key]=d.value;}
  if(Object.keys(patch).length){const first=items.find(i=>i.kind==='math');
    if(first)items=items.map(i=>i===first?{...i,...patch} as CalculatorItem:i);
    else items=[...items,{...createMathItem('',PRIMARY_ITEM_ID),...patch} as CalculatorItem];
  }
  items=copyItems(items);
  const ids = new Set<EntityId>();
  const entities = document.entities.map(entity => {
    validateEntity(entity);
    if (ids.has(entity.id)) throw new Error('ID сутностей мають бути унікальними.');
    ids.add(entity.id);
    return Object.freeze({
      id: entity.id, kind: entity.kind, label: entity.label, value: entity.value, visible: entity.visible,
    });
  });
  const { xMin, xMax, yMin, yMax } = document.viewport;
  const coordinates = document.viewport.coordinates === undefined ? undefined : copyCoordinates(document.viewport.coordinates);
  if (coordinates?.x.scale === 'log' && xMin <= 0 || coordinates?.y.scale === 'log' && yMin <= 0) throw Error('Логарифмічна вісь потребує додатних меж.');
  if (![xMin, xMax, yMin, yMax].every(Number.isFinite) || xMin >= xMax || yMin >= yMax) {
    throw new Error('Область графіка потребує скінченних упорядкованих меж.');
  }
  const mode=Object.getOwnPropertyDescriptor(document,'complexMode');
  if(mode&&(!('value'in mode)||mode.value!==true))throw Error('Некоректний комплексний режим.');
  const interaction=document.interaction===undefined?undefined:copyInteraction(document.interaction);
  const images=document.images===undefined?undefined:copyImagePlacements(document.images);
  const result={initialization:copyRandomSettings('initialization' in document&&document.initialization?document.initialization:defaultRandomSettings),...('network' in document&&document.network?{network:copyNetwork(document.network)}:{}),entities:Object.freeze(entities),viewport:Object.freeze({xMin,xMax,yMin,yMax,...(coordinates?{coordinates}:{})}),items,...(mode?{complexMode:true as const}:{}),...(interaction?{interaction}:{}),...(images?.length?{images}:{})};
  const first=()=>mathItems(result)[0];
  const views={expressionSource:()=>first()?.source??'',expressionVisible:()=>first()?.visible??true,
    curveStyle:()=>first()?.curveStyle??defaultCurveStyle,pointStyle:()=>first()?.pointStyle??defaultPointStyle,
    pointLabel:()=>first()?.pointLabel??defaultPointLabel,curveLabel:()=>first()?.curveLabel??defaultCurveLabel};
  Object.defineProperties(result,Object.fromEntries(Object.entries(views).map(([key,get])=>[key,{get,enumerable:false}])));
  return Object.freeze(result) as LabDocument;
}

export function requireEntity(document: LabDocument, id: EntityId): NumericEntity {
  const entity = document.entities.find(item => item.id === id);
  if (!entity) throw new Error(`Сутність ${id} відсутня.`);
  return entity;
}

// Порядок/підписи/видимість не входять до математичної проєкції.
export function compareDocuments(before: LabDocument, after: LabDocument) {
  if (before === after) return { changed: false, math: false, input: false, viewport: false };
  const previous = new Map(before.entities.map(entity => [entity.id, entity]));
  const numericChanged = (kind: NumericEntity['kind']) => {
    const oldItems = before.entities.filter(entity => entity.kind === kind);
    const newItems = after.entities.filter(entity => entity.kind === kind);
    return oldItems.length !== newItems.length || newItems.some(entity => {
      const old = previous.get(entity.id);
      return old?.kind !== entity.kind || !Object.is(old.value, entity.value);
    });
  };
  const viewport = (['xMin', 'xMax', 'yMin', 'yMax'] as const)
    .some(key => !Object.is(before.viewport[key], after.viewport[key])) || JSON.stringify(before.viewport.coordinates)!==JSON.stringify(after.viewport.coordinates);
  const networkChanged=before.network!==after.network&&JSON.stringify(before.network)!==JSON.stringify(after.network);
  const networkMath=(n:Network|undefined)=>n?{...n,inputs:n.inputs.map(i=>({id:i.id,value:i.id===n.sweepInputId?0:i.value})),layers:n.layers.map(l=>({...l,neurons:l.neurons.map(neuron=>({...neuron,bias:{id:neuron.bias.id,value:neuron.bias.value},weights:neuron.weights.map(w=>({id:w.id,from:w.from,value:w.value}))}))}))}:null;
  const complexChanged=before.complexMode!==after.complexMode;
  const changed = complexChanged || JSON.stringify(before.interaction)!==JSON.stringify(after.interaction)||JSON.stringify(before.images)!==JSON.stringify(after.images)||JSON.stringify(before.initialization)!==JSON.stringify(after.initialization) || networkChanged || viewport || JSON.stringify(before.items)!==JSON.stringify(after.items)
    || before.entities.length!==after.entities.length||after.entities.some((entity,index)=>{
      const old=before.entities[index];return old?.id!==entity.id||old.kind!==entity.kind||old.label!==entity.label||!Object.is(old.value,entity.value)||old.visible!==entity.visible;
    });
  const projection=(d:LabDocument)=>mathItems(d).filter(i=>i.source.trim()).map(i=>[i.id,i.source,i.binding,i.legacySyntax,i.preStatistics,i.parameterBounds,i.sliderBounds,i.shuffleOrders,i.randomSamples,i.connectPoints,i.featureBinding,i.presentation] as const).sort((a,b)=>a[0].localeCompare(b[0]));
  const tables=(d:LabDocument)=>d.items.filter(i=>i.kind==='table').map(({id,rowIds,columns,shuffleOrders,randomSamples})=>
     [id,rowIds,shuffleOrders,randomSamples,columns.map(({id,symbol,formula,cells,plotId,connectPoints,presentation,preStatistics})=>[id,symbol,formula,cells,plotId,connectPoints,presentation,preStatistics])]);
  return { changed, math:complexChanged||(before.viewport.coordinates?.angle??'radians')!==(after.viewport.coordinates?.angle??'radians')||networkChanged&&JSON.stringify(networkMath(before.network))!==JSON.stringify(networkMath(after.network))||JSON.stringify(projection(before))!==JSON.stringify(projection(after))||JSON.stringify(tables(before))!==JSON.stringify(tables(after))||numericChanged('parameter'),input:numericChanged('input')||before.network?.inputs.some(i=>i.id===before.network?.sweepInputId&&i.value!==after.network?.inputs.find(next=>next.id===i.id)?.value)===true,viewport };

}
