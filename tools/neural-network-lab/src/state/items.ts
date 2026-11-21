import {copyPresentationSources,presentationSourceLength} from '../plot/presentation/model.ts';
import type {PresentationSources} from '../plot/presentation/model.ts';
import {copyTable,tableSourceLength,tableEntityIds} from '../calculator/tables/model.ts';
import type {TableItem} from '../calculator/tables/model.ts';
import {copyFeatureBinding,featureSource} from '../math/analysis/feature-binding.ts';
import type {FeatureBinding} from '../math/analysis/feature-binding.ts';
import {copyShuffleOrders,shuffleOrdersLength} from '../math/shuffle-orders.ts';
import type {ShuffleOrders} from '../math/shuffle-orders.ts';
import {copyRandomSamples,randomSamplesLength} from '../math/analysis/random-state.ts';
import type {RandomSamples} from '../math/analysis/random-state.ts';
import { copySliderBounds, sliderBoundsLength, copyResolvedSliderBounds } from '../calculator/sliders/bounds.ts';
import type { SliderBounds, ResolvedSliderBounds } from '../calculator/sliders/bounds.ts';
import { copyParameterBounds } from '../plot/coordinates/parameter-bounds.ts';
import type { ParameterBounds } from '../plot/coordinates/parameter-bounds.ts';
import {deeplyFrozenData} from './immutable-data.ts';
import { createUuid } from '../ids.ts';
import { isNetworkBinding, copyBinding } from '../network/bindings.ts';
import type { NetworkBinding } from '../network/bindings.ts';
import { copyCurveStyle, copyPointStyle, defaultCurveStyle, defaultPointStyle } from '../plot/styles.ts';
import type { CurveStyle, PointStyle } from '../plot/styles.ts';
import { copyCurveLabel, defaultCurveLabel } from '../plot/curve-label.ts';
import type { CurveLabel } from '../plot/curve-label.ts';
import { copyPointLabel, defaultPointLabel } from '../plot/point-label.ts';
import type { PointLabel } from '../plot/point-label.ts';
import { DOCUMENT_LIMITS } from '../calculator/limits.ts';

