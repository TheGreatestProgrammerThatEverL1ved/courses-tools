import { tableEntityIds } from '../calculator/tables/model.ts';
import { createUuid } from '../ids.ts';
import { featureSource } from '../math/analysis/feature-binding.ts';
import type { ShuffleOrders } from '../math/shuffle-orders.ts';
import { bindingSource } from '../network/bindings.ts';
import type { NetworkBinding } from '../network/bindings.ts';
import type { Network } from '../network/model.ts';
import type { LabDocument } from '../state/document.ts';
import type { CalculatorItem } from '../state/items.ts';
import type { PreparedWork } from './schema.ts';
import { copyWork } from './work.ts';

type IdMap = <T extends string>(old: T) => T;

function remapNetwork(network: Network, id: IdMap): Network {
  const replace = <T extends {readonly id: string}>(entry: T): T => ({...entry, id: id(entry.id)});
  return {...replace(network), sweepInputId: id(network.sweepInputId), inputs: network.inputs.map(replace),
    layers: network.layers.map(layer => ({...replace(layer), neurons: layer.neurons.map(neuron => ({
      ...replace(neuron), bias: replace(neuron.bias),
      weights: neuron.weights.map(weight => ({...replace(weight), from: id(weight.from)})),
    }))})),
  };
}

function remapBinding(binding: NetworkBinding, id: IdMap): NetworkBinding {
  const networkId = id(binding.networkId);
  if (binding.quantity === 'loss') return {...binding, networkId, parameterId: id(binding.parameterId),
    targets: binding.targets.map(target => ({...target, neuronId: id(target.neuronId)}))};
  const neuronId = id(binding.neuronId);
  return binding.parameterId ? {...binding, networkId, neuronId, parameterId: id(binding.parameterId)} : {...binding, networkId, neuronId};
}

/** Data-only identity formats shared by list/range/for, table slots, random
 * outcomes and the join/repeat/index wrappers. A site is an AST path, not an ID.
 * Remap dormant keys too, not just owners still present in the document. */
function remapElementKey(key: string, id: IdMap): string {
  const tuple = (text: string, kind: 'namespace' | 'element') => {
    let parts: unknown;
    try { parts = JSON.parse(text); } catch { return text; }
    if (!Array.isArray(parts) || JSON.stringify(parts) !== text || typeof parts[0] !== 'string' || !parts[0].trim() || parts[0].length > 128 ||
        typeof parts[1] !== 'string') return text;
    if (parts.length === 2) {
      if (kind === 'element' && (!parts[1].trim() || parts[1].length > 128)) return text;
      return JSON.stringify([id(parts[0]), kind === 'element' ? id(parts[1]) : parts[1]]);
    }
    if (kind === 'element' && parts.length === 3 && Number.isSafeInteger(parts[2]))
      return JSON.stringify([id(parts[0]), parts[1], parts[2]]);
    return text;
  };
  const visit = (encoded: string): string => {
    const prefix = /^(?:(?:J|R)\d+:|I:)*/.exec(encoded)![0];
    const base = encoded.slice(prefix.length);
    if (base.startsWith('G')) {
      const fields: string[] = [];
      for (let offset = 1; offset < base.length;) {
        const length = /^(\d+):/.exec(base.slice(offset));
        if (!length) return encoded;
        const n = Number(length[1]);
        offset += length[0].length;
        if (!Number.isSafeInteger(n) || n < 1 || offset + n > base.length) return encoded;
        fields.push(base.slice(offset, offset + n));
        offset += n;
      }
      if (!fields.length) return encoded;
      const mapped = [tuple(fields[0], 'namespace'), ...fields.slice(1).map(visit)];
      return prefix + 'G' + mapped.map(field => `${field.length}:${field}`).join('');
    }
    const suffix = /#\d+$/.exec(base);
    return prefix + (suffix ? tuple(base.slice(0, suffix.index), 'namespace') + suffix[0] : tuple(base, 'element'));
  };
  return visit(key);
}

const remapOrders = (orders: ShuffleOrders, id: IdMap): ShuffleOrders =>
  orders.map(entry => ({site: entry.site, order: entry.order.map(key => remapElementKey(key, id))}));

function remapItem(item: CalculatorItem, id: IdMap): CalculatorItem {
  const identity = {id: id(item.id), parentId: item.parentId === null ? null : id(item.parentId)};
  if (item.kind === 'table') return {...item, ...identity,
    rowIds: item.rowIds.map(id),
    columns: item.columns.map(column => ({...column, id: id(column.id), plotId: id(column.plotId),
      cells: column.cells.map(cell => ({...cell, id: id(cell.id)}))})),
    ...(item.shuffleOrders ? {shuffleOrders: item.shuffleOrders.map(entry => ({
      rowId: id(entry.rowId), orders: remapOrders(entry.orders, id),
    }))} : {}),
    ...(item.randomSamples ? {randomSamples: item.randomSamples.map(entry => ({...entry, rowId: id(entry.rowId)}))} : {}),
  };
  if (item.kind !== 'math') return {...item, ...identity};
  const binding = item.binding && remapBinding(item.binding, id);
  const feature = item.featureBinding && {...item.featureBinding, sources: item.featureBinding.sources.map(id),
    ...(item.featureBinding.branches ? {branches: item.featureBinding.branches.map(key => key === null ? null : remapElementKey(key, id))} : {}),
  };
  return {...item, ...identity,
    ...(binding ? {binding, source: bindingSource(binding)} : {}),
    ...(feature ? {featureBinding: feature, source: featureSource(feature)} : {}),
    ...(item.shuffleOrders ? {shuffleOrders: remapOrders(item.shuffleOrders, id)} : {}),
  };
}

const compactAlphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
/** Some legacy IDs are one character and occur thousands of times in
 * persisted keys. Growing each to a UUID can overflow unchanged budgets.
 * These are work-local identifiers, not secrets or cross-work lookup keys. */
function compactId(width:number,available:(id:string)=>boolean):string|undefined{
  if(width>=36)return;
  const random=globalThis.crypto;
  if(typeof random?.getRandomValues!=='function')throw Error('Браузер не надає криптографічного генератора ID.');
  const bytes=new Uint16Array(Math.min(width,24));
  for(let attempt=0;attempt<64;attempt++){
    random.getRandomValues(bytes);
    const value=Array.from(bytes,byte=>compactAlphabet[byte&63]).join('');
    if(available(value))return value;
  }
  // A full short ASCII namespace can still fit one unescaped JSON code unit.
  const start=0x4e00,end=0x9fff,count=end-start+1;
  const offset=random.getRandomValues(new Uint16Array(1))[0]%count;
  for(let i=0;i<count;i++){
    const value=String.fromCharCode(start+(offset+i)%count);
    if(available(value))return value;
  }
}

/** The caller obtains a validated PreparedWork in the Worker, then exports and
 * validates the resulting Blob in the Worker before any IndexedDB append.
 * Authored math, literal text and realized samples are not re-evaluated here. */
export function copyPreparedWork(work: PreparedWork, title: string): PreparedWork {
  const document = work.document;
  const reserved = new Set<string>([work.work.documentId]);
  // Reserve IDs of source definitions and missing references alike, so no fresh
  // UUID can make a dangling reference live or re-use a source identity.
  const reserve = <T extends string>(value: T): T => { reserved.add(value); return value; };
  for (const item of document.items) {
    if (item.kind === 'table') {
      tableEntityIds(item).forEach(reserve);
      item.shuffleOrders?.forEach(entry => remapOrders(entry.orders, reserve));
    } else {
      reserve(item.id);
      if (item.kind === 'math') {
        if (item.binding) remapBinding(item.binding, reserve);
        item.featureBinding?.sources.forEach(reserve);
        item.featureBinding?.branches?.forEach(key => { if (key !== null) remapElementKey(key, reserve); });
        if (item.shuffleOrders) remapOrders(item.shuffleOrders, reserve);
      }
    }
  }
  if (document.network) remapNetwork(document.network, reserve);
  document.entities.forEach(entry => reserve(entry.id));
  document.images?.forEach(image => { reserve(image.id); reserve(image.resourceId); });
  document.interaction?.animations.forEach(animation => reserve(animation.itemId));
  document.interaction?.actions.forEach(action => {
    reserve(action.id);
    if (action.clickSource) reserve(action.clickSource.id);
    for (const assignment of action.assignments) {
      if (assignment.targetId !== null) reserve(assignment.targetId);
      if ('itemId' in assignment.operand) reserve(assignment.operand.itemId);
    }
  });
  if (document.interaction?.ticker?.actionId != null) reserve(document.interaction.ticker.actionId);
  const tone = document.interaction?.tone;
  if (tone?.frequencyItemId !== undefined) reserve(tone.frequencyItemId);
  if (tone?.volumeItemId !== undefined) reserve(tone.volumeItemId);
  work.resources.forEach(asset => reserve(asset.id));

  const fresh = () => {
    let value: string;
    do { value = createUuid(); } while (reserved.has(value));
    return reserve(value);
  };
  const ids = new Map<string, string>();
  const id: IdMap = old => {
    if (!ids.has(old)) {
      const compact=compactId(old.length,value=>!reserved.has(value));
      ids.set(old,compact===undefined?fresh():reserve(compact));
    }
    return ids.get(old)! as typeof old;
  };
  const optional = <T extends string>(value: T | null) => value === null ? null : id(value);
  const interaction = document.interaction;
  const copied: LabDocument = {...document,
    entities: document.entities.map(entry => ({...entry, id: id(entry.id)})),
    items: document.items.map(item => remapItem(item, id)),
    ...(document.network ? {network: remapNetwork(document.network, id)} : {}),
    ...(document.images ? {images: document.images.map(image => ({...image, id: id(image.id), resourceId: id(image.resourceId)}))} : {}),
    ...(interaction ? {interaction: {...interaction,
      animations: interaction.animations.map(animation => ({...animation, itemId: id(animation.itemId)})),
      actions: interaction.actions.map(action => ({...action, id: id(action.id),
        ...(action.clickSource ? {clickSource: {...action.clickSource, id: id(action.clickSource.id)}} : {}),
        assignments: action.assignments.map(assignment => ({...assignment, targetId: optional(assignment.targetId),
          operand: 'itemId' in assignment.operand ? {itemId: id(assignment.operand.itemId)} : assignment.operand,
        })),
      })),
      ticker: interaction.ticker && {...interaction.ticker, actionId: optional(interaction.ticker.actionId)},
      ...(tone ? {tone: {...tone,
        ...(tone.frequencyItemId !== undefined ? {frequencyItemId: id(tone.frequencyItemId)} : {}),
        ...(tone.volumeItemId !== undefined ? {volumeItemId: id(tone.volumeItemId)} : {}),
      }} : {}),
    }} : {}),
  };
  const selection = work.selection;
  return structuredClone({
    document: copied, workspace: work.workspace,
    work: copyWork({documentId: fresh(), title}),
    resources: work.resources.map(asset => ({...asset, id: id(asset.id)})),
    selection: {selectedEntityId: optional(selection.selectedEntityId), selectedItemId: optional(selection.selectedItemId),
      selectedNetworkId: optional(selection.selectedNetworkId),
      numericDraft: selection.numericDraft && {...selection.numericDraft, entityId: id(selection.numericDraft.entityId)}},
  });
}
