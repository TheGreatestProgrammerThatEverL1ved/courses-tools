/** Values are tagged even when the error/imaginary component is zero. */
export interface Measurement {
  readonly kind: 'measurement';
  readonly value: number;
  readonly error: number;
}
export interface Complex {
  readonly kind: 'complex';
  readonly re: number;
  readonly im: number;
}
export interface Regression {
  readonly kind: 'regression';
  readonly method: 'linear' | 'nonlinear';
  readonly parameters: readonly { readonly name: string; readonly value: number }[];
  readonly residuals: readonly number[];
  readonly rmse: number;
  readonly rSquared: number | null;
}
export type AnalysisValue = Measurement | Regression;
export const ANALYSIS_LIMITS = Object.freeze({
  iterations: 250_000, evaluations: 20_000, recursionDepth: 128,
  recursionSteps: 20_000, fitIterations: 80, fitParameters: 4, fitSamples: 4096,
  memoEntries: 256, memoKeyUnits: 200_000,
});
