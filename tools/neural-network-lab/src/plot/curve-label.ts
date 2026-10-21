export type CurveLabel = Readonly<{ text: string; visible: boolean }>;

// Native maxlength and String.length count UTF-16 units; bounds annotation/history.
export const CURVE_LABEL_MAX_LENGTH = 120;
export const defaultCurveLabel: CurveLabel = Object.freeze({ text: '', visible: true });

export function copyCurveLabel(value: CurveLabel): CurveLabel {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2
    || !['text', 'visible'].every(key => Object.hasOwn(value, key))
    || typeof value.text !== 'string' || typeof value.visible !== 'boolean')
    throw new Error('Некоректні налаштування підпису кривої.');
  if (value.text.length > CURVE_LABEL_MAX_LENGTH)
    throw new Error(`Підпис кривої має містити не більше ${CURVE_LABEL_MAX_LENGTH} одиниць UTF-16.`);
  return Object.freeze({ text: value.text, visible: value.visible });
}

export function sameCurveLabel(a: CurveLabel, b: CurveLabel): boolean {
  return a.text === b.text && a.visible === b.visible;
}
