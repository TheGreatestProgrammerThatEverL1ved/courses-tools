/** Equivalent homogeneous axis line before JSXGraph's screen-border cross
 * products. Normalize only when their sum-of-products bound can overflow.
 * This does not scale any document coordinates or round/clamp a viewport. */
export function axisScreenLine(line: number[], width: number, height: number, margin = 0): number[] {
  const scale = Math.max(Math.abs(line[1]), Math.abs(line[2]));
  if ((line[1] !== 0 && line[2] !== 0) || !(scale > 0) || !line.every(Number.isFinite)) return line;
  const extent = Math.max(width, height) + Math.abs(margin);
  if (Number.isFinite(Math.abs(line[0]) + scale * extent)) return line;
  return line.map(value => value / scale);
}
