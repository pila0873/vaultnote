# Архитектура

vaultnote состоит из переносимого ядра, общего React UI и двух оболочек: Tauri для Windows и Capacitor для Android.

## Слои

```
Platform (Tauri / Capacitor / browser)
        │  StorageAdapter + NotificationAdapter
        ▼
CoreAPI
├── VaultService        файлы и дерево vault
├── IndexService        ссылки, теги, заголовки, backlinks
├── GraphService        локальный и полный граф
├── SearchService       полнотекстовый поиск
├── DocumentService     PDF / DOCX / XLSX
├── CalendarService     события, ICS, напоминания
└── SyncService         GitHub, own-server, облака
        │  EventBus
        ▼
React UI: файлы, редактор, граф, календарь, документы, настройки
```

## Инварианты

1. Ядро не импортирует React и не обращается к ОС напрямую.
2. UI не использует `fs`, `@tauri-apps/api` или `@capacitor/*` напрямую, только `Platform`.
3. Vault это обычная папка с Markdown. Индекс является кэшем и пересобирается.
4. Все пути внутри vault относительные, POSIX-разделители.
5. Ошибки ввода возвращаются как `VaultError` с кодом.

## Платформы

- **Tauri**: Rust-команды для файлов, диалогов и внешних приложений.
- **Capacitor**: app-private storage, локальные уведомления, share, file-opener.
- **browser**: in-memory адаптер для разработки и тестов.

## Документы

- PDF: pdf.js, аннотации в sidecar JSON.
- DOCX: mammoth, просмотр HTML.
- XLSX: ExcelJS, значения и формулы.

## Синхронизация

Файловый уровень, без CRDT. GitHub-провайдер читает и пишет через REST Contents API. Конфликты разрешаются конфликт-копиями. Подробности в [SYNC.md](SYNC.md).

## Шифрование

AES-GCM-256, ключ из PBKDF2-SHA256. Шифруется заметка целиком или отдельный фрагмент. Пароль не сохраняется. Подробности в [CRYPTO.md](CRYPTO.md).

## Стек

TypeScript, React 19, Vite, CodeMirror 6, d3-force, SQLite WASM, Tauri 2, Capacitor 9.
