/** Capability detection includes invalid drafts. Simple subscripts are opaque
 * identifiers, so c_{rgb} does not accidentally require a color operator. */
export function hasColorSource(source:string):boolean{
 const text=source.replace(/_\s*\{[^{}]*\}|_[A-Za-z0-9]/g,'_index');
 return /\\(?:operatorname|mathrm)\{\s*(?:rgb|hsv|okhsv|oklab|oklch)\s*\}|(?<![A-Za-z0-9_])\\?(?:rgb|hsv|okhsv|oklab|oklch)(?![A-Za-z0-9_])/i.test(text);
}
