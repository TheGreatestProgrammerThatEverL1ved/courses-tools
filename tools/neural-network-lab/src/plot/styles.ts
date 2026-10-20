export type CurveStyle = Readonly<{
  color: 'theme' | `#${string}`;
  width: number;
  opacity: number;
  line: 'solid' | 'dashed' | 'dotted';
}>;

export const defaultCurveStyle: CurveStyle = Object.freeze({ color: 'theme', width: 2, opacity: 1, line: 'solid' });

// Document data, not arbitrary CSS or JSXGraph attributes.
export function copyCurveStyle(value: CurveStyle): CurveStyle {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4
    || !['color', 'width', 'opacity', 'line'].every(key => Object.hasOwn(value, key)))
    throw new Error('Некоректні налаштування вигляду кривої.');
  if (typeof value.color !== 'string' || (value.color !== 'theme' && !/^#[0-9a-fA-F]{6}$/.test(value.color)))
    throw new Error('Власний колір має бути у форматі #RRGGBB.');
  if (!Number.isFinite(value.width) || value.width < 1 || value.width > 12)
    throw new Error('Товщина лінії має бути від 1 до 12 px.');
  if (!Number.isFinite(value.opacity) || value.opacity < 0 || value.opacity > 1)
    throw new Error('Непрозорість лінії має бути від 0 до 1.');
  if (!['solid', 'dashed', 'dotted'].includes(value.line)) throw new Error('Невідомий стиль лінії.');
  return Object.freeze({ color: value.color.toLowerCase() as CurveStyle['color'], width: value.width, opacity: value.opacity, line: value.line });
}

export function sameCurveStyle(a: CurveStyle, b: CurveStyle): boolean {
  return a.color === b.color && a.width === b.width && a.opacity === b.opacity && a.line === b.line;
}

export function curveAttributes(style: CurveStyle): Record<string, unknown> {
  return {
    strokeColor: style.color === 'theme' ? 'var(--color-focus)' : style.color,
    strokeWidth: style.width, strokeOpacity: style.opacity,
    dash: { solid: 0, dashed: 3, dotted: 7 }[style.line],
    dashScale: true, lineCap: style.line === 'dotted' ? 'round' : 'butt',
  };
}

export type PointStyle = Readonly<{
  color: 'theme' | `#${string}`;
  size: number;
  opacity: number;
  marker: 'filled' | 'open';
}>;

export const defaultPointStyle: PointStyle = Object.freeze({ color: 'theme', size: 4, opacity: 1, marker: 'filled' });

export function copyPointStyle(value: PointStyle): PointStyle {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4
    || !['color', 'size', 'opacity', 'marker'].every(key => Object.hasOwn(value, key)))
    throw new Error('Некоректні налаштування вигляду точки.');
  if (typeof value.color !== 'string' || (value.color !== 'theme' && !/^#[0-9a-fA-F]{6}$/.test(value.color)))
    throw new Error('Власний колір має бути у форматі #RRGGBB.');
  if (!Number.isFinite(value.size) || value.size < 1 || value.size > 20)
    throw new Error('Розмір точки має бути від 1 до 20 px.');
  if (!Number.isFinite(value.opacity) || value.opacity < 0 || value.opacity > 1)
    throw new Error('Непрозорість точки має бути від 0 до 1.');
  if (!['filled', 'open'].includes(value.marker)) throw new Error('Невідомий маркер точки.');
  return Object.freeze({ color: value.color.toLowerCase() as PointStyle['color'], size: value.size, opacity: value.opacity, marker: value.marker });
}

export function samePointStyle(a: PointStyle, b: PointStyle): boolean {
  return a.color === b.color && a.size === b.size && a.opacity === b.opacity && a.marker === b.marker;
}

export function pointAttributes(style: PointStyle): Record<string, unknown> {
  const color = style.color === 'theme' ? 'var(--color-focus)' : style.color;
  return {
    size: style.size, strokeWidth: 2,
    strokeColor: color, strokeOpacity: style.opacity,
    // Zero alpha preserves a transparent centre on any background and on theme changes.
    fillColor: color, fillOpacity: style.marker === 'open' ? 0 : style.opacity,
  };
}
