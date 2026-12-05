import { useState } from 'react';
import type { ComponentType } from 'react';
import { noteFolder, useAppStore, type MainView, type ThemeId } from '../store/useAppStore';
import { requestSearch } from '../features/search';
import { requestInlineCreate } from '../features/files/createRequest';
import {
  BookmarkIcon,
  CalendarIcon,
  GraphIcon,
  MarkIcon,
  MenuIcon,
  LockIcon,
  NoteIcon,
  NotePlusIcon,
  PanelRightIcon,
  SearchIcon,
  SettingsIcon,
  ThemeIcon,
} from './icons';

const VIEWS: { id: MainView; label: string; Icon: ComponentType<{ size?: number }> }[] = [
  { id: 'editor', label: 'Заметка', Icon: NoteIcon },
  { id: 'graph', label: 'Граф', Icon: GraphIcon },
  { id: 'calendar', label: 'Календарь', Icon: CalendarIcon },
];

const QUICK_THEME: Record<string, ThemeId> = {
  'field-log': 'carbon-copy',
  'carbon-copy': 'field-log',
};

export function Header() {
  const activePath = useAppStore((s) => s.activePath);
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const settings = useAppStore((s) => s.settings);
  const bookmarks = useAppStore((s) => s.bookmarks);
  const locked = useAppStore((s) => s.locked);
  const requestLockActiveNote = useAppStore((s) => s.requestLockActiveNote);
  const toggleBookmark = useAppStore((s) => s.toggleBookmark);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openSettings = useAppStore((s) => s.openSettings);
  const openPalette = useAppStore((s) => s.openPalette);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleRight = useAppStore((s) => s.toggleRight);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);


  const [query, setQuery] = useState('');

  const isBookmarked = activePath ? bookmarks.includes(activePath) : false;
  const isLocked = activePath ? Boolean(locked[activePath]) : false;
  const nextTheme = QUICK_THEME[settings.theme] ?? 'field-log';
  const createHere = activePath ? noteFolder(activePath) : '';

  const runSearch = () => {
    const q = query.trim();
    setSidebarTab('search');
    requestSearch(q);
    if (window.innerWidth < 900) toggleSidebar(true);
  };

  return (
    <header className="topbar shell-topbar">
      <button
        type="button"
        className="icon-button nav-toggle"
        aria-label="Показать файлы"
        onClick={() => toggleSidebar()}
      >
        <MenuIcon size={17} />
      </button>

      <div className="topbar-brand">
        <span className="brand-mark" aria-hidden="true">
          <MarkIcon size={15} />
        </span>
        <span className="brand-name">vaultnote</span>
      </div>

      <nav className="topbar-nav" aria-label="Рабочие виды">
        {VIEWS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`topbar-nav-item${view === id ? ' is-active' : ''}`}
            aria-current={view === id ? 'page' : undefined}
            aria-label={label}
            onClick={() => {
              setView(id);
              if (window.innerWidth < 900) toggleSidebar(false);
            }}
          >
            <Icon size={14} />
            <span className="topbar-nav-label">{label}</span>
          </button>
        ))}
      </nav>

      <form
        className="topbar-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          runSearch();
        }}
      >
        <SearchIcon size={14} />
        <input
          type="search"
          value={query}
          aria-label="Глобальный поиск по vault"
          placeholder="Поиск по vault"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              if (query) setQuery('');
              else event.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className="topbar-search-palette"
          title="Быстрый переход (Ctrl/Cmd+K)"
          aria-label="Открыть палитру команд, Ctrl K"
          onClick={() => openPalette(query.trim())}
        >
          <kbd>Ctrl K</kbd>
        </button>
      </form>

      <div className="topbar-actions">
        <button
          type="button"
          className="topbar-primary"
          title="Новая заметка (Ctrl N)"
          aria-label="Новая заметка"
          onClick={() => requestInlineCreate('note', createHere)}
        >
          <NotePlusIcon size={15} />
          <span className="topbar-primary-label">Новая заметка</span>
        </button>
        {isLocked ? (
          <span
            className="topbar-lock is-locked"
            role="img"
            aria-label="Заметка зашифрована"
            title="Заметка зашифрована"
          >
            <LockIcon size={16} />
          </span>
        ) : (
          <button
            type="button"
            className="icon-button"
            title="Зашифровать заметку"
            aria-label="Зашифровать заметку"
            disabled={!activePath}
            onClick={() => requestLockActiveNote()}
          >
            <LockIcon size={16} />
          </button>
        )}
        <button
          type="button"
          className={`icon-button${isBookmarked ? ' is-on' : ''}`}
          title={isBookmarked ? 'Убрать из закладок' : 'В закладки'}
          aria-label={isBookmarked ? 'Убрать из закладок' : 'Добавить в закладки'}
          aria-pressed={isBookmarked}
          disabled={!activePath}
          onClick={() => activePath && toggleBookmark(activePath)}
        >
          <BookmarkIcon size={16} />
        </button>
        <button
          type="button"
          className="icon-button topbar-theme"
          title={`Сменить тему: ${nextTheme}`}
          aria-label={`Сменить тему на ${nextTheme}`}
          onClick={() => updateSettings({ theme: nextTheme, activeTheme: null })}
        >
          <ThemeIcon size={16} />
        </button>
        <button
          type="button"
          className="icon-button topbar-right-toggle"
          title="Правая панель"
          aria-label="Правая панель"
          onClick={() => toggleRight()}
        >
          <PanelRightIcon size={16} />
        </button>
        <button
          type="button"
          className="icon-button"
          title="Настройки"
          aria-label="Настройки"
          onClick={() => openSettings(true)}
        >
          <SettingsIcon size={16} />
        </button>
      </div>
    </header>
  );
}
