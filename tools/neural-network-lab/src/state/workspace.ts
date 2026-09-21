// Бажані пропорції, незалежні від поточного розміру екрана та області графіка.
export type WorkspaceLayout = Readonly<{
  columns: readonly [number, number, number];
  networkRatio: number;
}>;

export function copyWorkspaceLayout(layout: WorkspaceLayout): WorkspaceLayout {
  const { columns, networkRatio } = layout;
  if (columns.length !== 3 || columns.some(value => !Number.isFinite(value) || value <= 0)
    || Math.abs(columns.reduce((sum, value) => sum + value, 0) - 1) > 1e-9
    || !Number.isFinite(networkRatio) || networkRatio <= 0 || networkRatio >= 1) {
    throw new Error('Некоректні пропорції панелей.');
  }
  return Object.freeze({ columns: Object.freeze([...columns] as [number, number, number]), networkRatio });
}

export const defaultWorkspaceLayout: WorkspaceLayout = copyWorkspaceLayout({
  columns: [0.22, 0.5, 0.28], networkRatio: 0.58,
});
