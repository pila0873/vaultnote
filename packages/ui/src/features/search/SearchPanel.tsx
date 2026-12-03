import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FileKind, NoteMeta, SearchResult } from '@vaultnote/core';
import { noteName, useAppStore } from '../../store/useAppStore';
import { CloseIcon, SearchIcon } from '../../components/icons';
import { Highlight } from './highlight';
import { countLabel, pluralRu } from './plural';
import {
  clearRecentQueries,
  readRecentQueries,
  rememberQuery,
} from './recentQueries';
import { useSearchRequest } from './searchRequest';

type Phase = 'idle' | 'loading' | 'ready' | 'error';
type KindFilter = 'all' | FileKind;

const DEBOUNCE_MS = 250;

const KIND_OPTIONS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'Все типы' },
  { id: 'md', label: 'Заметки' },
  { id: 'pdf', label: 'PDF' },
  { id: 'docx', label: 'DOCX' },
  { id: 'xlsx', label: 'XLSX' },
  { id: 'image', label: 'Изображения' },
  { id: 'other', label: 'Прочее' },
];

function kindOf(path: string, known: Map<string, FileKind>): FileKind {
  return known.get(path) ?? (/\.md$/i.test(path) ? 'md' : 'other');
}

/** Тег без текста: store.searchNotes требует запрос, поэтому фильтруем индекс сами. */
function tagOnlyHits(notes: NoteMeta[], tag: string): SearchResult[] {
  const needle = tag.toLowerCase();
  return notes
    .filter((note) =>
      note.tags.some((item) => {
        const value = item.toLowerCase();
        return value === needle || value.startsWith(`${needle}/`);
      }),
    )
    .slice(0, 100)
    .map((note) => ({
      path: note.path,
      title: note.title,
      snippet: '',
      score: 0,
      matches: [],
    }));
}

