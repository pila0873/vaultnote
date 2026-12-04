# Доска задач и роли агентов

Оркестратор: **lead** (эта сессия). Контракты: `docs/CONTRACTS.md` (заморожены v1.0).

## Состав команды

| ID | Агент | Зона | Владеет файлами |
|---|---|---|---|
| A1 | core-agent | Ядро | `packages/core/**`, `apps/desktop/src-tauri/**`, `packages/ui/src/platform/tauri.ts` |
| A2 | ui-agent | Интерфейс | `packages/ui/**` кроме `platform/tauri.ts`, `platform/capacitor.ts`, `features/documents/**`, `features/calendar/**` |
| A3 | docs-agent | Документы | `packages/core/src/documents/**`, `packages/ui/src/features/documents/**` |
| A4 | calendar-sync-agent | Календарь + sync | `packages/core/src/calendar/**`, `packages/core/src/sync/**`, `packages/ui/src/features/calendar/**` |
| A5 | android-build-agent | Сборка Android | `apps/mobile/**` (кроме `packages/ui/src/platform/capacitor.ts`) |
| A6 | android-qa-agent | Тест Android + mobile sync | `packages/ui/src/platform/capacitor.ts`, `apps/mobile/e2e/**`, `docs/qa/**` |

Правило: агент **не редактирует** чужие зоны и общие файлы (`package.json`, `tsconfig.json`,
`vite.config.ts`, `docs/CONTRACTS.md`). Нужно — пишет в `docs/CHANGES.md`.

## Вехи

| Веха | Что | Ответственные | Критерий готовности |
|---|---|---|---|
| M0 | Каркас, контракты, зависимости | lead | `npm install` проходит, docs на месте |
| M1 | Ядро + UI на mock-адаптере | A1, A2 | UI собирается (`npm run build`), редактор/граф/бэклинки работают на mock |
| M2 | Документы и календарь/sync | A3, A4 | PDF/DOCX/XLSX открываются; календарь + ICS; GitHub pull/push на тест-репо |
| M3 | Desktop-шелл (Tauri) | A1, A2 | `tauri dev` открывает vault с диска |
| M4 | Android-сборка | A5, A6 | debug APK установлен на `R58NB3CSQNH`, запускается, vault в app-private, уведомление приходит |

## Задачи по агентам

### A1 — core-agent (M1, M3) — ✅ DONE (71/71 тестов, tsc 0, cargo check 0)
- [x] `StorageAdapter` (browser/memory) + `VaultService`.
- [x] Markdown-парсер: заголовки, ссылки `[[..]]`, `![[..]]`, `[..](..)`, теги `#tag`, frontmatter.
- [x] `IndexService`: разрешение ссылок вторым проходом, backlinks, unlinked mentions, broken links.
- [x] `GraphService`: local graph (BFS, depth), limit.
- [x] `SearchService`: подстрочный + по тегам (FTS-оптимизация позже).
- [x] `createCore(platform)` + EventBus + реальные documents/calendar/sync.
- [x] Тесты (vitest) на парсер/резолвер/граф.
- [x] Tauri-шелл: Rust-команды FS + `tauri.ts`.
- [ ] `npx tauri dev` открывает папку vault. *(не запускался; `cargo check` зелёный)*
- [x] Lead: баррель развязан динамическими импортами (документы/календарь/sync — отдельные чанки).

### A2 — ui-agent (M1) — ✅ DONE (8/8 UI-тестов + headless Chrome smoke)
- [x] Layout: sidebar (дерево), tabs, editor area, right panel (backlinks/tags).
- [x] CodeMirror 6 + Markdown, подсветка `[[..]]`/`#tag`.
- [x] Preview (markdown-it), режим split.
- [x] Graph view (d3-force, Canvas), local graph, зум/перетаскивание.
- [x] Command palette (Ctrl/Cmd+K), поиск.
- [x] Settings, тема (light/dark), адаптив под узкий экран.
- [x] `browser.ts` mock-адаптер с демо-vault.
- [x] `npm run build` зелёный (106 модулей).
- [x] Lead: DocumentRouter встроен в EditorPane, бинарные файлы не читаются как текст.
- [x] Lead: встроить CalendarView и SyncSettings (после отчёта A4).
- [x] Lead: Vite watcher игнорирует `target/` и `android/` (фикс EBUSY).

