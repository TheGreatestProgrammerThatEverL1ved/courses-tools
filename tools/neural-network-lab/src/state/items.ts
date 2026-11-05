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
export interface SliderSettings { readonly min: number; readonly max: number; readonly step: number }
interface ItemBase { readonly id: ItemId; readonly parentId: ItemId | null }
export interface MathItem extends ItemBase {
  readonly binding?: NetworkBinding;
  readonly kind: 'math'; readonly source: string; readonly visible: boolean;
  readonly curveStyle: CurveStyle; readonly pointStyle: PointStyle;
  readonly curveLabel: CurveLabel; readonly pointLabel: PointLabel;
  readonly slider?: SliderSettings;
}
export interface FolderItem extends ItemBase { readonly kind: 'folder'; readonly text: string; readonly collapsed: boolean }
export interface NoteItem extends ItemBase { readonly kind: 'note'; readonly text: string }
export type CalculatorItem = MathItem | FolderItem | NoteItem;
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
  const s={min:input.min,max:input.max,step:input.step};
  if (![s.min,s.max,s.step].every(Number.isFinite) || !(s.min<s.max) || !(s.step>0)
    || !Number.isFinite(s.max-s.min) || s.step>s.max-s.min) throw Error('Слайдер потребує скінченних min < max і додатного step у межах діапазону.');
  const result=Object.freeze({min:s.min,max:s.max,step:s.step});ownedSliders.add(result);return result;
}
const ownedItems=new WeakSet<readonly CalculatorItem[]>();
export function copyItems(input: readonly CalculatorItem[]): readonly CalculatorItem[] {
  if(ownedItems.has(input))return input;
  if(!Array.isArray(input))throw Error('Потрібний список items.');
  const ids=new Set<string>();let rows=0,length=0;
  const items=Array.from(input,raw=>{
    const item={...raw};
    if(!item||typeof item.id!=='string'||!item.id.trim()||item.id.length>128||ids.has(item.id))throw Error('ID item має бути унікальним непорожнім рядком до 128 символів.');
    ids.add(item.id);if(item.parentId!==null&&typeof item.parentId!=='string')throw Error('Некоректна папка item.');
    const base={id:item.id,parentId:item.parentId};
    if(item.kind==='math') {
      rows++;if(typeof item.source!=='string'||typeof item.visible!=='boolean')throw Error('Некоректний mathematical item.');
      length+=item.source.length;
      if(item.binding&&!isNetworkBinding(item.binding))throw Error('Некоректна прив’язка мережі.');
      return Object.freeze({...base,...(item.binding?{binding:copyBinding(item.binding)}:{}),kind:'math' as const,source:item.source,visible:item.visible,
        curveStyle:copyCurveStyle({...item.curveStyle}),pointStyle:copyPointStyle({...item.pointStyle}),
        curveLabel:copyCurveLabel({...item.curveLabel}),pointLabel:copyPointLabel({...item.pointLabel}),...(item.slider?{slider:copySlider(item.slider)}:{})});
    }
    if((item.kind!=='folder'&&item.kind!=='note')||typeof item.text!=='string'||item.kind==='folder'&&typeof item.collapsed!=='boolean')throw Error('Некоректна папка або нотатка.');
    return Object.freeze({...base,kind:item.kind,text:item.text,...(item.kind==='folder'?{collapsed:item.collapsed}:{})}) as FolderItem | NoteItem;
  });
  if(rows>DOCUMENT_LIMITS.maxRows||length>DOCUMENT_LIMITS.maxTotalSourceLength)throw Error('Перевищено чинний ліміт математичних рядків або source документа.');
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
