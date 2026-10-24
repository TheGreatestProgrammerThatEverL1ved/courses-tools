import { DOCUMENT_LIMITS } from '../calculator/limits.ts';
import { REAL_LIMITS } from '../math/contract.ts';
import { SAMPLING_LIMITS } from './sampling/contract.ts';
import type { CurveFitOptions, CurveFitState } from './curve-fit-command.ts';

/** One automatic UI profile; independent of old Y, theme and screen size.
 * Rationale and independent examples: docs/CURVE_FIT_CONTRACT.md. */
export const CURVE_FIT_OPTIONS: CurveFitOptions = Object.freeze({
  accuracy: Object.freeze({ absoluteTolerance: 1e-14, relativeTolerance: 0.001 }),
  limits: Object.freeze({ preparation: Object.freeze({ ...REAL_LIMITS, ...DOCUMENT_LIMITS }), sampling: SAMPLING_LIMITS }),
});

export function curveFitMessage(state: CurveFitState): string {
  if (state.status === 'pending') return 'Оцінюємо межі Y на поточному X… Редагування або навігація скасують підгонку.';
  if (state.status === 'applied') return 'Y підлаштовано до кривої на поточному X.';
  if (state.status === 'no-op') return 'Y уже підлаштовано до кривої на поточному X.';
  if (state.status !== 'failed') return '';
  if (state.failure) return 'Не вдалося виконати фоновий аналіз. Відновіть обчислення, потім натисніть підгонку знову.';
  if (state.reason === 'empty-domain') return 'У цьому X-інтервалі немає визначених значень. Вид не змінено.';
  if (state.reason === 'budget-exhausted' || (state.outcome?.status === 'preparation-failed' && state.outcome.diagnostic.code.endsWith('-budget')))
    return 'Не вистачило бюджету для оцінки всього X. Звузьте X або спростіть вираз. Вид не змінено.';
  if (state.reason === 'unresolved') return 'Не вдалося оцінити скінченні межі на цьому X. Змініть X-інтервал. Вид не змінено.';
  if (state.reason === 'preparation-failed') return 'Не вдалося підготувати вираз для підгонки. Перевірте або спростіть його. Вид не змінено.';
  return 'Не вдалося подати межі Y з потрібною числовою точністю. Змініть X-інтервал. Вид не змінено.';
}
