// Color fields and preset values from the user's Werkraum dashboard theme.
const keys = [
  'bg',
  'panel',
  'tile',
  'side',
  'sideText',
  'text',
  'muted',
  'accent',
  'button',
  'buttonText',
  'border',
];
export const colorFields = Object.fromEntries(
  keys.map((key, i) => [
    key,
    [
      'Hintergrund',
      'Kopfleiste und Dialoge',
      'Kacheln',
      'Seitenleiste',
      'Text der Seitenleiste',
      'Text',
      'Sekundärer Text',
      'Akzent',
      'Schaltflächen',
      'Text der Schaltflächen',
      'Rahmen',
    ][i],
  ]),
);
const palette = (values) =>
  Object.fromEntries(keys.map((key, i) => [key, '#' + values.split(' ')[i]]));
export const presets = {
  werkraum: {
    name: 'Klassik-Blau',
    light: palette(
      'f4f6fa ffffff ffffff 171f32 a9b5cd 172138 55657d a9baff 284cd6 ffffff e0e6ef',
    ),
    dark: palette(
      '101525 171f32 1b2437 171f32 a9b5cd eff3ff bac6dd 849cff 284cd6 ffffff 33415d',
    ),
  },
  forest: {
    name: 'Waldgrün',
    light: palette(
      'f3f5f1 fbfcfa ffffff 112926 e5f1e9 182b26 566860 bce986 205e4e ffffff dbe3da',
    ),
    dark: palette(
      '111a17 18231e 1c2b24 0c1813 e4f3e9 ecf5ef acbeb2 bce986 bce986 172a17 374a40',
    ),
  },
  coast: {
    name: 'Küste',
    light: palette(
      'edf3f7 f7fbff ffffff 142b40 e2f0ff 192d3f 506577 a4def3 1c537c ffffff d2dfe7',
    ),
    dark: palette(
      '131c28 1a2837 203143 111a27 e2f0ff eef8ff aac0d0 a4def3 a4def3 132d3d 374d62',
    ),
  },
  clay: {
    name: 'Terrakotta',
    light: palette(
      'f8f1ea fdf9f5 ffffff 452c28 ffede0 412a26 725650 f7bb93 884530 ffffff e7d5ca',
    ),
    dark: palette(
      '251917 30201d 392823 1c1210 ffebe1 fff1e7 d5b9ad f7bb93 f7bb93 381d15 57403b',
    ),
  },
  ink: {
    name: 'Graphit',
    light: palette(
      'f5f5f7 ffffff ffffff ffffff 1d1d1f 1d1d1f 636366 007aff 0066d6 ffffff e5e5ea',
    ),
    dark: palette(
      '161618 242426 242426 242426 f5f5f7 f5f5f7 a1a1a6 0a84ff 0066d6 ffffff 38383a',
    ),
  },
};
export const defaultLook = { mode: 'system', palette: 'ink', custom: [] };
const aliases = { blue: 'werkraum', graphite: 'ink', sand: 'clay' };
const rgb = (hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const luma = (hex) =>
  rgb(hex)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
    .reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) =>
  (Math.max(luma(a), luma(b)) + 0.05) / (Math.min(luma(a), luma(b)) + 0.05);
const mix = (surface, tint, weight) => {
  const tintChannels = rgb(tint);
  return (
    '#' +
    rgb(surface)
      .map((channel, i) =>
        Math.round(255 * (channel * (1 - weight) + tintChannels[i] * weight))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};
export function normalizeLook(stored = defaultLook) {
  const custom = stored.custom.map((item) => {
    if (item.colors) return item;
    const legacy = {
      bg: item.background,
      button: item.accent,
      accent: item.accent,
      buttonText: luma(item.accent) > 0.179 ? '#000000' : '#ffffff',
    };
    return {
      id: item.id,
      name: item.name,
      base: 'ink',
      colors: { light: { ...legacy }, dark: { ...legacy } },
    };
  });
  return {
    mode: stored.mode,
    palette: aliases[stored.palette] || stored.palette,
    custom,
  };
}
export function effectiveMode(look) {
  return look.mode === 'system'
    ? matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
    : look.mode;
}
export function paletteColors(
  look,
  selected = look.palette,
  mode = effectiveMode(look),
) {
  const custom = look.custom.find((x) => x.id === selected);
  const overrides = custom?.colors[mode];
  const base = presets[selected] || presets[custom?.base] || presets.ink;
  const colors = { ...base[mode], ...overrides };
  // The source dashboard gives every light preset white tiles. Here their
  // default tint makes palette changes visible directly on the cards.
  if (mode === 'light' && base !== presets.ink && !overrides?.tile)
    colors.tile = mix(colors.tile, colors.accent, 0.2);
  return colors;
}
export function applyLook(look = defaultLook) {
  const root = document.documentElement;
  const mode = effectiveMode(look),
    c = paletteColors(look, look.palette, mode);
  root.dataset.theme = mode;
  const linkColor =
    [
      c.button,
      c.accent,
      mode === 'dark' ? '#64b3ff' : '#005fb8',
      c.text,
      '#000000',
      '#ffffff',
    ].find((x) => contrast(x, c.tile) >= 4.5 && contrast(x, c.panel) >= 4.5) ||
    c.text;
  const logoColor = (background) =>
    contrast('#000000', background) >= contrast('#ffffff', background)
      ? '#000000'
      : '#ffffff';
  const colors = {
    '--bg': c.bg,
    '--top-surface': c.panel,
    '--panel': c.tile,
    '--nav': c.side,
    '--navtext': c.sideText,
    '--nav-active-ink': [c.accent, c.sideText, '#000000', '#ffffff'].find(
      (color) => contrast(color, mix(c.side, c.accent, 0.13)) >= 4.5,
    ),
    '--ink': c.text,
    '--muted': c.muted,
    '--dash-accent': c.accent,
    '--accent-fill': c.button,
    '--accent-text': c.buttonText,
    '--line': c.border,
    '--blue': linkColor,
    '--bluehi': linkColor,
    '--logo-header-ink': logoColor(c.panel),
    '--logo-sidebar-ink': logoColor(c.side),
    '--soft': 'color-mix(in srgb, var(--dash-accent) 18%, var(--panel))',
  };
  for (const [name, color] of Object.entries(colors))
    root.style.setProperty(name, color);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', c.panel);
}
export function quickMode() {
  return document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
}
