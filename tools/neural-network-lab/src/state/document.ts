import { copyCurveLabel, defaultCurveLabel, sameCurveLabel } from '../plot/curve-label.ts';
import type { CurveLabel } from '../plot/curve-label.ts';
import { copyCurveStyle, defaultCurveStyle, sameCurveStyle } from '../plot/styles.ts';
import { copyPointStyle, defaultPointStyle, samePointStyle } from '../plot/styles.ts';
import type { PointStyle } from '../plot/styles.ts';
import type { CurveStyle } from '../plot/styles.ts';
import { copyPointLabel, defaultPointLabel, samePointLabel } from '../plot/point-label.ts';
import type { PointLabel } from '../plot/point-label.ts';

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

export type Viewport = Readonly<{ xMin: number; xMax: number; yMin: number; yMax: number }>;
export const defaultViewport: Viewport = Object.freeze({ xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
export type LabDocument = Readonly<{
  entities: readonly NumericEntity[];
  viewport: Viewport;
  expressionSource: string;
  expressionVisible: boolean;
  curveStyle: CurveStyle;
  pointStyle: PointStyle;
  pointLabel: PointLabel;
  curveLabel: CurveLabel;
}>;

export function createNumericEntity(
  data: Pick<NumericEntity, 'kind' | 'label' | 'value'>,
): NumericEntity {
  const entity = { ...data, id: crypto.randomUUID() as EntityId, visible: true };
  validateEntity(entity);
  return Object.freeze(entity);
}

export function createEmptyDocument(): LabDocument {
  return copyDocument({ entities: [], viewport: defaultViewport, expressionSource: '', expressionVisible: true, curveStyle: defaultCurveStyle, pointStyle: defaultPointStyle, pointLabel: defaultPointLabel, curveLabel: defaultCurveLabel });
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
export function copyDocument(document: LabDocument): LabDocument {
  if (typeof document.expressionSource !== 'string') throw new Error('Source виразу має бути текстом.');
  if (typeof document.expressionVisible !== 'boolean') throw new Error('Видимість графіка має бути boolean.');
  const curveStyle = copyCurveStyle(document.curveStyle);
  const pointStyle = copyPointStyle(document.pointStyle);
  const pointLabel = copyPointLabel(document.pointLabel);
  const curveLabel = copyCurveLabel(document.curveLabel);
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
  if (![xMin, xMax, yMin, yMax].every(Number.isFinite) || xMin >= xMax || yMin >= yMax) {
    throw new Error('Область графіка потребує скінченних упорядкованих меж.');
  }
  return Object.freeze({
    entities: Object.freeze(entities), viewport: Object.freeze({ xMin, xMax, yMin, yMax }),
    expressionSource: document.expressionSource,
    expressionVisible: document.expressionVisible,
    curveStyle, pointStyle, pointLabel, curveLabel,
  });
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
    .some(key => !Object.is(before.viewport[key], after.viewport[key]));
  const changed = before.expressionVisible !== after.expressionVisible
    || !samePointLabel(before.pointLabel, after.pointLabel)
    || !sameCurveLabel(before.curveLabel, after.curveLabel)
    || !samePointStyle(before.pointStyle, after.pointStyle) || viewport || !sameCurveStyle(before.curveStyle, after.curveStyle)
    || before.expressionSource !== after.expressionSource || before.entities.length !== after.entities.length
    || after.entities.some((entity, index) => {
      const old = before.entities[index];
      return old?.id !== entity.id || old.kind !== entity.kind || old.label !== entity.label
        || !Object.is(old.value, entity.value) || old.visible !== entity.visible;
    });
  return { changed, math: before.expressionSource !== after.expressionSource || numericChanged('parameter'), input: numericChanged('input'), viewport };
}
