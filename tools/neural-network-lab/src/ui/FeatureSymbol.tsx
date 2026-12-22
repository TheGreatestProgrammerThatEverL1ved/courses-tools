export function FeatureSymbol({ symbol }: { symbol: string }) {
  const match = /^([A-Za-z])_(?:\{([A-Za-z0-9]+)\}|([A-Za-z0-9]+))$/.exec(symbol);
  return match ? <span title={symbol}>{match[1]}<sub>{match[2] ?? match[3]}</sub></span> : symbol;
}
