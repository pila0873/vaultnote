# Обновления

## Как устроено

| Платформа | Механика |
|---|---|
| Windows | `tauri-plugin-updater`: проверяет `latest.json`, скачивает подписанный NSIS-пакет, ставит в passive-режиме, перезапускает приложение |
| Android | GitHub API → `vaultnote-<версия>-universal.apk` → `Filesystem.downloadFile` → системный установщик |
| Браузер | Только ссылка на страницу релиза |

Общая точка входа: `packages/ui/src/features/updater/`. Кнопка — в подвале
боковой панели, с точкой при доступном обновлении.

## Ключи подписи

Приватный ключ Tauri updater лежит в `.secrets/updater.key`, пароль —
в `.secrets/updater.env`. Оба файла в `.gitignore` и в публичный репозиторий
не попадают.

Публичный ключ прописан в `apps/desktop/src-tauri/tauri.conf.json`
(`plugins.updater.pubkey`). Менять ключ после публикации нельзя: старые
клиенты перестанут принимать обновления.

Потеря ключа или пароля = ручная переустановка у всех пользователей.

## Выпуск обновления

1. Поднять версию в `package.json`, `tauri.conf.json`, `Cargo.toml`,
   `apps/mobile/android/app/build.gradle` (`versionCode` +1).
2. Собрать десктоп с подписью:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = (Resolve-Path .secrets/updater.key).Path
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = (Get-Content .secrets/updater.env |
  Select-String 'UPDATER_KEY_PASSWORD').Line.Split('=')[1]
cd apps/desktop
npx tauri build
```

Появятся:
`vaultnote_<версия>_x64-setup.exe` и подпись
`vaultnote_<версия>_x64-setup.exe.sig`.

3. Собрать и подписать APK (JDK 21 обязателен).

4. Сгенерировать манифест:

```powershell
node scripts/make-latest-json.mjs 1.0.4 `
  apps/desktop/src-tauri/target/release/bundle/nsis/vaultnote_1.0.4_x64-setup.exe.sig `
  https://github.com/pila0873/vaultnote/releases/download/v1.0.4/vaultnote_1.0.4_x64-setup.exe `
  latest.json
```

5. Опубликовать релиз с ассетами: `exe`, `exe.sig`, `latest.json`, `apk`.
   Имя тега — `v<версия>`, чтобы `releases/latest` указывал на него.

`plugins.updater.endpoints` уже смотрит на
`https://github.com/pila0873/vaultnote/releases/latest/download/latest.json`.

## Android

APK подписан тем же release-ключом, поэтому обновление ставится поверх.
Первый раз система спросит разрешение «Установка неизвестных приложений» для
vaultnote. Автоустановка без подтверждения на Android невозможна.

## Проверка

- В приложении: кнопка «обновления» → «Проверить снова».
- Логи Tauri: `%LOCALAPPDATA%\vaultnote\logs` (если включены).
- Подпись пакета: `npx tauri signer verify --signature <sig> --file <zip>`.
