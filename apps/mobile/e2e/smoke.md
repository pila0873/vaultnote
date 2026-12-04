# Ручной смоук-сценарий Android — vaultnote

> Владелец: **android-qa-agent** (A6). Запускается на устройстве `R58NB3CSQNH` после
> сборки APK от android-build-agent (A5). Полный чек-лист — `docs/qa/android-checklist.md`;
> найденные дефекты — `docs/qa/bugs.md`.
>
> Смоук — это «приложение живо и основной путь работает». Любое падение или пустой
> экран = `FAIL`, дальше не идём, собираем артефакты из §10.

## 0. Переменные и подготовка

```powershell
$DEV = "R58NB3CSQNH"
$PKG = "app.vaultnote"
$APK = "C:\Users\pila0873\Downloads\vaultnote\apps\mobile\android\app\build\outputs\apk\debug\app-debug.apk"

# 0.1 устройство на линии
adb devices -l

# 0.2 версия Android (ожидается API 33+, Android 13)
adb -s $DEV shell getprop ro.build.version.sdk
adb -s $DEV shell getprop ro.product.model

# 0.3 пакет уже на устройстве?
adb -s $DEV shell pm list packages | findstr /i vaultnote
```

APK собирает A5: `apps/mobile/scripts/build-debug.ps1` (`assembleDebug`, опционально
`-Install -Run`). Если файла нет — смоук не начинается, это блокер M4.

> Текущее состояние M4: `webDir` в `apps/mobile/capacitor.config.ts` указывает на
> boot-стаб `www`, а не на `../../dist`. Пока стаб не заменён собранным UI, шаги 3–7
> (vault, share, уведомления, sync) проверить нельзя: они помечаются `BLOCKED`
> с указанием сборки, а не `FAIL`.

Перед прогоном очистить состояние (данные приложения и логи):

```powershell
adb -s $DEV shell pm clear $PKG
adb -s $DEV logcat -c
```

## 1. Установка и первый запуск

```powershell
adb -s $DEV install -r $APK
adb -s $DEV logcat -c
adb -s $DEV shell am start -n app.vaultnote/.MainActivity
Start-Sleep -Seconds 5
adb -s $DEV logcat -b crash -d
```

**PASS:** приложение открылось, экран отрисован, `logcat -b crash` пуст.
**FAIL:** `FATAL EXCEPTION`, белый/чёрный экран, `Unable to load app` → артефакты §10.

## 2. Vault в app-private

```powershell
adb -s $DEV shell run-as $PKG ls -la files/vaultnote/vault
adb -s $DEV shell run-as $PKG ls -la files
```

**PASS:** каталог `files/vaultnote/vault` существует и доступен только приложению
(`run-as` работает, внешние пути не используются).
**FAIL:** `No such file or directory` → `init()` не вызван или упал; снять лог:

```powershell
adb -s $DEV logcat -d -s Capacitor/Console:V Capacitor/Plugin:W Capacitor:V > smoke-vault.log
```

## 3. Создание и сохранение заметки

UI: «Новая заметка» → имя `smoke-<YYYYMMDD>` → текст `hello vaultnote` → сохранить.

```powershell
adb -s $DEV shell run-as $PKG ls -la files/vaultnote/vault
adb -s $DEV shell run-as $PKG cat "files/vaultnote/vault/smoke-<YYYYMMDD>.md"
```

**PASS:** файл на диске, содержимое совпадает, дерево в UI обновилось.
**FAIL:** файла нет / содержимое пустое / UI не обновился.

## 4. Переживание перезапуска

```powershell
adb -s $DEV shell am force-stop $PKG
adb -s $DEV shell am start -n app.vaultnote/.MainActivity
Start-Sleep -Seconds 4
```

**PASS:** заметка из шага 3 видна, открывается, текст на месте.

## 5. Внешний файл (share/escape hatch)

UI: экспорт заметки → «Поделиться» → сохранить в Files.
Затем обратный импорт файла в vaultnote через share sheet Android.

```powershell
adb -s $DEV shell run-as $PKG ls -la files/vaultnote/vault
```

**PASS:** share sheet открывается, файл сохраняется, импортированный файл появился в vault.
**FAIL:** пустой share sheet, краш `FileOpener`, `ActivityNotFoundException` в логе.

## 6. Уведомление (Android 13+)

UI: событие календаря на «через 2 минуты» с напоминанием → сохранить.

