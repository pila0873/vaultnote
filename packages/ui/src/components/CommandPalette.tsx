import { useEffect, useMemo, useRef, useState } from 'react';
import type { NoteMeta } from '@vaultnote/core';
import { noteFolder, noteName, useAppStore } from '../store/useAppStore';
import { SearchIcon } from './icons';
import { countLabel } from '../features/search/plural';
import '../search.css';

type SectionId = 'commands' | 'notes';

interface PaletteEntry {
  id: string;
  section: SectionId;
  title: string;
  detail: string;
  meta?: string;
  path?: string;
  keywords: string[];
  run?: () => void;
}

const THEME_LABEL: Record<string, string> = {
  'field-log': 'Полевой журнал',
  'carbon-copy': 'Копирка',
};

function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е');
}

function matches(entry: PaletteEntry, query: string): boolean {
  if (!query) return true;
  const haystack = normalize(
    [entry.title, entry.detail, ...entry.keywords].join(' '),
  );
  return normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => haystack.includes(token));
}

function noteEntry(note: NoteMeta, detail?: string): PaletteEntry {
  const folder = noteFolder(note.path);
  return {
    id: `note:${note.path}`,
    section: 'notes',
    title: note.title || noteName(note.path),
    detail: detail ?? (folder ? `${folder}/` : note.path),
    meta: 'заметка',
    path: note.path,
    keywords: [note.path, ...note.aliases, ...note.tags],
  };
}

