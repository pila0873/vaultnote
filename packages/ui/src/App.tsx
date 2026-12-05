import { lazy, Suspense, useEffect, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { EditorPane } from './components/EditorPane';
import { GraphView } from './components/GraphView';
import { Header } from './components/Header';
import { PanelResizer } from './components/PanelResizer';
import { RightPanel } from './components/RightPanel';
import { SettingsDialog } from './components/SettingsDialog';
import { ShortcutSheet } from './components/ShortcutSheet';
import { Sidebar } from './components/Sidebar';
import { Tabs } from './components/Tabs';
import { MarkIcon, NotePlusIcon, PlusIcon } from './components/icons';
import { noteFolder, useAppStore } from './store/useAppStore';
import { applyCustomPalette } from './store/useAppStore';
import { requestInlineCreate } from './features/files/createRequest';
import './shell.css';

const CalendarView = lazy(() =>
  import('./features/calendar').then((m) => ({ default: m.CalendarView })),
);

function WorkspaceEmpty() {
  const notes = useAppStore((s) => s.notes);
  const openNote = useAppStore((s) => s.openNote);
  const openPalette = useAppStore((s) => s.openPalette);

  return (
    <div className="empty-state empty-state-create">
      <div className="empty-mark" aria-hidden="true">
        <MarkIcon size={26} />
      </div>
      <h1>{notes.length === 0 ? 'Vault пуст' : 'Заметка не выбрана'}</h1>
      <p className="muted">
        {notes.length === 0
          ? 'Создайте первую заметку, чтобы начать. Всё хранится локально.'
          : 'Откройте заметку из списка ниже или создайте новую в текущей папке.'}
      </p>
      <button type="button" className="primary-button" onClick={() => requestInlineCreate('note')}>
        <NotePlusIcon size={15} />
        Создать заметку
        <kbd>Ctrl N</kbd>
      </button>
      {notes.length > 0 ? (
        <button type="button" className="ghost-button" onClick={() => openPalette('')}>
          Найти заметку · Ctrl K
        </button>
      ) : null}
      {notes.length > 0 ? (
        <div className="empty-recent">
          {notes.slice(0, 8).map((note) => (
            <button
              type="button"
              key={note.path}
              className="empty-recent-item"
              onClick={() => void openNote(note.path)}
            >
              <span>{note.title}</span>
              <span className="muted small">{note.path}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function App() {
  const ready = useAppStore((s) => s.ready);
  const bootError = useAppStore((s) => s.bootError);
  const boot = useAppStore((s) => s.boot);
  const view = useAppStore((s) => s.view);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const rightOpen = useAppStore((s) => s.rightOpen);
  const activePath = useAppStore((s) => s.activePath);
  const settings = useAppStore((s) => s.settings);
  const core = useAppStore((s) => s.core);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    const root = document.documentElement;
    const custom = settings.activeTheme
      ? settings.customThemes.find((item) => item.id === settings.activeTheme) ?? null
      : null;
    root.dataset.theme = custom?.base ?? settings.theme;
    applyCustomPalette(custom);
    root.style.setProperty('--editor-font-size', `${settings.fontSize}px`);
  }, [settings]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const meta = event.ctrlKey || event.metaKey;
      const state = useAppStore.getState();
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      const parent = state.activePath ? noteFolder(state.activePath) : '';
      // event.key зависит от раскладки, event.code остаётся латинским на RU-клавиатуре.
      const key = event.key.toLowerCase();
      const hit = (letter: string) =>
        key === letter || event.code === `Key${letter.toUpperCase()}`;

      if (meta && hit('k')) {
        event.preventDefault();
        if (state.paletteOpen) state.closePalette();
        else state.openPalette('');
        return;
      }
      if (meta && hit('s')) {
        event.preventDefault();
        void state.flushSave();
        return;
      }
      if (meta && event.shiftKey && hit('g')) {
        event.preventDefault();
        state.setView(state.view === 'graph' ? 'editor' : 'graph');
        return;
      }
      if (meta && event.shiftKey && hit('n')) {
        event.preventDefault();
        requestInlineCreate('folder', parent);
        return;
      }
      if (meta && !event.shiftKey && hit('n')) {
        event.preventDefault();
        requestInlineCreate('note', parent);
        return;
      }
      if (meta && !event.shiftKey && hit('w')) {
        event.preventDefault();
        if (state.activePath) state.closeTab(state.activePath);
        return;
      }
      if (meta && event.key === 'Tab') {
        event.preventDefault();
        const { tabs, activePath: current } = state;
        if (tabs.length < 2) return;
        const index = current ? tabs.indexOf(current) : -1;
        const step = event.shiftKey ? -1 : 1;
        const next = tabs[(index + step + tabs.length) % tabs.length];
        if (next) void state.openNote(next);
        return;
      }
      if (event.key === 'Escape') {
        if (state.paletteOpen) state.closePalette();
        else if (state.settingsOpen) state.openSettings(false);
        else if (window.innerWidth < 900) state.toggleSidebar(false);
        return;
      }
      if (!meta && !event.altKey && (event.key === '?' || (event.code === 'Slash' && event.shiftKey)) && !typing) {
        event.preventDefault();
        if (state.paletteOpen) state.closePalette();
        if (state.settingsOpen) state.openSettings(false);
        setShortcutsOpen((open) => !open);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onBeforeUnload = () => {
      void useAppStore.getState().flushSave();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  if (!ready) {
    return (
      <div className="boot-screen">
        <div className="boot-mark">
          <MarkIcon size={30} />
        </div>
        <p>Поднимаем vault…</p>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="boot-screen">
        <div className="boot-mark is-error">
          <MarkIcon size={30} />
        </div>
        <p>Vault не открылся.</p>
        <pre className="boot-error">{bootError}</pre>
      </div>
    );
  }

  return (
    <div
      className="app"
      data-sidebar={sidebarOpen ? 'open' : 'closed'}
      data-right={rightOpen && view === 'editor' ? 'open' : 'closed'}
      data-view={view}
    >
      <Header />

      <div className="shell">
        <Sidebar />
        <button
          type="button"
          className="scrim"
          aria-label="Закрыть меню"
          onClick={() => toggleSidebar(false)}
        />

        <div className="panel-resizer-region" role="region" aria-label="Ширина панели файлов">
          <PanelResizer
            side="left"
            panel="sidebar"
            min={200}
            max={420}
            defaultWidth={280}
            label="Ширина панели файлов"
          />
        </div>

        <main className="workspace">
          <Tabs />
          <div className="workspace-body">
            {view === 'graph' ? (
              <GraphView />
            ) : view === 'calendar' ? (
              core ? (
                <Suspense
                  fallback={
                    <div className="empty-state">
                      <p className="muted">Загружаем календарь…</p>
                    </div>
                  }
                >
                  <CalendarView calendar={core.calendar} />
                </Suspense>
              ) : null
            ) : activePath ? (
              <EditorPane />
            ) : (
              <WorkspaceEmpty />
            )}
          </div>
        </main>

        {rightOpen && view === 'editor' ? (
          <>
            <div className="panel-resizer-region" role="region" aria-label="Ширина правой панели">
              <PanelResizer
                side="right"
                panel="right"
                min={240}
                max={460}
                defaultWidth={300}
                label="Ширина правой панели"
              />
            </div>
            <RightPanel />
          </>
        ) : null}
      </div>

      {view === 'editor' ? (
        <button
          type="button"
          className="fab-new-note"
          aria-label="Новая заметка"
          title="Новая заметка"
          onClick={() =>
            requestInlineCreate('note', activePath ? noteFolder(activePath) : '')
          }
        >
          <PlusIcon size={22} />
        </button>
      ) : null}

      <CommandPalette />
      {settingsOpen ? <SettingsDialog /> : null}
      {shortcutsOpen ? <ShortcutSheet onClose={() => setShortcutsOpen(false)} /> : null}
    </div>
  );
}
