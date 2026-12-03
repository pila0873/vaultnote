# Запуск на ПК (Tauri)

## Требования

- Node ≥ 24 (проверено на 26).
- Rust MSVC toolchain (`x86_64-pc-windows-msvc`) — уже установлен.
- Windows 10/11 с WebView2 (входит в систему).

## Сборка и запуск

```powershell
cd apps\desktop
npx tauri build --debug
# бинарь: apps\desktop\src-tauri\target\debug\vaultnote.exe
```

Или dev-режим с горячей перезагрузкой UI:

```powershell
cd apps\desktop
npx tauri dev
```

`tauri.conf.json` сам поднимает Vite из корня (`npm --prefix ../.. run dev`)
и ждёт `http://localhost:5173`.

## Где лежит vault

- Платформа: `TauriStorageAdapter` → Rust-команды `fs_*` из `apps/desktop/src-tauri`.
- Корень по умолчанию: `%APPDATA%\app.vaultnote.desktop\vault`.
- Путь кэшируется в `localStorage['vaultnote.vaultRoot']`.
- Для теста папка засеяна из `examples/vault` (README + 4 заметки).

Сменить vault:

1. Удалить ключ `vaultnote.vaultRoot` в devtools WebView2, либо
2. Удалить `%APPDATA%\app.vaultnote.desktop\vault` и перезапустить — папка создастся заново.

## Отличия от браузера

| | Браузер (`npm run dev`) | Tauri |
|---|---|---|
| Storage | in-memory (`browser.ts`) | реальный диск |
| Vault | демо, 8 заметок | `%APPDATA%\...\vault` |
| Файлы | теряются при перезагрузке | сохраняются |

## Ограничения v1

- Уведомления — планировщик в webview + HTML5 Notification, без OS-демона.
- Нет OS-level file watcher: внешние правки на диске не подхватываются, пока приложение не перезапущено.
- `bundle.active = false` — installer не собирается, только `.exe`.
