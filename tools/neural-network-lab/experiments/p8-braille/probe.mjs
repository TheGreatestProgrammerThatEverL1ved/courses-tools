import { capture, readCells } from './cells.mjs';
import { parseNemeth } from './nemeth.mjs';
import { parseUeb } from './ueb.mjs';

export function parseBraille(code, cells) {
  if (code !== 'ueb' && code !== 'nemeth') throw new RangeError('Specify ueb or nemeth explicitly');
  return capture(() => (code === 'ueb' ? parseUeb : parseNemeth)(readCells(cells)));
}

// Cell offsets (including row delimiters); CRLF counts as one delimiter.
export function editCells(cells, start, count, replacement) {
  const units = Array.from(cells.replaceAll('\r\n', '\n'));
  if (!Number.isInteger(start) || !Number.isInteger(count) || start < 0 || count < 0 || start + count > units.length) {
    throw new RangeError('Edit outside the cell buffer');
  }
  return units.slice(0, start).join('') + replacement + units.slice(start + count).join('');
}