export function CommandPalette() {
  const open = useAppStore((s) => s.paletteOpen);
  const initialQuery = useAppStore((s) => s.paletteQuery);
  const closePalette = useAppStore((s) => s.closePalette);
  const openNote = useAppStore((s) => s.openNote);
  const notes = useAppStore((s) => s.notes);
  const core = useAppStore((s) => s.core);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openSettings = useAppStore((s) => s.openSettings);
  const setView = useAppStore((s) => s.setView);
  const createNote = useAppStore((s) => s.createNote);
  const createFolder = useAppStore((s) => s.createFolder);
  const activePath = useAppStore((s) => s.activePath);
  const locked = useAppStore((s) => s.locked);
  const requestLockActiveNote = useAppStore((s) => s.requestLockActiveNote);
  const setNotice = useAppStore((s) => s.setNotice);
  const refreshIndex = useAppStore((s) => s.refreshIndex);
  const refreshTree = useAppStore((s) => s.refreshTree);

  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  const [searchHits, setSearchHits] = useState<NoteMeta[]>([]);
  const [snippets, setSnippets] = useState<Record<string, string>>({});
  const [notePhase, setNotePhase] = useState<'idle' | 'loading' | 'error'>('idle');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const parentDir = activePath ? noteFolder(activePath) : '';

  const provider = useMemo(() => {
    const state = core?.sync.getState();
    const id = state?.activeProvider ?? null;
    if (!id) return null;
    return core?.sync.providers().find((item) => item.id === id) ?? null;
  }, [core]);

  const nextTheme = settings.theme === 'carbon-copy' ? 'field-log' : 'carbon-copy';

  const notifyError = (what: string, error: unknown) => {
    setNotice(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
      'error',
    );
  };

  const commands = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [
      {
        id: 'cmd:new-note',
        section: 'commands',
        title: 'Новая заметка',
        detail: parentDir ? `В папке ${parentDir}` : 'В корне vault',
        meta: 'команда',
        keywords: ['note', 'create', 'untitled', 'создать', 'заметка'],
        run: () => {
          void createNote(parentDir).catch((error: unknown) =>
            notifyError('Не удалось создать заметку', error),
          );
        },
      },
      {
        id: 'cmd:new-folder',
        section: 'commands',
        title: 'Новая папка',
        detail: parentDir ? `В папке ${parentDir}` : 'В корне vault',
        meta: 'команда',
        keywords: ['folder', 'mkdir', 'создать', 'каталог', 'папка'],
        run: () => {
          void createFolder(parentDir).catch((error: unknown) =>
            notifyError('Не удалось создать папку', error),
          );
        },
      },
      {
        id: 'cmd:view-notes',
        section: 'commands',
        title: 'Открыть заметки',
        detail: 'Вид редактора',
        meta: 'вид',
        keywords: ['editor', 'notes', 'note', 'заметки', 'редактор', 'файлы'],
        run: () => setView('editor'),
      },
      {
        id: 'cmd:view-graph',
        section: 'commands',
        title: 'Открыть граф',
        detail: 'Связи заметок и тегов',
        meta: 'вид',
        keywords: ['graph', 'links', 'граф', 'связи'],
        run: () => setView('graph'),
      },
      {
        id: 'cmd:view-calendar',
        section: 'commands',
        title: 'Открыть календарь',
        detail: 'Заметки и события по дням',
        meta: 'вид',
        keywords: ['calendar', 'dates', 'календарь', 'даты', 'события'],
        run: () => setView('calendar'),
      },
      {
        id: 'cmd:theme',
        section: 'commands',
        title: `Сменить тему на «${THEME_LABEL[nextTheme]}»`,
        detail: `Сейчас: ${THEME_LABEL[settings.theme] ?? settings.theme}`,
        meta: 'тема',
        keywords: ['theme', 'dark', 'light', 'тема', 'светлая', 'темная', nextTheme],
        run: () => updateSettings({ theme: nextTheme }),
      },
      {
        id: 'cmd:settings',
        section: 'commands',
        title: 'Настройки',
        detail: 'Тема, шрифт, граф',
        meta: 'команда',
        keywords: ['settings', 'preferences', 'настройки', 'параметры'],
        run: () => openSettings(true),
      },
    ];

    if (provider) {
      list.push({
        id: 'cmd:sync',
        section: 'commands',
        title: 'Синхронизировать',
        detail: `Провайдер: ${provider.name}`,
        meta: 'сеть',
        keywords: ['sync', 'push', 'pull', 'синхронизация', 'обновить'],
        run: () => {
          if (!core) return;
          void (async () => {
            try {
              const result = await core.sync.syncNow(provider.id);
              setNotice(
                `${provider.name}: получено ${result.pulled}, отправлено ${result.pushed}, конфликтов ${result.conflicts.length}`,
                'success',
              );
              await refreshIndex();
              await refreshTree();
            } catch (error) {
              notifyError('Синхронизация не удалась', error);
            }
          })();
        },
      });
    }

    if (activePath && !locked[activePath]) {
      list.push({
        id: 'cmd:encrypt',
        section: 'commands',
        title: 'Зашифровать заметку',
        detail: noteName(activePath),
        meta: 'крипто',
        keywords: ['encrypt', 'lock', 'password', 'шифрование', 'пароль', 'замок'],
        run: () => requestLockActiveNote(),
      });
    }

    return list;
  }, [
    activePath,
    core,
    createFolder,
    createNote,
    locked,
    nextTheme,
    parentDir,
    provider,
    refreshIndex,
    refreshTree,
    requestLockActiveNote,
    setNotice,
    setView,
    settings.theme,
    updateSettings,
    openSettings,
  ]);

  const commandHits = useMemo(
    () => commands.filter((entry) => matches(entry, query.trim())),
    [commands, query],
  );

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setActive(0);
    setSearchHits([]);
    setSnippets({});
    setNotePhase('idle');
    setNoteError(null);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open) return;
    const raw = query.trim();
    if (!raw || raw.startsWith('#')) {
      setSearchHits([]);
      setSnippets({});
      setNotePhase('idle');
      setNoteError(null);
      return;
    }
    if (raw.length < 2 || !core) {
      setSearchHits([]);
      setSnippets({});
      setNotePhase('idle');
      return;
    }

    let cancelled = false;
    setNotePhase('loading');
    setNoteError(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const results = await core.search.query(raw, { limit: 10 });
          if (cancelled) return;
          setSearchHits(
            results
              .map((result) => notes.find((note) => note.path === result.path))
              .filter((note): note is NoteMeta => Boolean(note)),
          );
          setSnippets(
            Object.fromEntries(
              results.map((result) => [
                result.path,
                result.snippet.replace(/\s+/g, ' ').trim(),
              ]),
            ),
          );
          setNotePhase('idle');
        } catch (error) {
          if (cancelled) return;
          setSearchHits([]);
          setSnippets({});
          setNotePhase('error');
          setNoteError(error instanceof Error ? error.message : String(error));
        }
      })();
    }, 140);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, core, notes, nonce]);

  const noteEntries = useMemo<PaletteEntry[]>(() => {
    const raw = query.trim();
    const list: PaletteEntry[] = [];
    const seen = new Set<string>();

    const push = (note: NoteMeta, detail?: string) => {
      if (seen.has(note.path)) return;
      seen.add(note.path);
      const entry = noteEntry(note, detail);
      const snippet = snippets[note.path];
      list.push(snippet ? { ...entry, detail: snippet } : entry);
    };

    if (!raw) {
      [...notes]
        .sort((a, b) => b.mtime - a.mtime)
        .slice(0, 6)
        .forEach((note) => push(note));
      return list;
    }

    if (raw.startsWith('#')) {
      const tag = raw.slice(1).toLowerCase();
      if (!tag) return list;
      notes
        .filter((note) =>
          note.tags.some((item) => {
            const value = item.toLowerCase();
            return value === tag || value.startsWith(`${tag}/`);
          }),
        )
        .slice(0, 12)
        .forEach((note) => push(note, `#${tag} · ${note.path}`));
      return list;
    }

    const needle = normalize(raw);
    const local = notes
      .filter(
        (note) =>
          normalize(note.title).includes(needle) ||
          normalize(note.path).includes(needle) ||
          note.aliases.some((alias) => normalize(alias).includes(needle)),
      )
      .slice(0, 6);
    local.forEach((note) => push(note));

    if (raw.length >= 2) {
      searchHits.forEach((note) => push(note));
    }

    return list.slice(0, 12);
  }, [notes, query, searchHits, snippets]);

  const items = useMemo<PaletteEntry[]>(
    () => [...commandHits, ...noteEntries],
    [commandHits, noteEntries],
  );

  useEffect(() => {
    setActive((value) => (items.length === 0 ? 0 : Math.min(value, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>('.vn-cmd__item.is-active');
    node?.scrollIntoView({ block: 'nearest' });
  }, [active, items.length]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const activate = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    closePalette();
    if (entry.section === 'notes') {
      if (entry.path) void openNote(entry.path);
      return;
    }
    entry.run?.();
  };

  const sectionOffset = commandHits.length;

  const renderItem = (entry: PaletteEntry, index: number) => (
    <button
      type="button"
      key={entry.id}
      className={`vn-cmd__item${index === active ? ' is-active' : ''}`}
      title={entry.detail}
      onMouseEnter={() => setActive(index)}
      onClick={() => activate(entry)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          closePalette();
        }
      }}
    >
      <span className="vn-cmd__title">{entry.title}</span>
      <span className="vn-cmd__detail">{entry.detail}</span>
      {entry.meta ? <span className="vn-cmd__meta">{entry.meta}</span> : null}
    </button>
  );

  const empty = items.length === 0 && notePhase === 'idle';

  return (
    <div
      className="vn-cmd-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closePalette();
      }}
    >
      <div
        className="vn-cmd"
        role="dialog"
        aria-modal="true"
        aria-label="Палитра команд и поиск заметок"
      >
        <div className="vn-cmd__head">
          <span className="vn-cmd__glyph" aria-hidden="true">
            <SearchIcon size={14} />
          </span>
          <input
            ref={inputRef}
            className="vn-cmd__input"
            value={query}
            placeholder="Команда, заметка или #тег"
            aria-label="Команда, заметка или тег"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                closePalette();
                return;
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((value) =>
                  items.length === 0 ? 0 : (value + 1) % items.length,
                );
                return;
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((value) =>
                  items.length === 0 ? 0 : (value - 1 + items.length) % items.length,
                );
                return;
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                activate(items[active]);
              }
            }}
          />
          <kbd className="vn-cmd__kbd">Esc</kbd>
        </div>

        <div className="vn-cmd__body" ref={listRef}>
          {commandHits.length > 0 ? (
            <div className="vn-cmd__section" role="group" aria-label="Команды">
              <span className="vn-cmd__section-label">Команды</span>
              <span className="vn-cmd__section-count">{commandHits.length}</span>
              {commandHits.map((entry, index) => renderItem(entry, index))}
            </div>
          ) : null}

          {noteEntries.length > 0 || notePhase !== 'idle' ? (
            <div className="vn-cmd__section" role="group" aria-label="Заметки">
              <span className="vn-cmd__section-label">
                {query.trim().startsWith('#') ? 'По тегу' : 'Заметки'}
              </span>
              <span className="vn-cmd__section-count">{noteEntries.length}</span>
              {notePhase === 'error' ? (
                <div className="vn-cmd__note-state is-error">
                  <span>{noteError ?? 'Поиск не удался.'}</span>
                  <button
                    type="button"
                    className="vn-cmd__retry"
                    onClick={() => setNonce((value) => value + 1)}
                  >
                    Повторить
                  </button>
                </div>
              ) : null}
              {notePhase === 'loading' && noteEntries.length === 0 ? (
                <div className="vn-cmd__note-state">Ищем…</div>
              ) : null}
              {noteEntries.map((entry, index) =>
                renderItem(entry, sectionOffset + index),
              )}
            </div>
          ) : null}

          {empty ? (
            <div className="vn-cmd__empty">
              {query.trim()
                ? `Ничего нет по «${query.trim()}».`
                : 'Начните печатать: команда, имя заметки или #тег.'}
            </div>
          ) : null}
        </div>

        <div className="vn-cmd__foot">
          <span>↑ ↓ выбрать</span>
          <span>Enter выполнить</span>
          <span className="vn-cmd__foot-count">
            {countLabel(commandHits.length, 'команда', 'команды', 'команд')} ·{' '}
            {countLabel(noteEntries.length, 'заметка', 'заметки', 'заметок')}
          </span>
        </div>
      </div>
    </div>
  );
}
