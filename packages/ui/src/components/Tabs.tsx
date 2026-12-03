import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { EditorMode } from '../store/useAppStore';
import { noteName, useAppStore } from '../store/useAppStore';

const MODES: { id: EditorMode; label: string; title: string }[] = [
  { id: 'edit', label: 'Ред', title: 'Только редактор' },
  { id: 'split', label: 'Два', title: 'Редактор и превью' },
  { id: 'preview', label: 'Чит', title: 'Только превью' },
];

const PANEL_ID = 'editor-panel';
const MENU_ID = 'tabs-overflow-menu';

const tabDomId = (index: number) => `vn-tab-${index}`;

const MENU_ITEM = '[role="menuitem"]:not([disabled])';

function menuItems(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(MENU_ITEM));
}

/**
 * Панель редактора живёт в чужой зоне (EditorPane), поэтому связь
 * tab ↔ tabpanel вешается на уже отрисованный узел. Мутация идемпотентна:
 * React не владеет этими атрибутами и не снимает их при перерисовке.
 */
function linkEditorPanel(activeIndex: number) {
  const body = document.querySelector<HTMLElement>('.workspace-body');
  const panel = body?.querySelector<HTMLElement>('.editor-pane') ?? null;
  if (!panel) return;
  if (panel.id !== PANEL_ID) panel.id = PANEL_ID;
  if (panel.getAttribute('role') !== 'tabpanel') panel.setAttribute('role', 'tabpanel');
  const label = activeIndex >= 0 ? tabDomId(activeIndex) : null;
  if (label) {
    if (panel.getAttribute('aria-labelledby') !== label) {
      panel.setAttribute('aria-labelledby', label);
    }
  } else if (panel.hasAttribute('aria-labelledby')) {
    panel.removeAttribute('aria-labelledby');
  }
}

