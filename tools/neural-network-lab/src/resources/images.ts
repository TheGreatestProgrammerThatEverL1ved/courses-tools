export const IMAGE_MEDIA_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp'] as const);
export type ImageMediaType = typeof IMAGE_MEDIA_TYPES[number];
export const isImageMediaType = (value: unknown): value is ImageMediaType =>
  value === 'image/png' || value === 'image/jpeg' || value === 'image/webp';

export interface ImagePlacement {
  readonly id: string;
  readonly resourceId: string;
  readonly x: number;
  readonly y: number;
  /** Width/height are display-axis units (decades on log axes). */
  readonly width: number;
  readonly height: number;
  /** Clockwise in the rendered plane, in degrees. */
  readonly rotation: number;
  readonly opacity: number;
}

export const MAX_IMAGE_PLACEMENTS = 128;
const fields = ['id', 'resourceId', 'x', 'y', 'width', 'height', 'rotation', 'opacity'] as const;
export const isImageId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function member(value: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor?.enumerable || !('value' in descriptor)) throw Error('Поля зображення мають бути звичайними даними.');
  return descriptor.value;
}

export function copyImagePlacements(input: unknown): readonly ImagePlacement[] {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > MAX_IMAGE_PLACEMENTS
    || Reflect.ownKeys(input).length !== input.length + 1) throw Error('Некоректний список зображень (до 128).');
  const ids = new Set<string>(), result: ImagePlacement[] = [];
  for (let i = 0; i < input.length; i++) {
    const entry = member(input, i);
    if (!entry || typeof entry !== 'object' || Object.getPrototypeOf(entry) !== Object.prototype
      || Reflect.ownKeys(entry).length !== fields.length) throw Error('Некоректні поля зображення.');
    const [id, resourceId, x, y, width, height, rotation, opacity] = fields.map(key => member(entry, key));
    if (!isImageId(id) || !isImageId(resourceId) || ids.has(id)) throw Error('Некоректний або повторний ідентифікатор зображення.');
    if (!finite(x) || !finite(y) || !finite(width) || width <= 0 || !finite(height) || height <= 0 || !finite(rotation)
      || !finite(opacity) || opacity < 0 || opacity > 1) throw Error('Потрібні скінченні числа, додатні ширина й висота та прозорість від 0 до 1.');
    ids.add(id);
    result.push(Object.freeze({id, resourceId, x, y, width, height, rotation, opacity}));
  }
  return Object.freeze(result);
}
