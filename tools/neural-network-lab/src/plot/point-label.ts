export type PointLabel = Readonly<{ text: string; visible: boolean }>;

// Matches native maxlength (UTF-16 units); bounds layout and history snapshots.
export const POINT_LABEL_MAX_LENGTH = 120;
export const defaultPointLabel: PointLabel = Object.freeze({ text: '', visible: true });

export function copyPointLabel(value: PointLabel): PointLabel {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2
    || !['text', 'visible'].every(key => Object.hasOwn(value, key))
    || typeof value.text !== 'string' || typeof value.visible !== 'boolean')
    throw new Error('Некоректні налаштування підпису точки.');
  if (value.text.length > POINT_LABEL_MAX_LENGTH)
    throw new Error(`Підпис точки має містити не більше ${POINT_LABEL_MAX_LENGTH} одиниць UTF-16.`);
  return Object.freeze({ text: value.text, visible: value.visible });
}

export function samePointLabel(a: PointLabel, b: PointLabel): boolean {
  return a.text === b.text && a.visible === b.visible;
}