### A3 — docs-agent (M2) — ✅ DONE (15/15 тестов)
- [x] `DocumentService`: `kindOf`, `readPdf`, `readDocxHtml`, `readXlsx`.
- [x] PDF viewer (pdf.js) + text layer + поиск.
- [x] Аннотации PDF (highlight/comment), sidecar `.vault/annotations/<hash>.json`.
- [x] DOCX preview (mammoth/docx-preview), XLSX grid (ExcelJS).
- [x] Роутер: клик по файлу в explorer → нужный viewer.
- [x] Escape hatch «открыть во внешнем приложении» через `Platform.openExternal`.
- [ ] Интеграция: `export * from './documents'` в барреле ядра и lazy-load роутера (lead, при сборке).

### A4 — calendar-sync-agent (M2) — ✅ DONE (22 теста)
- [x] `CalendarService` (local JSON), события, marks, RRULE.
- [x] ICS import/export (`ical.js`).
- [x] `NotificationAdapter` контракт + планировщик напоминаний.
- [x] `GitHubProvider`: PAT, `owner/repo`, branch, pull/push через REST Contents API.
- [x] Заглушки `OwnServerProvider`, `GoogleDriveProvider`, `DropboxProvider` (`NOT_IMPLEMENTED`).
- [x] UI: месячный вид, создание события, форма подключения GitHub.
- [x] Тесты на ICS и GitHub-провайдер (mock fetch).
- [x] Lead: `CalendarView` и `SyncSettings` встроены в Header/SettingsDialog, lazy.
- [ ] Техдолг: PAT в localStorage → вынести в keychain/stronghold/secure storage.

### A5 — android-build-agent (M4) — сборка с реальным UI
- [x] `apps/mobile`: Capacitor config, `webDir: ../../dist`, `@capacitor/android`.
- [x] Плагины: filesystem, local-notifications, share, file-opener (4 шт.).
- [x] `npx cap add android`, `cap sync` с реальным `dist`.
- [ ] `assembleDebug` + `adb install -r` на `R58NB3CSQNH`. *(идёт сборка)*
- [ ] Проверка запуска, лога (`adb logcat`), фикс build/runtime.
- [x] JDK 21 (`%LOCALAPPDATA%\jdks\jdk-21.0.13.1+2`), SDK 37 — проверены.

### A6 — android-qa-agent (M4) — фаза 1 ✅
- [x] `packages/ui/src/platform/capacitor.ts` (filesystem + notifications + SAF import/export).
- [ ] Мобильный background sync (WorkManager/плагин) — минимум ручной sync. *(фаза 2)*
- [x] Чек-лист QA: SAF, уведомления на Android 13, права, GitHub sync с телефона.
- [ ] Прогон на устройстве, баг-репорты в `docs/qa/`. *(ждёт APK от A5)*
- [ ] Установить `@capawesome/capacitor-file-picker` для SAF-пикера (lead, после агентов).

## Граф зависимостей

```
M0 (lead) ──► A1 ──┬──► A3 (использует StorageAdapter)
                  ├──► A4 (использует Vault/Index)
                  └──► A2 (использует CoreAPI, но стартует на mock)
M0 ──► A5 (независим: scaffold + сборка APK)
A5 ──► A6 (адаптер + QA на собранном APK)
```

## GitHub — настроено

| Репозиторий | Commit | Содержимое |
|---|---|---|
| `pila0873/Skrynia` | `01eadfc` | код, docs, examples, тесты |
| `pila0873/SyncGit` | `573b11a` | seed-vault: README + 4 заметки |

