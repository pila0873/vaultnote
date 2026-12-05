// Собирает latest.json для Tauri updater из подписанного установщика.
// Использование:
//   node scripts/make-latest-json.mjs <version> <sig-file> <bundle-url> <out-file>
// Пример:
//   node scripts/make-latest-json.mjs 1.0.3 \
//     apps/desktop/src-tauri/target/release/bundle/nsis/vaultnote_1.0.3_x64-setup.exe.sig \
//     https://github.com/pila0873/vaultnote/releases/download/v1.0.3/vaultnote_1.0.3_x64-setup.exe \
//     latest.json

import { readFileSync, writeFileSync } from 'node:fs';

const [version, sigFile, url, outFile = 'latest.json'] = process.argv.slice(2);
if (!version || !sigFile || !url) {
  console.error('usage: node scripts/make-latest-json.mjs <version> <sig-file> <bundle-url> [out-file]');
  process.exit(1);
}

const signature = readFileSync(sigFile, 'utf8').trim();
const manifest = {
  version,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': { signature, url },
  },
};

writeFileSync(outFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`latest.json: ${version} -> ${url}`);
