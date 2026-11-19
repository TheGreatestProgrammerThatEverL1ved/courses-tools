/** Pinned CE MathJSON names. Glyph variants remain distinct symbols. */
export const GREEK_GLYPHS: Readonly<Record<string, string>> = Object.freeze({
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ϵ: 'epsilonSymbol',
  ζ: 'zeta', η: 'eta', θ: 'theta', ϑ: 'thetaSymbol', ι: 'iota', κ: 'kappa',
  ϰ: 'kappaSymbol', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', ο: 'omicron',
  π: 'Pi', ϖ: 'piSymbol', ρ: 'rho', ϱ: 'rhoSymbol', σ: 'sigma', ς: 'finalSigma',
  τ: 'tau', υ: 'upsilon', φ: 'phiLetter', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
  Α: 'Alpha', Β: 'Beta', Γ: 'Gamma', Δ: 'Delta', Ε: 'Epsilon', Ζ: 'Zeta', Η: 'Eta',
  Θ: 'Theta', Ι: 'Iota', Κ: 'Kappa', Λ: 'Lambda', Μ: 'Mu', Ν: 'Nu', Ξ: 'Xi',
  Ο: 'Omicron', Π: 'CapitalPi', Ρ: 'Rho', Σ: 'Sigma', Τ: 'Tau', Υ: 'Upsilon',
  Φ: 'Phi', Χ: 'Chi', Ψ: 'Psi', Ω: 'Omega',
});
const greekAliases: Readonly<Record<string, string>> = Object.freeze({
  varepsilon: 'epsilonSymbol', vartheta: 'thetaSymbol', varkappa: 'kappaSymbol',
  varpi: 'piSymbol', varrho: 'rhoSymbol', varsigma: 'finalSigma', varphi: 'phiLetter',
});
export const GREEK_NAMES = Object.freeze([...new Set([
  ...Object.values(GREEK_GLYPHS), ...Object.keys(greekAliases),
])]);
const canonicalGreek = new Set(Object.values(GREEK_GLYPHS));

/** Same identity at the AST and bindings boundaries; no scope or mutation. */
export function normalizeSymbol(symbol: string): string | undefined {
  if (typeof symbol !== 'string' || symbol.length > 64) return undefined;
  if(symbol==='width'||symbol==='height')return symbol;
  if (symbol === 'ExponentialE' || symbol === 'e') return 'ExponentialE';
  if (symbol === 'ImaginaryUnit' || symbol === 'i') return 'ImaginaryUnit';
  const match = /^([^_]+)(?:_([A-Za-z0-9\u0370-\u03ff]+))?$/u.exec(symbol);
  if (!match) return undefined;
  const [, base, index] = match;
  let head: string;
  if (Object.hasOwn(GREEK_GLYPHS, base)) head = GREEK_GLYPHS[base];
  else if (Object.hasOwn(greekAliases, base)) head = greekAliases[base];
  else if (base === 'pi') head = 'Pi';
  else if (canonicalGreek.has(base) || /^[A-Za-z]$/.test(base)) head = base;
  else return undefined;
  let suffix = '';
  if (index) {
    for (const char of index) {
      if (/^[A-Za-z0-9]$/.test(char)) suffix += char;
      else if (Object.hasOwn(GREEK_GLYPHS, char)) suffix += GREEK_GLYPHS[char];
      else return undefined;
    }
  }
  const result = suffix ? `${head}_${suffix}` : head;
  return result.length <= 64 ? result : undefined;
}
