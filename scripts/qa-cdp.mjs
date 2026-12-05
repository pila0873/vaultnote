// Визуальная проверка WebView через CDP.
// Запуск: node scripts/qa-cdp.mjs [out.png]
// Требует запущенное приложение с --remote-debugging-port=9222
// (Tauri: WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).

import fs from 'node:fs';
import path from 'node:path';

const port = process.env.CDP_PORT ?? '9222';
const out = process.argv[2] ?? 'qa/tauri.png';

const targets = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
const page = targets.find((t) => t.type === 'page') ?? targets[0];
if (!page) {
  console.error('NO_PAGE_TARGET');
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map();
const errors = [];
let nextId = 0;

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const details = msg.params?.exceptionDetails;
    errors.push(
      details?.exception?.description ?? details?.text ?? 'exception',
    );
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
    errors.push(
      (msg.params.args ?? [])
        .map((a) => {
          if (a.value !== undefined) {
            return typeof a.value === 'string' ? a.value : JSON.stringify(a.value);
          }
          if (a.description) return a.description;
          if (a.preview) return JSON.stringify(a.preview);
          return a.type ?? 'unknown';
        })
        .join(' ')
        .slice(0, 800),
    );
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

await call('Page.enable');
await call('Runtime.enable');
await new Promise((r) => setTimeout(r, 400));

if (process.env.CDP_WIDTH && process.env.CDP_HEIGHT) {
  await call('Emulation.setDeviceMetricsOverride', {
    width: Number(process.env.CDP_WIDTH),
    height: Number(process.env.CDP_HEIGHT),
    deviceScaleFactor: 1,
    mobile: true,
  });
  await new Promise((r) => setTimeout(r, 300));
}

// Необязательное действие перед снимком: кнопка, вкладка, переключение вида.
let evalResult = null;
if (process.env.CDP_EVAL) {
  const evalResponse = await call('Runtime.evaluate', {
    expression: process.env.CDP_EVAL,
    awaitPromise: true,
    returnByValue: true,
  });
  evalResult = evalResponse.result?.result?.value ?? null;
  // Ждём React-загрузку после reload/переключения.
  await new Promise((r) => setTimeout(r, 1400));
}

const expression = `JSON.stringify({
  title: document.title,
  url: location.href,
  theme: document.documentElement.dataset.theme ?? null,
  text: (document.body?.innerText ?? '').slice(0, 1200),
  buttons: document.querySelectorAll('button').length,
  inputs: document.querySelectorAll('input').length,
  overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
})`;

const summaryRaw = await call('Runtime.evaluate', { expression, returnByValue: true });
const summary = summaryRaw.result?.result?.value
  ? JSON.parse(summaryRaw.result.result.value)
  : { error: 'no summary' };

const shot = await call('Page.captureScreenshot', { format: 'png' });
const target = path.resolve(out);
fs.mkdirSync(path.dirname(target), { recursive: true });
if (shot.result?.data) {
  fs.writeFileSync(target, Buffer.from(shot.result.data, 'base64'));
}

console.log(
  JSON.stringify(
    {
      target: { title: page.title, url: page.url },
      summary,
      evalResult,
      errors,
      screenshot: target,
    },
    null,
    2,
  ),
);
ws.close();
