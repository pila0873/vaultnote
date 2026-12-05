# vaultnote

Local-first аналог Obsidian для Windows и Android: Markdown-заметки, связи, теги, граф, документы, календарь и синхронизация через приватный GitHub-репозиторий.

![vaultnote desktop](docs/screenshots/desktop.png)

## Возможности

- **Markdown-vault**: обычные `.md` файлы в папке, без проприетарного формата.
- **Связи и теги**: `[[заметка]]`, `![[вложение]]`, `#тег`, backlinks, unlinked mentions.
- **Граф**: локальный и полный, глубина, теги как узлы.
- **Файловый менеджер**: inline-создание, переименование, мультивыбор, drag-and-drop, фильтр, корзина с Undo.
- **Редактор**: CodeMirror 6, Word-подобный тулбар, превью, highlight, чек-листы, callout, таблицы, автодополнение `[[...]]`.
- **Документы**: PDF с аннотациями, просмотр DOCX и XLSX.
- **Календарь**: месяц, неделя, день, повестка; события, напоминания, заметки по дням, создание заметки из дня.
- **Шифрование**: AES-GCM для заметки целиком или выделенного фрагмента.
- **Синхронизация**: GitHub-провайдер для приватного репозитория, плюс заготовки для своего сервера и облаков.
- **Темы**: 5 пресетов, включая светлый.
- **Canvas**: холсты Obsidian-формата (.canvas) — карточки, заметки, связи, масштаб.
- **Фото**: импорт в `attachments/`, вставка из буфера и drag-and-drop.
- **Порядок в файлах**: ручная очередь («Выше/Ниже»), папки ниже заметок.
- **Android**: Capacitor-оболочка, локальный vault, уведомления, share.
- **Автообновление**: кнопка в подвале сайдбара; Windows сам ставит подписанный установщик и перезапускается, Android скачивает APK и открывает системный установщик.

![calendar](docs/screenshots/calendar-mobile.png)

## Установка

### Windows

Скачайте установщик из [Releases](https://github.com/pila0873/vaultnote/releases):

`vaultnote_1.0.6_x64-setup.exe`

Установка не требует прав администратора (current user).

### Android

Скачайте universal APK из [Releases](https://github.com/pila0873/vaultnote/releases/download/v1.0.6/vaultnote-1.0.6-universal.apk):

`vaultnote-1.0.6-universal.apk` (minSdk 26, targetSdk 37, без ABI-сплитов, Android 8+)

Или соберите debug APK:

```powershell
npm ci
npm run build
cd apps/mobile
npm run sync
.\scripts\build-debug.ps1 -Install -Run
```

APK: `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

Для сборки под Android нужен JDK 21 (Capacitor 9); Gradle ищет его по `JAVA_HOME`.

## Сборка из исходников

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

Desktop:

```powershell
cd apps/desktop
npx tauri build
# установщик: src-tauri/target/release/bundle/nsis/vaultnote_1.0.6_x64-setup.exe
```

Dev-режим:

```powershell
npm run dev          # браузер, демо-vault в памяти
cd apps/desktop
npx tauri dev        # реальный vault на диске
```

## Где лежит vault

- Windows: `%APPDATA%\app.vaultnote.desktop\vault`
- Android: app-private `vaultnote/vault`
- Браузер: in-memory демо, только для разработки

## Документация

- [Архитектура](docs/ARCHITECTURE.md)
- [Дизайн](docs/DESIGN.md)
- [Шифрование](docs/CRYPTO.md)
- [Синхронизация](docs/SYNC.md)
- [Desktop](docs/DESKTOP.md)
- [Участие](CONTRIBUTING.md)

## Лицензия

MIT. См. [LICENSE](LICENSE).
