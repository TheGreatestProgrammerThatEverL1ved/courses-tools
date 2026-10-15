import { ACTIVATIONS, ACTIVATION_NAMES } from '../math/activations.ts';

/** The calculator publishes the same entries used by numeric evaluation. */
export const ACTIVATION_CATALOG = Object.freeze(ACTIVATION_NAMES.map(name => ACTIVATIONS[name]));
