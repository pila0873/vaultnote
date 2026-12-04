# REDESIGN M5 — план работ

Источник направления: `DESIGN.md`. Фильтр: `.opencode/skills/antislop*`.
Палитра: `Палитра.md` (внешний файл, прочитан).

## Текущие ограничения (аудит)

- Тема: самодельные `--bg/--text/--accent`, нет семантических `--color-*`,
  нет 5 пресетов.
- Sidebar: только дерево и поиск. Нет создания заметки/папки, сортировки,
  сворачивания всех, контекстного меню, иконок папок.
- Topbar: текстовый breadcrumb вместо файлового менеджера/поиска/закладок.
- Редактор: CodeMirror без тулбара форматирования.
- Календарь: inline-стили, сетка 7×6, нет заметок по дням, нет раскладки
  «недели колонками».
- Нет закладок.
- Нет шифрования (ни файла, ни фрагмента).
- Тема в store: `'dark' | 'light'`, нужен `ThemeId`.

## Архитектурные решения

1. **Токены**: добавляем `themes.css` с `--color-*`; старые `--bg` и др.
   становятся алиасами. Компоненты не переписываем целиком.
2. **CSS по зонам**, чтобы агенты не конфликтовали:
   - `styles.css` + `themes.css` — design-agent
   - `shell.css` — shell-agent
   - `editor.css` — editor-agent
   - `calendar.css` — calendar-agent
   - `crypto.css` — crypto-agent
3. **Store — зона lead**. Агенты вызывают готовые действия, не редактируют
   `useAppStore.ts`.
4. **Шифрование**: WebCrypto AES-GCM + PBKDF2. Passphrase не хранится.
   Формат конверта версионирован. Файл шифруется целиком; фрагмент — токеном.
5. **Календарь**: заметки дня берутся из `notes` по frontmatter `date`,
   имени `YYYY-MM-DD.md` и `linkedNote` событий.

## Агенты и зоны

| ID | Агент | Зона | Задача |
|---|---|---|---|
| A7 | design-agent | `styles.css`, `themes.css` | Семантические токены, 5 пресетов, antislop-полировка оболочки |
| A8 | shell-agent | `components/Header|Sidebar|Tabs|ContextMenu|icons`, `shell.css`, `features/search` | Topbar, вкладки Files/Search/Bookmarks, тулбар, контекстное меню, иконки |
| A9 | editor-agent | `editor/**`, `components/EditorPane.tsx`, `lib/markdown.ts`, `editor.css` | Word-тулбар, Markdown-команды, highlight, фрагментное шифрование (кнопка) |
| A10 | calendar-agent | `features/calendar/**`, `calendar.css` | Новый календарь, недели колонками, заметки по дням |
| A11 | crypto-agent | `core/src/crypto/**`, `features/crypto/**`, `crypto.css` | AES-GCM модуль, passphrase-диалог, тесты |
| — | lead | `store/useAppStore.ts`, интеграция, сборка | Действия store, крипто-интеграция, QA |

## Dependencies

```
DESIGN.md (lead) ─► A7 ─► A8/A9/A10 (читают токены)
                  ─► A11 (независим)
Store actions (lead) ─► A8/A9
A7/A8/A9/A10/A11 ─► lead integration ─► QA ─► Android rebuild
```

## Acceptance

- 5 пресетов переключаются и сохраняются; контраст AA проверен.
- Создание заметки/папки, сортировка, свернуть всё, контекстное меню работают.
- Закладки: добавить/убрать/перейти.
- Иконки папок и файлов на месте.
- Календарь: недели колонками, заметки в днях, создание события работает.
- Редактор: тулбар вставляет Markdown, undo/redo, списки, таблица, callout.
- Шифрование: файл шифруется/расшифровывается, фрагмент скрывается в превью.
- `tsc --noEmit` 0, `vitest` зелёный, `vite build` зелёный, Android APK собирается.
- Delivery Gate antislop: PASS/FAIL по каждому пункту.