export type ItemId = string;
export type SliderSettings = ResolvedSliderBounds;
interface ItemBase { readonly id: ItemId; readonly parentId: ItemId | null }
export interface MathItem extends ItemBase {
  readonly presentation?:PresentationSources;
  readonly legacySyntax?: true;
  readonly preStatistics?: true;
  readonly featureBinding?:FeatureBinding;
  readonly parameterBounds?:ParameterBounds;
  readonly binding?: NetworkBinding;
  readonly kind: 'math'; readonly source: string; readonly visible: boolean;
  readonly curveStyle: CurveStyle; readonly pointStyle: PointStyle;
  readonly curveLabel: CurveLabel; readonly pointLabel: PointLabel;
  readonly slider?: SliderSettings;
  readonly sliderBounds?: SliderBounds;
  readonly shuffleOrders?:ShuffleOrders;
  readonly randomSamples?:RandomSamples;
  readonly connectPoints?:true;
}
export interface FolderItem extends ItemBase { readonly kind: 'folder'; readonly text: string; readonly collapsed: boolean }
export interface NoteItem extends ItemBase { readonly kind: 'note'; readonly text: string }
export type CalculatorItem = MathItem | FolderItem | NoteItem | TableItem;
export const PRIMARY_ITEM_ID = 'editor-expression';
export function createMathItem(source = '', id: ItemId = createUuid(), parentId: ItemId | null = null): MathItem {
  return Object.freeze({ id, parentId, kind: 'math', source, visible: true,
    curveStyle: defaultCurveStyle, pointStyle: defaultPointStyle, curveLabel: defaultCurveLabel, pointLabel: defaultPointLabel });
}
export function createTextItem(kind: 'folder' | 'note', text = '', parentId: ItemId | null = null): FolderItem | NoteItem {
  return Object.freeze({ id: createUuid(), parentId, kind, text, ...(kind === 'folder' ? { collapsed: false } : {}) }) as FolderItem | NoteItem;
}
const ownedSliders=new WeakSet<SliderSettings>();
export function copySlider(input: SliderSettings): SliderSettings {
  if(ownedSliders.has(input))return input;
  const s=copyResolvedSliderBounds(input);
  const result=Object.freeze({min:s.min,max:s.max,step:s.step});ownedSliders.add(result);return result;
}
const ownedItems=new WeakSet<readonly CalculatorItem[]>();
export function copyItems(input: readonly CalculatorItem[]): readonly CalculatorItem[] {
  if(ownedItems.has(input))return input;
  if(!Array.isArray(input))throw Error('Потрібний список items.');
  const ids=new Set<string>();let rows=0,length=0,cells=0,columns=0;
  const checkBudget=()=>{if(rows>DOCUMENT_LIMITS.maxRows||length>DOCUMENT_LIMITS.maxTotalSourceLength)throw Error('Перевищено чинний ліміт математичних рядків або source документа.');};
  const items=Array.from(input,raw=>{
     const samples=raw&&Object.getOwnPropertyDescriptor(raw,'randomSamples');
     if(samples&&!('value' in samples))throw Error('Accessor у збереженій випадковій вибірці.');
     const oldStatistics=raw&&Object.getOwnPropertyDescriptor(raw,'preStatistics');
     if(oldStatistics&&(!('value'in oldStatistics)||oldStatistics.value!==true))throw Error('Некоректний статистичний профіль.');
    const item={...raw};
    if(!item||typeof item.id!=='string'||!item.id.trim()||item.id.length>128||ids.has(item.id))throw Error('ID item має бути унікальним непорожнім рядком до 128 символів.');
    ids.add(item.id);if(item.parentId!==null&&typeof item.parentId!=='string')throw Error('Некоректна папка item.');
    const base={id:item.id,parentId:item.parentId};
    if(item.kind==='math') {
      rows++;if(typeof item.source!=='string'||typeof item.visible!=='boolean')throw Error('Некоректний mathematical item.');
      if(item.slider&&item.sliderBounds)throw Error('Статичні й залежні межі слайдера взаємовиключні.');
      const featureBinding=item.featureBinding===undefined?undefined:copyFeatureBinding(item.featureBinding);if(featureBinding&&(item.binding||item.legacySyntax||item.source!==featureSource(featureBinding)||item.slider||item.sliderBounds||item.parameterBounds))throw Error('Некоректне джерело live feature point.');
      const presentation=item.presentation===undefined?undefined:copyPresentationSources(item.presentation);
      const sliderBounds=item.sliderBounds?copySliderBounds(item.sliderBounds):undefined;
      const shuffleOrders=item.shuffleOrders===undefined?undefined:copyShuffleOrders(item.shuffleOrders);
      const randomSamples=samples?.value===undefined?undefined:copyRandomSamples(samples.value);
      length+=presentationSourceLength(presentation)+shuffleOrdersLength(shuffleOrders)+randomSamplesLength(randomSamples)+sliderBoundsLength(sliderBounds)+item.source.length+(item.parameterBounds?copyParameterBounds(item.parameterBounds).min.length+item.parameterBounds.max.length:0);
      checkBudget();
      if(item.binding&&!isNetworkBinding(item.binding))throw Error('Некоректна прив’язка мережі.');
      if(item.connectPoints!==undefined&&item.connectPoints!==true)throw Error('Некоректне з’єднання набору точок.');
      if(item.legacySyntax!==undefined&&item.legacySyntax!==true)throw Error('Некоректний синтаксичний профіль.');
       return Object.freeze({...base,...(presentation?{presentation}:{}),...(featureBinding?{featureBinding}:{}),...(item.legacySyntax?{legacySyntax:true as const}:{}),...(item.preStatistics?{preStatistics:true as const}:{}),...(item.binding?{binding:copyBinding(item.binding)}:{}),kind:'math' as const,...(item.parameterBounds?{parameterBounds:copyParameterBounds(item.parameterBounds)}:{}),source:item.source,visible:item.visible,
        curveStyle:copyCurveStyle({...item.curveStyle}),pointStyle:copyPointStyle({...item.pointStyle}),
        curveLabel:copyCurveLabel({...item.curveLabel}),pointLabel:copyPointLabel({...item.pointLabel}),...(item.slider?{slider:copySlider(item.slider)}:{}),...(sliderBounds?{sliderBounds}:{}),...(shuffleOrders?{shuffleOrders}:{}),...(randomSamples?.length?{randomSamples}:{}),...(item.connectPoints?{connectPoints:true as const}:{})});
    }
    if(item.kind==='table'){const table=copyTable(raw);rows+=table.columns.length-1;length+=tableSourceLength(table);checkBudget();columns+=table.columns.length;cells+=table.columns.reduce((n,c)=>n+c.cells.length,0);return table;}
    if((item.kind!=='folder'&&item.kind!=='note')||typeof item.text!=='string'||item.kind==='folder'&&typeof item.collapsed!=='boolean')throw Error('Некоректна папка або нотатка.');
    return Object.freeze({...base,kind:item.kind,text:item.text,...(item.kind==='folder'?{collapsed:item.collapsed}:{})}) as FolderItem | NoteItem;
  });
  if(cells>4096||columns>4096)throw Error('Перевищено бюджет комірок або стовпців документа.');
  for(const table of items.filter((i):i is TableItem=>i.kind==='table'))for(const id of tableEntityIds(table).slice(1)){if(ids.has(id))throw Error('ID таблиць мають бути унікальними в документі.');ids.add(id);}
  const byId=new Map(items.map(i=>[i.id,i]));
  for(const item of items){let parent=item.parentId;const seen=new Set([item.id]);while(parent!==null){
    const folder=byId.get(parent);if(!folder||folder.kind!=='folder'||seen.has(parent))throw Error('Папка відсутня або утворює цикл.');seen.add(parent);parent=folder.parentId;
  }}
  const result=Object.freeze(items);if(deeplyFrozenData(result))ownedItems.add(result);return result;
}
export function mathItems(document: {readonly items:readonly CalculatorItem[]}): readonly MathItem[] {
  return document.items.filter((item):item is MathItem=>item.kind==='math');
}
export function requireItem(document: {readonly items:readonly CalculatorItem[]},id:ItemId):CalculatorItem {
  const item=document.items.find(i=>i.id===id);if(!item)throw Error('Item відсутній.');return item;
}
export function requireMathItem(document: {readonly items:readonly CalculatorItem[]},id:ItemId):MathItem {
  const item=requireItem(document,id);if(item.kind!=='math')throw Error('Потрібний математичний рядок.');return item;
}
/** Preserve unrelated live MathLive drafts through document commands/history. */
export function preserveItemSources(before:readonly CalculatorItem[],current:readonly CalculatorItem[],restore:readonly ItemId[]=[]):readonly CalculatorItem[]{
  const live=new Map(current.filter((i):i is MathItem=>i.kind==='math').map(i=>[i.id,i.source]));
  let changed=false;const result=before.map(i=>{if(i.kind==='math'&&live.has(i.id)&&!restore.includes(i.id)&&i.source!==live.get(i.id)){changed=true;return {...i,source:live.get(i.id)!};}return i;});return changed?result:before;
}
