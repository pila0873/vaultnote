// Демо-vault для browser-адаптера и mock-ядра.
// Набор заметок специально связан ссылками и тегами, чтобы граф/бэклинки
// были непустыми на первом запуске.

export const DEMO_VAULT_ROOT = 'vaultnote-demo';

export const DEMO_VAULT: Record<string, string> = {
  'README.md': `---
tags: [start, vaultnote]
---
# Vaultnote

Локальный vault: обычные Markdown-файлы на диске, ссылки между заметками,
теги, граф и полнотекстовый поиск. Ядро ничего не знает про React, UI ничего
не знает про файловую систему.

## Куда идти дальше

- [[Projects/Vaultnote|Проект Vaultnote]] — что строим и зачем
- [[Projects/Graph Engine|Движок графа]] — d3-force, BFS, локальный граф
- [[Projects/Editor Architecture|Архитектура редактора]] — CodeMirror 6
- [[Notes/Zettelkasten]] — методология заметок
- [[Areas/Productivity]] — рабочая система

## Статус M1

UI работает на mock-адаптере: файлы живут в памяти, индекс строится на лету.
Когда ядро соберётся, подмена происходит в одном месте — \`src/core/client.ts\`.

#start #vaultnote
`,

  'Projects/Vaultnote.md': `---
tags: [project, vaultnote]
aliases: [Vaultnote]
---
# Проект Vaultnote

Аналог Obsidian: local-first, Markdown, граф связей, встроенные плагины,
документы Office/PDF, календарь и sync. Один UI на две оболочки: Tauri для
десктопа и Capacitor для Android.

## Инварианты

1. Ядро не импортирует React и не трогает ОС напрямую — только через \`Platform\`.
2. UI не импортирует \`fs\`/\`@tauri-apps/api\`/\`@capacitor/*\`.
3. \`.vault/index.sqlite\` — кэш. Источник истины — файлы.

## Связанное

- [[Projects/Graph Engine]] — как выглядит граф
- [[Projects/Editor Architecture]] — редактор и превью
- [[Notes/Linking Notes]] — зачем ссылки

#project #vaultnote #architecture
`,

  'Projects/Graph Engine.md': `---
tags: [project, graph]
---
# Движок графа

Граф строится из индекса: узлы — заметки и теги, рёбра — wikilink-ссылки и
привязки тегов. Локальный граф — BFS от выбранной заметки на глубину \`depth\`.

## Что важно

- Степень узла (\`degree\`) управляет радиусом на канвасе.
- \`limit\` защищает от больших vault: по умолчанию 5000 узлов.
- Узлы тегов имеют id вида \`#tag:name\`.

## Реализация в UI

Canvas + d3-force. Зум колесом, пан перетаскиванием фона, перетаскивание узлов,
клик по узлу открывает заметку, клик по фону сбрасывает вид.

Смотри также [[Projects/Vaultnote]] и [[Notes/Linking Notes]].

#project #graph #d3
`,

  'Projects/Editor Architecture.md': `---
tags: [project, editor]
---
# Архитектура редактора

CodeMirror 6 в одном компоненте, обновления буфера — через состояние приложения.
Подсветка wikilink и тегов сделана декорациями расширения \`ViewPlugin\`.

## Режимы

- \`edit\` — только редактор;
- \`split\` — редактор и превью рядом;
- \`preview\` — только отрендеренный Markdown.

Превью — \`markdown-it\` с кастомным inline-правилом для ссылок в двойных
квадратных скобках. Клик по ссылке в превью открывает нужную заметку.

Сохранение — debounce 400 мс через \`CoreAPI.vault.write\`.

#project #editor #codemirror
`,

  'Notes/Zettelkasten.md': `---
tags: [notes, methodology]
---
# Zettelkasten

Метод: одна заметка — одна мысль. Заметки связываются ссылками, а не папками.
Папки нужны для грубой навигации, связи — для смысла.

## Правила

1. Атомарность: одна идея на заметку.
2. Своими словами, не копипаста.
3. Ссылка на источник и на соседние идеи.
4. Индексные заметки собирают входы в тему.

Связанное: [[Notes/Linking Notes]], [[Areas/Productivity]].

#notes #methodology #zettelkasten
`,

  'Notes/Linking Notes.md': `---
tags: [notes, linking]
---
# Связывание заметок

Ссылки важнее иерархии. Когда заметок больше сотни, папки перестают работать,
а обратные ссылки начинают.

## Бэклинки

Для каждой заметки индекс хранит список входящих ссылок с контекстом —
строкой вокруг ссылки, до 200 символов. Это правая панель в UI.

## Битая ссылка

Если цель не разрешилась, ссылка остаётся битой и попадает в
\`getBrokenLinks()\`. В графе такие рёбра не рисуются.

См. [[Notes/Zettelkasten]] и [[Projects/Graph Engine]].

#notes #linking #backlinks
`,

  'Areas/Productivity.md': `---
tags: [area, productivity]
---
# Продуктивность

Рабочая система: входящие → ежедневные заметки → проекты → области.

## Ежедневный цикл

- Утром: [[Daily/2026-12-03|дневная заметка]], три задачи.
- В течение дня: всё новое — во входящие, не в голову.
- Вечером: разбор входящих, ссылки на проекты.

## Проекты

- [[Projects/Vaultnote]] — основной
- [[Projects/Graph Engine]]
- [[Projects/Editor Architecture]]

#area #productivity #gtd
`,

  'Daily/2026-12-03.md': `---
tags: [daily]
---
# 2026-12-03

## Задачи

- [x] Каркас UI: layout, sidebar, tabs
- [x] CodeMirror + превью
- [ ] Граф: локальный вид и зум
- [ ] Проверить сборку

## Заметки дня

Собрал [[Projects/Vaultnote]] на mock-адаптере. Дальше — [[Projects/Graph Engine]]
и связность через [[Notes/Linking Notes]].

#daily
`,
};

/** Имена папок, которые нужно создать в памяти до записи файлов. */
export const DEMO_FOLDERS = ['Projects', 'Notes', 'Areas', 'Daily'];
