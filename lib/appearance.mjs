import { ensure, ident, string } from './core.mjs';
import { colorFields, normalizeLook, presets } from '../public/appearance.js';

const color = (value) => {
  ensure(
    typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
    'Farbe muss als sechsstelliger Hexwert vorliegen.',
  );
  return value.toLowerCase();
};
function overrides(value) {
  ensure(
    value && typeof value === 'object' && !Array.isArray(value),
    'Eigene Farben prüfen.',
  );
  const clean = {};
  for (const [field, hex] of Object.entries(value)) {
    ensure(Object.hasOwn(colorFields, field), 'Unbekanntes Farbfeld.');
    clean[field] = color(hex);
  }
  return clean;
}
export function cleanLook(p) {
  ensure(
    p &&
      ['system', 'light', 'dark'].includes(p.mode) &&
      Array.isArray(p.custom) &&
      p.custom.length <= 12,
    'Erscheinungsbild prüfen.',
  );
  const custom = p.custom.map((value) => {
    ensure(value && typeof value === 'object', 'Farbpalette prüfen.');
    const id = ident(value.id),
      name = string(value.name, 'Name der Farbpalette', 40);
    if (!value.colors)
      return {
        id,
        name,
        accent: color(value.accent),
        background: color(value.background),
      };
    ensure(Object.hasOwn(presets, value.base), 'Farbvorlage prüfen.');
    return {
      id,
      name,
      base: value.base,
      colors: {
        light: overrides(value.colors.light),
        dark: overrides(value.colors.dark),
      },
    };
  });
  const look = normalizeLook({ mode: p.mode, palette: p.palette, custom });
  ensure(
    new Set(custom.map((x) => x.id)).size === custom.length &&
      (Object.hasOwn(presets, look.palette) ||
        custom.some((x) => x.id === look.palette)),
    'Farbpalette prüfen.',
  );
  return look;
}
