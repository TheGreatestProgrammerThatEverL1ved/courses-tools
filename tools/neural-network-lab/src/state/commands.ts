import type { CurveLabel } from '../plot/curve-label.ts';
import { copyDocument, requireEntity } from './document.ts';
import type { EntityId, LabDocument, NumericEntity, Viewport } from './document.ts';
import type { PointStyle } from '../plot/styles.ts';
import type { CurveStyle } from '../plot/styles.ts';
import type { PointLabel } from '../plot/point-label.ts';

export type DocumentCommand =
  | { readonly type: 'add'; readonly entity: NumericEntity }
  | { readonly type: 'delete'; readonly id: EntityId }
  | { readonly type: 'set-values'; readonly values: readonly Readonly<{ id: EntityId; value: number }>[] }
  | { readonly type: 'rename'; readonly id: EntityId; readonly label: string }
  | { readonly type: 'set-visible'; readonly id: EntityId; readonly visible: boolean }
  | { readonly type: 'reorder'; readonly ids: readonly EntityId[] }
  | { readonly type: 'set-viewport'; readonly viewport: Viewport }
  | { readonly type: 'set-expression-visible'; readonly visible: boolean }
  | { readonly type: 'set-curve-label'; readonly label: CurveLabel }
  | { readonly type: 'set-point-label'; readonly label: PointLabel }
  | { readonly type: 'set-curve-style'; readonly style: CurveStyle }
  | { readonly type: 'set-point-style'; readonly style: PointStyle };

// Весь кандидат створюється/перевіряється до публікації; жодного запису в старий документ.
export function applyCommand(document: LabDocument, command: DocumentCommand): LabDocument {
  let entities = document.entities;
  let viewport = document.viewport;
  let curveStyle = document.curveStyle;
  let pointStyle = document.pointStyle;
  let expressionVisible = document.expressionVisible;
  let pointLabel = document.pointLabel;
  let curveLabel = document.curveLabel;
  switch (command.type) {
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
      expressionVisible = command.visible;
      break;
    case 'set-curve-label':
      curveLabel = command.label;
      break;
    case 'set-point-label':
      pointLabel = command.label;
      break;
    case 'set-point-style':
      pointStyle = command.style;
      break;
    case 'set-curve-style':
      curveStyle = command.style;
      break;
    default: {
      const unreachable: never = command;
      throw new Error(`Невідома команда: ${String(unreachable)}`);
    }
  }
  return copyDocument({ ...document, entities, viewport, curveStyle, pointStyle, expressionVisible, pointLabel, curveLabel });
}