export function Tabs() {
  const tabs = useAppStore((s) => s.tabs);
  const activePath = useAppStore((s) => s.activePath);
  const dirty = useAppStore((s) => s.dirty);
  const view = useAppStore((s) => s.view);
  const mode = useAppStore((s) => s.mode);
  const openNote = useAppStore((s) => s.openNote);
  const closeTab = useAppStore((s) => s.closeTab);
  const setMode = useAppStore((s) => s.setMode);

  const activeIndex = activePath ? tabs.indexOf(activePath) : -1;
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  // Панель редактора получает id/role/aria-labelledby, пока вкладки его видят.
  useEffect(() => {
    linkEditorPanel(activeIndex);
    const body = document.querySelector<HTMLElement>('.workspace-body');
    if (!body) return;
    const observer = new MutationObserver(() => linkEditorPanel(activeIndex));
    observer.observe(body, { childList: true });
    return () => observer.disconnect();
  }, [activeIndex, tabs.length]);

  useEffect(() => {
    if (menuOpen) return;
    setFocusIndex(null);
  }, [menuOpen]);

  // Активная вкладка не должна уезжать за край прокручиваемой полосы.
  useEffect(() => {
    if (activeIndex < 0) return;
    tabRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeIndex, tabs.length]);

  // Открытое меню: фокус на первом пункте, Esc/Tab и клик вне закрывают.
  useEffect(() => {
    if (!menuOpen) return;
    const items = menuItems(menuRef.current);
    items[0]?.focus();

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current?.contains(target) || menuButtonRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  const focusTab = useCallback((index: number) => {
    if (index < 0) return;
    setFocusIndex(index);
    tabRefs.current[index]?.focus();
  }, []);

  const closeOthers = useCallback(() => {
    const state = useAppStore.getState();
    void state.flushSave();
    for (const path of state.tabs) {
      if (path !== state.activePath) state.closeTab(path);
    }
  }, []);

  const closeAll = useCallback(() => {
    const state = useAppStore.getState();
    void state.flushSave();
    for (const path of [...state.tabs]) state.closeTab(path);
  }, []);

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        focusTab(index === last ? 0 : index + 1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        focusTab(index === 0 ? last : index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusTab(0);
        break;
      case 'End':
        event.preventDefault();
        focusTab(last);
        break;
      case 'Delete':
      case 'Backspace': {
        event.preventDefault();
        const neighbour = index < last ? index : index - 1;
        closeTab(tabs[index]);
        window.requestAnimationFrame(() => {
          if (tabs.length < 2) return;
          const next = Math.max(0, Math.min(neighbour, tabs.length - 2));
          setFocusIndex(next);
          tabRefs.current[next]?.focus();
        });
        break;
      }
      default:
        break;
    }
  };

  const closeMenu = useCallback((refocus = true) => {
    setMenuOpen(false);
    if (refocus) menuButtonRef.current?.focus();
  }, []);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    const items = menuItems(menuRef.current);
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(current + 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(current - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const roving = focusIndex !== null && focusIndex < tabs.length
    ? focusIndex
    : activeIndex >= 0
      ? activeIndex
      : 0;

  return (
    <div className="tabs-row">
      {tabs.length === 0 ? (
        <div className="tabs tabs-empty">Нет открытых заметок</div>
      ) : (
        <>
          <div className="tabs-strip">
            {/*
              В tablist лежат только role=tab — иначе axe валит
              aria-required-children. Крестики живут соседним слоем и
              выравниваются по тем же колонкам грида.
            */}
            <div
              className="tabs"
              role="tablist"
              aria-label="Открытые заметки"
              aria-orientation="horizontal"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setFocusIndex(null);
                }
              }}
            >
              {tabs.map((path, index) => {
                const selected = path === activePath;
                return (
                  <button
                    key={path}
                    type="button"
                    role="tab"
                    id={tabDomId(index)}
                    aria-selected={selected}
                    aria-controls={view === 'editor' && activePath ? PANEL_ID : undefined}
                    tabIndex={index === roving ? 0 : -1}
                    className={`tab${selected ? ' is-active' : ''}`}
                    title={path}
                    style={{ gridColumn: index + 1 }}
                    ref={(node) => {
                      tabRefs.current[index] = node;
                    }}
                    onClick={() => void openNote(path)}
                    onAuxClick={(event) => {
                      if (event.button === 1) closeTab(path);
                    }}
                    onKeyDown={(event) => onTabKeyDown(event, index)}
                  >
                    <span className="tab-title">{noteName(path)}</span>
                    {dirty[path] ? (
                      <>
                        <span className="tab-dirty" aria-hidden="true" title="Не сохранено" />
                        <span className="sr-only">Не сохранено</span>
                      </>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="tabs-closes" role="presentation">
              {tabs.map((path, index) => (
                <button
                  key={path}
                  type="button"
                  className={`tab-close${path === activePath ? ' is-active' : ''}`}
                  tabIndex={-1}
                  aria-label={`Закрыть ${noteName(path)}`}
                  title={`Закрыть ${noteName(path)}`}
                  style={{ gridColumn: index + 1 }}
                  onClick={() => closeTab(path)}
                >
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          </div>

          <div className="tabs-overflow-wrap">
            <button
              type="button"
              ref={menuButtonRef}
              className={`tabs-overflow${menuOpen ? ' is-open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? MENU_ID : undefined}
              onClick={() => setMenuOpen((open) => !open)}
            >
              Вкладки
            </button>
            {menuOpen ? (
              <div
                id={MENU_ID}
                ref={menuRef}
                className="tabs-menu"
                role="menu"
                aria-label="Открытые заметки и действия"
                onKeyDown={onMenuKeyDown}
              >
                {tabs.map((path) => (
                  <button
                    key={path}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={`tabs-menu-item${path === activePath ? ' is-active' : ''}`}
                    title={path}
                    onClick={() => {
                      closeMenu();
                      void openNote(path);
                    }}
                  >
                    <span className="tabs-menu-title">{noteName(path)}</span>
                    {dirty[path] ? <span className="sr-only">Не сохранено</span> : null}
                  </button>
                ))}
                <div className="tabs-menu-sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="tabs-menu-item"
                  disabled={tabs.length < 2}
                  onClick={() => {
                    closeMenu();
                    closeOthers();
                  }}
                >
                  Закрыть другие
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="tabs-menu-item"
                  onClick={() => {
                    closeMenu();
                    closeAll();
                  }}
                >
                  Закрыть все
                </button>
              </div>
            ) : null}
          </div>
        </>
      )}

      {view === 'editor' ? (
        <div className="tabs-modes segmented segmented-small" role="group" aria-label="Режим редактора">
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={mode === item.id ? 'is-active' : ''}
              title={item.title}
              aria-pressed={mode === item.id}
              onClick={() => setMode(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