```powershell
# разрешение POST_NOTIFICATIONS
adb -s $DEV shell dumpsys package $PKG | findstr POST_NOTIFICATIONS

# канал и pending-уведомления
adb -s $DEV shell dumpsys notification --noredact | findstr /i vaultnote-reminders
adb -s $DEV shell dumpsys alarm | findstr /i $PKG

# политика exact alarm (SCHEDULE_EXACT_ALARM)
adb -s $DEV shell cmd appops get $PKG SCHEDULE_EXACT_ALARM
```

**PASS:** диалог разрешения показан один раз; канал `vaultnote-reminders` есть в
`dumpsys notification`; уведомление приходит в окно ±5 с; будильник в `dumpsys alarm`
помечен как exact (нет пометки `inexact`/`window=`).
**FAIL:** уведомление не пришло, канал отсутствует, exact alarm деградировал без
предупреждения в UI.

## 7. GitHub sync (ручной)

UI: Settings → Sync → `owner/repo` (приватный тест-репозиторий) + PAT → Pull → Push.

```powershell
adb -s $DEV logcat -d -s Capacitor/Console:V | findstr /i "sync github"
```

**PASS:** Pull приносит файлы, Push создаёт коммит, токен не встречается в логе.
**FAIL:** 401/403 без сообщения в UI, зависший статус `syncing`, токен в логе.

Проверка утечки токена:

```powershell
adb -s $DEV logcat -d | findstr /i "ghp_ github_pat_"
```

**PASS:** пусто. **FAIL:** любой вывод.

## 8. Сворачивание и возврат

```powershell
adb -s $DEV shell input keyevent KEYCODE_HOME
Start-Sleep -Seconds 30
adb -s $DEV shell am start -n app.vaultnote/.MainActivity
```

**PASS:** состояние редактора сохранено, заметки на месте, ANR нет.
Дополнительно — убийство процесса системой:

```powershell
adb -s $DEV shell am kill $PKG
adb -s $DEV shell am start -n app.vaultnote/.MainActivity
```

**PASS:** холодный старт без потери данных.

## 9. Логи, краши, память

```powershell
adb -s $DEV logcat -b crash -d
adb -s $DEV logcat -d -s AndroidRuntime:E Capacitor/Plugin:W Capacitor/Console:V > smoke-all.log
adb -s $DEV shell dumpsys meminfo $PKG | findstr /i "TOTAL PSS"
adb -s $DEV shell dumpsys activity activities | findstr /i "mResumedActivity"
```

**PASS:** нет `FATAL EXCEPTION`, нет `Unhandled Promise Rejection`,
PSS в разумных пределах (значение фиксируется в отчёте), активность — vaultnote.

## 10. Артефакты прогона

```powershell
New-Item -ItemType Directory -Force .\qa-artifacts | Out-Null
adb -s $DEV exec-out screencap -p > .\qa-artifacts\smoke-final.png
adb -s $DEV logcat -d > .\qa-artifacts\smoke-full.log
adb -s $DEV shell dumpsys notification --noredact > .\qa-artifacts\dumpsys-notification.txt
adb -s $DEV shell dumpsys alarm > .\qa-artifacts\dumpsys-alarm.txt
```

Видео шага, который падает (по желанию, 30 с):

```powershell
adb -s $DEV shell screenrecord --time-limit 30 /sdcard/smoke.mp4
adb -s $DEV pull /sdcard/smoke.mp4 .\qa-artifacts\smoke.mp4
```

## 11. Итог

| Шаг | Проверка | Статус | Баг |
|---|---|---|---|
| 1 | установка + запуск | | |
| 2 | vault в app-private | | |
| 3 | создание/сохранение заметки | | |
| 4 | перезапуск процесса | | |
| 5 | share/escape hatch | | |
| 6 | уведомление + exact alarm | | |
| 7 | GitHub pull/push | | |
| 8 | сворачивание/возврат | | |
| 9 | логи без крашей | | |

Смоук считается пройденным, когда шаги 1–4 и 9 в статусе `PASS`, а шаги 5–8 либо
`PASS`, либо имеют записанный баг с воспроизведением в `docs/qa/bugs.md`.

## 12. Быстрая очистка после прогона

```powershell
adb -s $DEV shell pm clear $PKG
adb -s $DEV uninstall $PKG
adb -s $DEV logcat -c
```