export function SearchPanel() {
  const searchNotes = useAppStore((s) => s.searchNotes);
  const openNote = useAppStore((s) => s.openNote);
  const notes = useAppStore((s) => s.notes);
  const tags = useAppStore((s) => s.tags);
  const request = useSearchRequest();

  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [folder, setFolder] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    setRecent(readRecentQueries());
  }, []);

  useEffect(() => {
    if (request.seq === 0) return;
    setQuery(request.query);
    setTag('');
    setKind('all');
    setFolder('');
    inputRef.current?.focus();
  }, [request]);

  const kindByPath = useMemo(() => {
    const map = new Map<string, FileKind>();
    for (const note of notes) map.set(note.path, note.kind);
    return map;
  }, [notes]);

  useEffect(() => {
    const raw = query.trim();
    // «#тег» в поле поиска работает как фильтр по тегу, даже без select.
    const hashTag = !tag && raw.startsWith('#')
      ? (raw.slice(1).trim().split(/\s+/)[0] ?? '')
      : '';
    const effectiveTag = tag || hashTag;
    const q = hashTag ? raw.slice(1 + hashTag.length).trim() : raw;

    if (!q && !effectiveTag) {
      setResults([]);
      setPhase('idle');
      setError(null);
      return;
    }

    let cancelled = false;
    setPhase('loading');
    setError(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const hits = !q && effectiveTag
            ? tagOnlyHits(notes, effectiveTag)
            : await searchNotes(q, {
                limit: 100,
                tags: effectiveTag ? [effectiveTag] : undefined,
              });
          if (cancelled) return;
          setResults(hits);
          setPhase('ready');
        } catch (err) {
          if (cancelled) return;
          setResults([]);
          setPhase('error');
          setError(err instanceof Error ? err.message : String(err));
        }
      })();
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, tag, searchNotes, nonce, notes]);

  const visible = useMemo(() => {
    const prefix = folder.trim().toLowerCase().replace(/^\/+/, '');
    return results.filter((result) => {
      if (kind !== 'all' && kindOf(result.path, kindByPath) !== kind) return false;
      if (prefix && !result.path.toLowerCase().includes(prefix)) return false;
      return true;
    });
  }, [results, kind, folder, kindByPath]);

  const filtersActive = Boolean(tag || folder.trim() || kind !== 'all');

  useEffect(() => {
    setActive(0);
  }, [visible.length, query, tag, kind, folder]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>('.vn-search__result.is-active');
    node?.scrollIntoView({ block: 'nearest' });
  }, [active, visible]);

  const remember = useCallback((value: string) => {
    setRecent((current) => rememberQuery(value, current));
  }, []);

  const open = useCallback(
    (result: SearchResult | undefined) => {
      if (!result) return;
      remember(query);
      void openNote(result.path);
    },
    [openNote, query, remember],
  );

  const resetAll = () => {
    setQuery('');
    setTag('');
    setKind('all');
    setFolder('');
    setError(null);
    inputRef.current?.focus();
  };

  const status =
    phase === 'idle'
      ? null
      : phase === 'loading'
        ? results.length > 0
          ? 'Обновляем…'
          : 'Ищем…'
        : phase === 'error'
          ? null
          : `${countLabel(visible.length, 'результат', 'результата', 'результатов')}${
              visible.length !== results.length ? ` из ${results.length}` : ''
            }`;

  const showRecents = phase === 'idle' && recent.length > 0;

  return (
    <section className="vn-search" aria-label="Поиск по vault">
      <div className="vn-search__field">
        <SearchIcon size={14} />
        <input
          ref={inputRef}
          type="search"
          value={query}
          aria-label="Поиск по заметкам и документам"
          placeholder="Слово, имя файла или #тег"
          autoComplete="off"
          spellCheck={false}
          aria-controls="vn-search-results"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              if (query) {
                setQuery('');
              } else {
                inputRef.current?.blur();
              }
              return;
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (visible.length > 0) {
                setActive((value) => (value + 1) % visible.length);
              }
              return;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              if (visible.length > 0) {
                setActive((value) => (value - 1 + visible.length) % visible.length);
              }
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              if (query.trim()) remember(query);
              open(visible[active] ?? visible[0]);
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="vn-search__clear"
            aria-label="Очистить поиск"
            title="Очистить поиск"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
          >
            <CloseIcon size={12} />
          </button>
        ) : null}
      </div>

      <div className="vn-search__filters" role="group" aria-label="Фильтры поиска">
        <select
          className="vn-search__select"
          value={tag}
          aria-label="Фильтр по тегу"
          onChange={(event) => setTag(event.target.value)}
        >
          <option value="">Все теги</option>
          {tags.map((item) => (
            <option key={item.name} value={item.name}>
              #{item.name} ({item.count})
            </option>
          ))}
        </select>
        <select
          className="vn-search__select"
          value={kind}
          aria-label="Фильтр по типу файла"
          onChange={(event) => setKind(event.target.value as KindFilter)}
        >
          {KIND_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <input
          className="vn-search__path"
          value={folder}
          aria-label="Фильтр по пути"
          placeholder="Путь: notes/projects"
          spellCheck={false}
          onChange={(event) => setFolder(event.target.value)}
        />
      </div>

      <div className="vn-search__meta">
        <span
          className={`vn-search__count${phase === 'error' ? ' is-error' : ''}`}
          role="status"
          aria-live="polite"
        >
          {phase === 'error'
            ? (error ?? 'Поиск не удался.')
            : (status ?? (filtersActive ? 'Фильтр без запроса.' : 'Текст, имя файла или #тег.'))}
        </span>
        {phase !== 'idle' || filtersActive ? (
          <button
            type="button"
            className="vn-search__reset"
            onClick={resetAll}
            disabled={!query && !filtersActive}
          >
            Сбросить
          </button>
        ) : null}
      </div>

      {phase === 'error' ? (
        <div className="vn-search__state is-error">
          <p>Запрос не выполнился.</p>
          <button
            type="button"
            className="vn-search__action"
            onClick={() => setNonce((value) => value + 1)}
          >
            Повторить
          </button>
        </div>
      ) : null}

      {phase === 'ready' && visible.length === 0 ? (
        <div className="vn-search__state">
          <p>
            {query.trim()
              ? `Ничего не найдено по «${query.trim()}».`
              : 'Под выбранный тег ничего не подходит.'}
          </p>
          <button type="button" className="vn-search__action" onClick={resetAll}>
            {filtersActive ? 'Сбросить фильтры' : 'Очистить запрос'}
          </button>
        </div>
      ) : null}

      {showRecents ? (
        <div className="vn-search__recent">
          <div className="vn-search__recent-head">
            <span>Недавние запросы</span>
            <button
              type="button"
              className="vn-search__reset"
              onClick={() => setRecent(clearRecentQueries())}
            >
              Очистить
            </button>
          </div>
          <ul className="vn-search__recent-list">
            {recent.map((item) => (
              <li key={item}>
                <button
                  type="button"
                  className="vn-search__recent-item"
                  onClick={() => {
                    setQuery(item);
                    inputRef.current?.focus();
                  }}
                >
                  {item}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {visible.length > 0 ? (
        <ul
          className={`vn-search__results${phase === 'loading' ? ' is-refreshing' : ''}`}
          ref={listRef}
          id="vn-search-results"
          aria-label="Результаты поиска"
        >
          {visible.map((result, index) => (
            <li key={result.path}>
              <button
                type="button"
                className={`vn-search__result${index === active ? ' is-active' : ''}`}
                title={result.path}
                onMouseEnter={() => setActive(index)}
                onClick={() => open(result)}
              >
                <span className="vn-search__result-title">
                  <Highlight
                    text={result.title || noteName(result.path)}
                    query={query}
                  />
                </span>
                <span className="vn-search__result-snippet">
                  <Highlight
                    text={result.snippet.replace(/\s+/g, ' ').trim() || result.path}
                    query={query}
                  />
                </span>
                <span className="vn-search__result-path">{result.path}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {visible.length > 0 ? (
        <p className="vn-search__foot">
          ↑ ↓ выбрать · Enter открыть · {visible.length}{' '}
          {pluralRu(visible.length, 'попадание', 'попадания', 'попаданий')}
        </p>
      ) : null}
    </section>
  );
}
