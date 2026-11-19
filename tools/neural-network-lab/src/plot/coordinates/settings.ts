/** Portable plane settings. Missing settings mean the released Cartesian/radian defaults. */
export type AxisSettings = Readonly<{ scale: 'linear' | 'log'; visible: boolean; label: string; step: number | null }>;
export type CoordinateSettings = Readonly<{
  x: AxisSettings; y: AxisSettings; grid: 'none' | 'cartesian' | 'polar'; angle: 'radians' | 'degrees';
}>;
const axis: AxisSettings = Object.freeze({ scale: 'linear', visible: true, label: '', step: null });
export const defaultCoordinates: CoordinateSettings = Object.freeze({ x: axis, y: axis, grid: 'cartesian', angle: 'radians' });
export function copyCoordinates(value: CoordinateSettings): CoordinateSettings {
  const keys = (v: object, expected: string[]) => v && typeof v === 'object' && !Array.isArray(v)
    && Object.keys(v).sort().join(',') === expected.sort().join(',');
  if (!keys(value, ['x','y','grid','angle']) || !['none','cartesian','polar'].includes(value.grid)
    || !['radians','degrees'].includes(value.angle)) throw Error('Некоректні налаштування площини.');
  const copy = (a: AxisSettings) => {
    if (!keys(a, ['scale','visible','label','step']) || !['linear','log'].includes(a.scale)
      || typeof a.visible !== 'boolean' || typeof a.label !== 'string' || a.label.length > 80
      || a.step !== null && (!Number.isFinite(a.step) || a.step <= 0)) throw Error('Некоректні налаштування осі.');
    return Object.freeze({ ...a });
  };
  const x = copy(value.x), y = copy(value.y);
  if (value.grid === 'polar' && (x.scale !== 'linear' || y.scale !== 'linear')) throw Error('Полярна сітка потребує лінійних осей.');
  return Object.freeze({ x, y, grid: value.grid, angle: value.angle });
}
export function isCoordinates(value: unknown): value is CoordinateSettings {
  try { copyCoordinates(value as CoordinateSettings); return true; } catch { return false; }
}