- Push работает по SSH (`git@github.com`); `gh` CLI авторизован под `pila0873`.
- Live-тест sync: `packages/core/src/__tests__/sync-live.test.ts` — push + pull в SyncGit, cleanup. **Passed.**
- Fine-grained PAT из чата **не имеет `Contents: Read and write`** → для приложения нужно добавить право (см. `docs/GITHUB.md`). Токен считается скомпрометированным, перевыпустить.

## M5 — редизайн и расширение

Направление: `DESIGN.md`. План: `docs/REDESIGN.md`. Фильтр: `.opencode/skills/antislop*`.

| ID | Агент | Зона | Статус |
|---|---|---|---|
| A7 | design-agent | `styles.css`, `themes.css` | готово, 7 тем, 5 пресетов, контраст PASS |
| A8 | shell-agent | `components/**`, `App.tsx`, `shell.css`, `features/search` | готово, файлы/поиск/закладки/меню |
| A9 | editor-agent | `editor/**`, `EditorPane`, `lib/markdown.ts`, `editor.css` | готово, Word-тулбар |
| A10 | calendar-agent | `features/calendar/**`, `calendar.css` | готово, недели колонками, заметки в днях |
| A11 | crypto-agent | `core/src/crypto/**`, `features/crypto/**` | готово, 24/24; store интегрирован |
| — | lead | `store/useAppStore.ts`, интеграция, QA | контраст PASS, toast, мобильный drawer, QA |

Критерии: 5 тем, файловый менеджер с действиями, закладки, иконки,
календарь с заметками по дням, Word-тулбар, шифрование файла/фрагмента,
`tsc` 0, `vitest` зелёный, `vite build` зелёный, Android APK собирается.

Дополнительно по фидбеку: уведомления вынесены в плавающую таблетку сверху,
не сдвигают layout; drawer на мобильном закрыт на старте и при смене вида.

Android A142 (Android 17): APK установлен, 2 заметки подряд, 0 ошибок консоли.
Исправлены коллизия имени и шум нативного `stat`.

## M6 — исправления по UX/UI аудиту

Аудит: `docs/AUDIT-2026-12-03.md`. План: `docs/REDESIGN.md`. Скиллы:
`reviewing-interface-quality`, `designing-user-experience`,
`designing-frontend-interfaces`, `building-accessible-interfaces`.

| ID | Агент | Зона | Задача |
|---|---|---|---|
| A12 | a11y-agent | `Tabs`, `MarkdownEditor`, `Toast`, `SettingsDialog`, `Dialogs`, `a11y.css` | готово: axe 0 serious, фокус, модалки, live regions |
| A13 | shell-agent | `App`, `Header`, `RightPanel`, `PanelResizer`, `ShortcutSheet`, `shell.css`, `styles.css` | готово: resize, FAB, шорткаты, Outline, empty state |
| A14 | files-agent | `Sidebar`, `features/files`, `useSelectionStore`, `files.css` | готово: inline, мультивыбор, drag-drop, фильтр, trash/undo |
| A15 | editor-agent | `editor/**`, `EditorPane`, `Preview`, `editor.css` | готово: overflow-меню, split divider, clamp, 100dvh, wikilink autocomplete |
| A16 | calendar-agent | `features/calendar/**` | готово: 4 режима, часы, день, заметка из дня, повестка |
| A17 | search-agent | `CommandPalette`, `features/search`, `search.css` | готово: команды, фильтры, стрелки, история, закладки |

Общий helper склонений: `packages/ui/src/lib/plural.ts`.

## Definition of Done (общий)

- `npx tsc --noEmit` без ошибок в своей зоне.
- `npm run build` проходит.
- Публичные API соответствуют `docs/CONTRACTS.md`.
- Нет `TODO`/`stub` в заявленном объёме (заглушки sync — исключение, они по контракту).
- Отчёт: что сделано, как проверить, что не сделано и почему.
