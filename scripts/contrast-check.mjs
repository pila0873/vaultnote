// WCAG AA контраст для пяти пресетов. Запуск: node scripts/contrast-check.mjs

const themes = {
  'field-log': {
    app: '#081919', panel: '#223330', raised: '#194135',
    text: '#E6E4DC', muted: '#A7B0A6', subtle: '#837F78',
    accent: '#75B69A', onAccent: '#081919', strong: '#F25623',
  },
  'carbon-copy': {
    app: '#DCD6C9', panel: '#E5DED0', raised: '#EEE9DE',
    text: '#25231F', muted: '#69645C', subtle: '#837F78',
    accent: '#65060E', onAccent: '#EEE9DE', strong: '#CE1A1E',
  },
  'black-stallion': {
    app: '#081919', panel: '#16191E', raised: '#223330',
    text: '#E6E4DC', muted: '#A7B0A6', subtle: '#837F78',
    accent: '#104837', onAccent: '#E6E4DC', strong: '#837F78',
  },
  'blood-god': {
    app: '#16191E', panel: '#223330', raised: '#4D524B',
    text: '#E6E4DC', muted: '#A7B0A6', subtle: '#837F78',
    accent: '#65060E', onAccent: '#FFFFFF', strong: '#CE1A1E',
  },
  'industrial-signal': {
    app: '#171717', panel: '#292929', raised: '#4D4D4D',
    text: '#F0EEE9', muted: '#C0C0C0', subtle: '#929292',
    accent: '#F25623', onAccent: '#171717', strong: '#F25623',
  },
};

function rgb(hex) {
  const v = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
}
function lum(hex) {
  return rgb(hex)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i], 0);
}
function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function mix(a, b, weightA) {
  const ca = rgb(a).map((v) => v * 255);
  const cb = rgb(b).map((v) => v * 255);
  const out = ca.map((v, i) => Math.round(v * weightA + cb[i] * (1 - weightA)));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

let failed = 0;
for (const [name, t] of Object.entries(themes)) {
  // Алиасы в styles.css подтягивают muted/faint к основному тексту.
  const muted = mix(t.muted, t.text, 0.82);
  const faint = mix(t.subtle, t.text, 0.55);
  const pairs = [
    ['text/app', t.text, t.app, 4.5],
    ['text/panel', t.text, t.panel, 4.5],
    ['muted/app (alias)', muted, t.app, 4.5],
    ['faint/panel (alias)', faint, t.panel, 4.5],
    ['onAccent/accent', t.onAccent, t.accent, 4.5],
    ['strong/app', t.strong, t.app, 3.0],
  ];
  const rows = pairs.map(([label, fg, bg, min]) => {
    const r = ratio(fg, bg);
    const ok = r >= min;
    if (!ok) failed += 1;
    return `${ok ? 'PASS' : 'FAIL'} ${label} ${r.toFixed(2)} (min ${min})`;
  });
  console.log(`\n${name}`);
  for (const row of rows) console.log(`  ${row}`);
}
console.log(`\nFAILED=${failed}`);
process.exit(failed === 0 ? 0 : 1);
