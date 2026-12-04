# Синхронизация vaultnote

## Модель

- **Файловый уровень**, без CRDT. Источник истины — Markdown-файлы в vault.
- Провайдеры:
  - `github` — **рабочий**, приватный репозиторий через REST Contents API.
  - `own-server`, `google-drive`, `dropbox` — заглушки (`NOT_IMPLEMENTED`), но с рабочим интерфейсом и UI-формой.
- Синхронизируются только текстовые расширения (allowlist в `packages/core/src/sync/index.ts`).
  Бинарники и служебные папки (`.vault`, `.git`) пропускаются.

## Репозитории

| Репозиторий | Роль |
|---|---|
| `pila0873/Skrynia` | код проекта, публикация |
| `pila0873/SyncGit` | **vault** для синхронизации ПК ↔ Android |

`SyncGit` — корень vault. Приложение синхронизирует его содержимое.

## Конфиг и состояние

Пишутся в `.vault/` внутри vault (не синхронизируются):

- `.vault/sync/config.json` — repo/branch/path по провайдерам. **PAT здесь нет.**
- `.vault/sync/state.json` — `lastSync` и baseline-хеши для определения конфликтов.
- Токен — `localStorage["vaultnote.sync.token.github"]` (техдолг v1; нужен keychain/stronghold/secure storage).

## Семантика

**Pull**
1. Рекурсивный листинг дерева репозитория.
2. Для каждого текстового файла: сравнение remote-хеша с baseline.
3. Если локально не менялось — запись remote-версии.
4. Если менялось с обеих сторон — локальная версия уходит в `<name>.conflict-<ts>.<ext>`, в рабочем пути остаётся remote.
5. После `.md` вызывается `index.updateFile`.

**Push**
1. Обход `vault.tree()`.
2. Пропуск бинарников и локальных `.conflict-*`.
3. `PUT` с `sha` для существующих файлов, без `sha` — для новых.
4. При обоюдных изменениях — конфликт-копия, remote не перезаписывается.

**`syncNow(id)`** = pull + push, объединяет результаты и публикует `sync:status`.

## Статусы

`idle` · `syncing` · `error` · `offline` (сетевая ошибка fetch).

## Проверка на ПК и телефоне

1. Настроить GitHub-провайдер: `repo = pila0873/SyncGit`, `branch = main`, PAT с `Contents: Read and write`.
2. **ПК:** изменить заметку → Push → проверить коммит в GitHub.
3. **Android:** Pull → заметка появляется в vault.
4. Обратно: изменить на телефоне → Push → Pull на ПК.
5. Конфликт: изменить одну заметку с двух сторон → Pull на одной стороне → рядом появится `*.conflict-<ts>.md`.

## Ограничения v1

- Нет удаления remote при локальном удалении (push не делает DELETE).
- Нет CRDT/live-collab.
- RRULE-исключения (`EXDATE`) не разворачиваются.
- Большие файлы с `encoding != base64` пропускаются.
- Android: фоновый sync пока ручной (нет WorkManager-воркера).
