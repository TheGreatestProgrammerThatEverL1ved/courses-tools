export const activations = {
  identity: x => x,
  sigmoid: x => x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x)),
  relu: x => Math.max(0, x)
};
export function network(x, { weight = 5, activation = 'sigmoid' } = {}) {
  const z = [weight * x - 5, 5 * x - 15], h = z.map(activations[activation]), y = h[0] - h[1];
  if (![...z, ...h, y].every(Number.isFinite)) throw Error('nonfinite-network');
  return { z, h, y };
}
