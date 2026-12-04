# Архитектура vaultnote

Аналог Obsidian: local-first vault, Markdown, граф, ссылки/теги, встроенные плагины,
документы Office/PDF (MVP), календарь, sync (GitHub primary), Android.

## Стек (зафиксирован)

| Слой | Технология | Почему |
|---|---|---|
| Ядро | TypeScript (`packages/core`) | Один код для desktop и Android |
| UI | React 19 + Vite + CodeMirror 6 + Zustand | Быстрый редактор, общий для оболочек |
| Граф | d3-force + Canvas/WebGL (sigma при >5k) | Масштабируемость |
| Индекс | SQLite WASM (`sql.js`), fallback in-memory | Переносимо, без нативных бинарников |
| Desktop | Tauri 2 (Rust-шелл, тонкий) | Малый размер, нативные FS/уведомления |
| Android | Capacitor 6 + Gradle | **NDK нет** → Capacitor дешевле Tauri-mobile |

> Важно: Android-сборка идёт через Capacitor, потому что в окружении нет Android NDK
> и Rust-таргетов под Android. Desktop — Tauri (MSVC-таргет установлен).

## Структура репозитория

```
vaultnote/
├── package.json            # единый набор зависимостей (monorepo-lite)
├── vite.config.ts          # сборка UI в dist/
├── index.html
├── tsconfig.json
├── packages/
│   ├── core/src/           # ядро: vault, index, graph, search, docs, calendar, sync
│   └── ui/src/             # React UI + platform-адаптеры
├── apps/
│   ├── desktop/src-tauri/  # Tauri 2 шелл + Rust-команды FS
│   └── mobile/             # Capacitor + android/
├── docs/                   # контракты, доска, QA
└── dist/                   # артефакт сборки UI (общий для обеих оболочек)
```

## Поток данных

```
Platform (Tauri / Capacitor / browser)
        │  StorageAdapter + NotificationAdapter
        ▼
CoreAPI ── VaultService ──► IndexService ──► GraphService / SearchService
        ├── DocumentService (pdf/docx/xlsx)
        ├── CalendarService (local + ICS + Google/CalDAV)
        └── SyncService (GitHub primary + stubs)
        │  EventBus
        ▼
UI (React): explorer, editor, backlinks, tags, graph, documents, calendar, settings
```

Ключевые инварианты:
1. Ядро не импортирует React и не трогает ОС напрямую.
2. UI не импортирует `fs`/`@tauri-apps/api`/`@capacitor/*` — только `Platform`.
3. `.vault/index.sqlite` — **кэш**, источник истины — файлы. Удаление → пересборка.

## Платформенные адаптеры

| Адаптер | Файл | Владелец |
|---|---|---|
| browser (mock) | `packages/ui/src/platform/browser.ts` | ui-agent |
| tauri | `packages/ui/src/platform/tauri.ts` + `apps/desktop/src-tauri` | core-agent |
| capacitor | `packages/ui/src/platform/capacitor.ts` | android-qa-agent |

## Синхронизация

- **GitHub (primary):** приватный репозиторий, REST Contents API, PAT.
  Pull = обход дерева + `GET contents`, push = `PUT contents` (коммит на файл/батч).
- **own-server:** заглушка с рабочим интерфейсом и UI-формой.
- **google-drive / dropbox:** заглушки.
- Конфликты v1: файл-уровень, `name.conflict-<timestamp>.md`, без CRDT.

## Документы — скоуп MVP

| Формат | Чтение | Редактирование |
|---|---|---|
| PDF | pdf.js, поиск, выделение | аннотации (sidecar JSON) |
| DOCX | mammoth/docx-preview | нет (escape hatch: внешнее приложение) |
| XLSX | ExcelJS, значения + формулы как текст | нет в v1 (фаза 5) |

## Не-цели v1

- Полноценный WYSIWYG DOCX.
- Редактирование PDF-текста с reflow.
- CRDT/live-collab.
- Сторонние плагины (только встроенные).
- Синхронизация через собственный сервер (только заглушка).
