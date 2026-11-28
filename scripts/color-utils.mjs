// Outils de couleur partagés par scripts/build-themes.mjs et scripts/contrast.mjs :
// luminance et contraste WCAG, mélange « color-mix(in srgb) », réglage d'une teinte jusqu'au contraste voulu.

const toRgb = (hex) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;

/** Luminance relative WCAG d'une couleur #rrggbb. */
export const lum = (hex) => {
  const ch = toRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};

/** Rapport de contraste WCAG entre deux couleurs #rrggbb. */
export const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** color-mix(in srgb, a pct%, b) : `pct` (0 à 1) de a, le reste de b. */
export const mix = (a, b, pct) => {
  const [ra, rb] = [toRgb(a), toRgb(b)];
  return toHex(ra.map((v, i) => v * pct + rb[i] * (1 - pct)));
};

/**
 * Éloigne `color` de `from` (vers `toward`) par pas de 1 % jusqu'à ce que son contraste atteigne `min`
 * sur chacun des fonds. Rend la couleur d'origine si elle convient déjà.
 */
export function tune(color, toward, backgrounds, min) {
  for (let pct = 0; pct <= 1.0001; pct += 0.01) {
    const candidate = mix(toward, color, pct);
    if (backgrounds.every((bg) => contrast(candidate, bg) >= min)) return candidate;
  }
  return toward;
}
