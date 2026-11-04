import type { WorkspaceLayout } from '../../state/index.ts';

export const separatorSize = 12;
export const minimumColumns = [200, 320, 240] as const;
export const minimumRow = 160;
export type Split = 'functions' | 'graphs' | 'network';
export type Extent = Readonly<{ width: number; height: number }>;

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

// Затиснені колонки отримують мінімум; решта ділять залишок у бажаній пропорції.
// Це лише проєкція: тимчасові обмеження не записуються назад у store.
export function projectLayout(layout: WorkspaceLayout, extent: Extent) {
  const width = Math.max(760, extent.width - 2 * separatorSize);
  const height = Math.max(2 * minimumRow, extent.height - separatorSize);
  const columns = [0, 0, 0];
  let remaining = width;
  let pending = [0, 1, 2];
  while (pending.length) {
    const weight = pending.reduce((sum, index) => sum + layout.columns[index], 0);
    const limited = pending.filter(index => remaining * layout.columns[index] / weight < minimumColumns[index]);
    if (!limited.length) {
      for (const index of pending) columns[index] = remaining * layout.columns[index] / weight;
      break;
    }
    for (const index of limited) { columns[index] = minimumColumns[index]; remaining -= columns[index]; }
    pending = pending.filter(index => !limited.includes(index));
  }
  return { columns, width, height, network: clamp(height * layout.networkRatio, minimumRow, height - minimumRow) };
}

export function splitRange(layout: WorkspaceLayout, extent: Extent, split: Split) {
  const projected = projectLayout(layout, extent);
  if (split === 'network') return { value: projected.network, min: minimumRow, max: projected.height - minimumRow };
  const index = split === 'functions' ? 0 : 1;
  return {
    value: projected.columns[index], min: minimumColumns[index],
    max: projected.columns[index] + projected.columns[index + 1] - minimumColumns[index + 1],
  };
}

export function resizeLayout(layout: WorkspaceLayout, extent: Extent, split: Split, delta: number): WorkspaceLayout {
  const projected = projectLayout(layout, extent);
  const range = splitRange(layout, extent, split);
  const value = clamp(range.value + delta, range.min, range.max);
  // Projection/normalization can put an exact boundary a few ulps away.
  if (Math.abs(value-range.value) <= 8*Number.EPSILON*Math.max(1,Math.abs(value),Math.abs(range.value))) return layout;
  if (split === 'network') return { ...layout, networkRatio: value / projected.height };
  const index = split === 'functions' ? 0 : 1;
  const columns = [...projected.columns];
  columns[index] = value;
  columns[index + 1] -= value - range.value;
  return { ...layout, columns: columns.map(size => size / projected.width) as [number, number, number] };
}
