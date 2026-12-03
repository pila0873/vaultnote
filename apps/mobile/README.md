# vaultnote для Android

Capacitor 9 оболочка: общий веб-бандл UI заворачивается в нативный Android-проект. NDK не нужен.

- appId: `app.vaultnote`
- minSdk 26, targetSdk 37
- Плагины: Filesystem, LocalNotifications, Share, FileOpener
- Разрешения: `INTERNET`, `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`
- Vault: app-private `vaultnote/vault`
- Трафик WebView только `https`

## Требования

| Что | Версия |
|---|---|
| Node | 24+ |
| JDK | 21 |
| Android SDK | platform 37.0, build-tools 37.0.0 |
| Gradle | 9.8.2 (wrapper) |

JDK 17 недостаточно: Capacitor 9 и AGP 9 компилируют под Java 21.

## Сборка

```powershell
# из корня репозитория
npm ci
npm run build

cd apps/mobile
npm run sync
.\scripts\build-debug.ps1
```

APK: `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

Установка:

```powershell
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n app.vaultnote/.MainActivity
```

## Синхронизация

Настройки → Синхронизация → GitHub. Укажите `owner/repo`, ветку и PAT с правом Contents: Read and write. Токен хранится локально и не попадает в vault.

## Ограничения

- Фоновый sync пока ручной.
- SAF используется для импорта и экспорта, vault живёт в app-private.
- Точные напоминания требуют разрешения `SCHEDULE_EXACT_ALARM`.
