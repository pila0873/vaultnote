// Аудит интерфейса через CDP: скриншоты, метрики, axe, фокус.
// Запуск: node scripts/audit.mjs
// Требует запущенное приложение с --remote-debugging-port=9222.

import fs from 'node:fs';
import path from 'node:path';

const port = process.env.CDP_PORT ?? '9222';
const targets = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
const page = targets.find((t) => t.type === 'page') ?? targets[0];
if (!page) {
  console.error('NO_PAGE_TARGET');
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map();
let nextId = 0;
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

function call(method, params = {}) {
  return new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluate(expression, awaitPromise = true) {
  const response = await call('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise,
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text ?? 'evaluate failed');
  }
  return response.result?.result?.value;
}

async function shot(name) {
  const response = await call('Page.captureScreenshot', { format: 'png' });
  const target = path.resolve('qa', name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(response.result.data, 'base64'));
  return target;
}

async function setViewport(width, height, mobile = false) {
  await call('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile,
  });
  await call('Page.reload');
  await wait(1800);
}

const metricsExpression = `(() => {
  const els = [...document.querySelectorAll('*')];
  const uniq = (prop) => [...new Set(els.map((e) => getComputedStyle(e)[prop]))]
    .filter((v) => v && v !== 'none' && v !== '0px');
  const vw = document.documentElement.clientWidth;
  const overflow = els
    .filter((e) => {
      const r = e.getBoundingClientRect();
      return r.right > vw + 1 || r.left < -1;
    })
    .slice(0, 12)
    .map((e) => e.tagName + '.' + String(e.className).slice(0, 48));
  return JSON.stringify({
    viewport: [innerWidth, innerHeight],
    fontSizes: uniq('fontSize'),
    fontFamilies: uniq('fontFamily'),
    radii: uniq('borderRadius'),
    shadows: uniq('boxShadow'),
    paddings: uniq('padding'),
    colors: uniq('color'),
    overflow,
    counts: {
      buttons: document.querySelectorAll('button').length,
      inputs: document.querySelectorAll('input').length,
      links: document.querySelectorAll('a[href]').length
    }
  });
})()`;

await call('Page.enable');
await call('Runtime.enable');

const report = {};

// 1440 desktop
await setViewport(1440, 900, false);
report.desktopShot = await shot('audit-1440.png');
report.desktop = JSON.parse(await evaluate(metricsExpression));

// axe-core
try {
  report.axe = JSON.parse(
    await evaluate(`(async () => {
      if (!window.axe) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/axe-core@4/axe.min.js';
          s.onload = resolve;
          s.onerror = () => reject(new Error('axe failed to load'));
          document.head.appendChild(s);
        });
      }
      const result = await window.axe.run(document, { resultTypes: ['violations'] });
      return JSON.stringify(result.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.length,
        targets: v.nodes.slice(0, 3).map((n) => n.target)
      })));
    })()`),
  );
} catch (error) {
  report.axe = { error: String(error) };
}

// Focus walk: Tab x 5
for (let i = 0; i < 5; i += 1) {
  await call('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
  });
  await call('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
  });
}
await wait(200);
report.focus = JSON.parse(
  await evaluate(`JSON.stringify({
    tag: document.activeElement?.tagName ?? null,
    label: document.activeElement?.getAttribute?.('aria-label') ?? null,
    text: (document.activeElement?.textContent ?? '').trim().slice(0, 80),
    outline: document.activeElement ? getComputedStyle(document.activeElement).outline : null
  })`),
);
report.focusShot = await shot('audit-focus.png');

// Search loading + no results (desktop)
await evaluate(`(() => {
  const tab = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Поиск');
  tab?.click();
})()`);
await wait(300);
await evaluate(`(() => {
  const input = document.querySelector('input[aria-label="Поиск по заметкам"]');
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'zzzz-no-such-note');
  input.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(60);
report.loadingShot = await shot('audit-loading.png');
await wait(900);
report.emptySearchShot = await shot('audit-empty-search.png');

// Light theme
await evaluate(`document.documentElement.dataset.theme = 'carbon-copy'`);
await wait(350);
report.lightShot = await shot('audit-light.png');
await evaluate(`document.documentElement.dataset.theme = 'field-log'`);

// Mobile 390
await setViewport(390, 844, true);
report.mobileShot = await shot('audit-390.png');
report.mobile = JSON.parse(await evaluate(metricsExpression));

fs.mkdirSync(path.resolve('qa'), { recursive: true });
fs.writeFileSync(path.resolve('qa', 'audit.json'), JSON.stringify(report, null, 2));

console.log(
  JSON.stringify(
    {
      shots: {
        desktop: report.desktopShot,
        focus: report.focusShot,
        loading: report.loadingShot,
        emptySearch: report.emptySearchShot,
        light: report.lightShot,
        mobile: report.mobileShot,
      },
      desktopCounts: {
        fontSizes: report.desktop.fontSizes.length,
        fontFamilies: report.desktop.fontFamilies.length,
        radii: report.desktop.radii.length,
        shadows: report.desktop.shadows.length,
        paddings: report.desktop.paddings.length,
        colors: report.desktop.colors.length,
        overflow: report.desktop.overflow,
      },
      mobileCounts: {
        fontSizes: report.mobile.fontSizes.length,
        radii: report.mobile.radii.length,
        paddings: report.mobile.paddings.length,
        overflow: report.mobile.overflow,
        viewport: report.mobile.viewport,
      },
      axe: report.axe,
      focus: report.focus,
    },
    null,
    2,
  ),
);
ws.close();
