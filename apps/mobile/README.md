# vaultnote — Android shell (Capacitor 9)

Capacitor оболочка: общий веб-бандл UI из корня репозитория заворачивается в нативный
Android-проект (`android/`). NDK не нужен — Capacitor собирает Kotlin/Java + WebView.

- appId: `app.vaultnote`
- appName: `vaultnote`
- minSdk 26, targetSdk/compileSdk 37 (значения в `android/variables.gradle`)
- Плагины: `@capacitor/filesystem`, `@capacitor/local-notifications`, `@capacitor/share`,
  `@capacitor-community/file-opener`
- Разрешения в `android/app/src/main/AndroidManifest.xml`: `INTERNET`,
  `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`. `usesCleartextTraffic` **выключен** —
  весь WebView-трафик идёт по `https` (`server.androidScheme: "https"`).

## Требования к окружению

| Что | Версия | Примечание |
|---|---|---|
| Node | ≥ 24 | `@capacitor/cli@9` требует Node ≥ 24 (проверено на 26.12.0) |
| JDK | **21** | Capacitor 9 и AGP 9 компилируют под Java 21. JDK 17 недостаточно |
| Android SDK | platform **37.0** + build-tools **37.0.0** | `C:\Android\Sdk` |
| Gradle | 9.8.2 (wrapper) | скачивается сам при первом запуске |
| Android Gradle Plugin | 9.4.1 | `android/build.gradle` |

Зависимости npm не дублируются: `package.json` в этой папке только для Capacitor CLI,
пакеты берутся из корневого `node_modules` (hoisted, без workspaces).

## Первичная настройка (один раз)

```powershell
# 1. UI-бандл в корне репозитория (dist/) — общий для desktop и Android
cd C:\Users\pila0873\Downloads\vaultnote
npm run build

# 2. SDK-путь для Gradle (если ANDROID_HOME не задан глобально)
#    apps\mobile\android\local.properties:
#    sdk.dir=C:\\Android\\Sdk

# 3. JDK 21: указать путь (скрипт build-debug.ps1 ищет сам)
#    на этой машине уже стоит портативный Temurin:
$env:VAULTNOTE_JDK = "$env:LOCALAPPDATA\jdks\jdk-21.0.13.1+2"
```

## Сборка debug APK

```powershell
cd apps\mobile
.\scripts\build-debug.ps1              # JAVA_HOME/ANDROID_HOME выставляются скриптом
# или вручную:
cd android
.\gradlew.bat assembleDebug
```

APK: `apps\mobile\android\app\build\outputs\apk\debug\app-debug.apk`

Первый запуск Gradle качает wrapper 9.8.2 и maven-зависимости — 10–20 минут.
Повторные сборки: ~1–2 минуты.

## Установка и запуск на устройстве

```powershell
adb devices                                  # ожидается R58NB3CSQNH
adb -s R58NB3CSQNH install -r apps\mobile\android\app\build\outputs\apk\debug\app-debug.apk
adb -s R58NB3CSQNH shell am start -n app.vaultnote/.MainActivity
adb -s R58NB3CSQNH logcat -d -s Capacitor:V Capacitor/Console:V AndroidRuntime:E chromium:E
```

Скрипт делает всё сразу:

```powershell
.\scripts\build-debug.ps1 -Install -Run
```

Снять/удалить: `adb -s R58NB3CSQNH uninstall app.vaultnote`.

## Синхронизация веб-ассетов

После каждой пересборки UI:

```powershell
cd apps\mobile
npm run sync          # = node ../../node_modules/@capacitor/cli/bin/capacitor sync android
```

`sync` копирует `webDir` в `android/app/src/main/assets/public`, генерирует
`capacitor.config.json`, `capacitor.plugins.json` и `capacitor.build.gradle`
(все три — генерируемые, в git не идут).

## Boot stub (`www/`)

`capacitor.config.ts` указывает на настоящий бандл (`webDir: '../../dist'`). Каталог
`www/index.html` со строкой «vaultnote boot» — аварийная заглушка на случай, когда
`dist/` ещё не собран (например, чистый клон до `npm run build`).

Порядок, если `dist/` пустой:

1. временно поставить в `capacitor.config.ts` `webDir: 'www'`;
2. `npm run sync && .\scripts\build-debug.ps1 -Install -Run` — APK поставится, но
   покажет только заглушку (проверка WebView и моста Capacitor);
3. собрать UI (`npm run build`) и вернуть `webDir: '../../dist'`.

## Структура

```
apps/mobile/
├── capacitor.config.ts      # appId/appName/webDir/androidScheme
├── package.json             # только для CLI, зависимости hoisted из корня
├── scripts/build-debug.ps1  # сборка + adb install/run одной командой
├── www/index.html           # аварийная заглушка webDir (см. выше)
└── android/                 # сгенерирован `npx cap add android`
    ├── app/src/main/AndroidManifest.xml
    ├── app/src/main/assets/public/   # скопированный webDir (generated)
    ├── variables.gradle             # SDK-версии
    └── local.properties             # sdk.dir (не в git)
```

## Известные грабли

- **JDK 17 → ошибка `invalid source release: 21`.** Нужен JDK 21 в `JAVA_HOME`
  (или `VAULTNOTE_JDK`) — системный JDK 17 не подходит для Capacitor 9.
- **`ANDROID_HOME` не задан.** Gradle падает с `SDK location not found`; лечится
  `android/local.properties` со строкой `sdk.dir`.
- **Нет платформы 37.** `sdkmanager "platforms;android-37.0" "build-tools;37.0.0"`.
- **`MergeResources`/`mergeDebugAssets`: `Duplicate resources` для файлов `public/assets/*`.**
  Причина — `cap sync` (или `npm run build` + `copy`) выполнился поверх идущей сборки:
  хеши файлов в `android/app/src/main/assets/public` сменились между `mergeDebugAssets`
  и упаковкой. Лечение: `cd android; .\gradlew.bat clean`, затем `npm run sync` и сборка
  по порядку. Синхронизировать ассеты только при остановленном Gradle.
- **`cap` не находится без `node_modules` в этой папке.** Использовать
  `npm run cap ...` / `npm run sync` (они зовут CLI по относительному пути).
- **Ошибка `The Capacitor CLI needs to run at the root of an npm package`.**
  Значит удалён `apps/mobile/package.json`.
