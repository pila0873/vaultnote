import { create } from 'zustand';
import type {
  CoreAPI,
  DocKind,
  LinkRef,
  NoteMeta,
  Platform,
  SearchResult,
  TagInfo,
  VaultNode,
} from '@vaultnote/core';
import {
  decryptFragments,
  decryptMarkdown,
  encryptFragment,
  encryptMarkdown,
  hasEncryptedFragments,
  isEncryptedMarkdown,
} from '@vaultnote/core';
import { bootCore, type CoreSource } from '../core/client';
import { BROWSER_VAULT_ROOT, createBrowserPlatform } from '../platform/browser';
import { createTauriPlatform, isTauri } from '../platform/tauri';

export type EditorMode = 'split' | 'edit' | 'preview';
export type MainView = 'editor' | 'graph' | 'calendar';
export type SidebarTab = 'files' | 'search' | 'bookmarks';
export type SortBy = 'name' | 'modified' | 'manual';
export type SortDir = 'asc' | 'desc';

export type ThemeId =
  | 'field-log'
  | 'carbon-copy'
  | 'black-stallion'
  | 'blood-god'
  | 'industrial-signal'
  | 'forest-concrete'
  | 'crimson-forest';

export const THEME_IDS: ThemeId[] = [
  'field-log',
  'carbon-copy',
  'black-stallion',
  'blood-god',
  'industrial-signal',
  'forest-concrete',
  'crimson-forest',
];

export interface SortState {
  by: SortBy;
  dir: SortDir;
}

export type PassphraseMode = 'open' | 'lock' | 'fragments' | 'fragment';

export interface PassphrasePrompt {
  mode: PassphraseMode;
  path: string;
  title: string;
  submitLabel: string;
  error: string | null;
  selection?: { start: number; end: number };
}

export type NoticeKind = 'info' | 'success' | 'error';

export interface NoticeAction {
  label: string;
  onSelect: () => void;
}

export interface Notice {
  message: string;
  kind: NoticeKind;
  action?: NoticeAction;
}

export interface Settings {
  theme: ThemeId;
  fontSize: number;
  graphDepth: number;
  graphTags: boolean;
  customThemes: CustomTheme[];
  /** id активной своей раскраски; null — используется пресет theme. */
  activeTheme: string | null;
}

export interface CustomTheme {
  id: string;
  name: string;
  base: ThemeId;
  scheme: 'dark' | 'light';
  colors: {
    appBg: string;
    sidebarBg: string;
    panelBg: string;
    editorBg: string;
    text: string;
    accent: string;
    border: string;
  };
}

const HEX_RE = /^#[0-9a-f]{6}$/i;

function hexOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX_RE.test(value) ? value.toLowerCase() : fallback;
}

const DEFAULT_PALETTE: CustomTheme['colors'] = {
  appBg: '#081919',
  sidebarBg: '#16191e',
  panelBg: '#223330',
  editorBg: '#081919',
  text: '#e6e4dc',
  accent: '#75b69a',
  border: '#4d524b',
};

export function normalizeCustomTheme(raw: unknown, index: number): CustomTheme | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<CustomTheme>;
  const colors = (value.colors ?? {}) as Partial<CustomTheme['colors']>;
  const base: ThemeId =
    typeof value.base === 'string' && (THEME_IDS as string[]).includes(value.base)
      ? (value.base as ThemeId)
      : 'field-log';
  return {
    id: typeof value.id === 'string' && value.id ? value.id : `custom-${index + 1}`,
    name: typeof value.name === 'string' && value.name.trim() ? value.name.trim() : `Моя тема ${index + 1}`,
    base,
    scheme: value.scheme === 'light' ? 'light' : 'dark',
    colors: {
      appBg: hexOr(colors.appBg, DEFAULT_PALETTE.appBg),
      sidebarBg: hexOr(colors.sidebarBg, DEFAULT_PALETTE.sidebarBg),
      panelBg: hexOr(colors.panelBg, DEFAULT_PALETTE.panelBg),
      editorBg: hexOr(colors.editorBg, DEFAULT_PALETTE.editorBg),
      text: hexOr(colors.text, DEFAULT_PALETTE.text),
      accent: hexOr(colors.accent, DEFAULT_PALETTE.accent),
      border: hexOr(colors.border, DEFAULT_PALETTE.border),
    },
  };
}

const SETTINGS_KEY = 'vaultnote.settings.v1';
const BOOKMARKS_KEY = 'vaultnote.bookmarks.v1';
const COLLAPSED_KEY = 'vaultnote.collapsed.v1';
const SORT_KEY = 'vaultnote.sort.v1';
const ORDER_KEY = 'vaultnote.order.v1';
const SAVE_DEBOUNCE_MS = 400;
const VAULT_ROOT_KEY = 'vaultnote.vaultRoot';

function normalizeTheme(value: unknown): ThemeId {
  if (value === 'dark') return 'field-log';
  if (value === 'light') return 'carbon-copy';
  return typeof value === 'string' && (THEME_IDS as string[]).includes(value)
    ? (value as ThemeId)
    : 'field-log';
}

function loadBookmarks(): string[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function persistBookmarks(list: string[]): void {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list));
  } catch {
    // private mode
  }
}

function loadCollapsed(): string[] {
  try {
    const raw = localStorage.getItem(COLLAPSED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function persistCollapsed(list: string[]): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(list));
  } catch {
    // private mode
  }
}

function loadSort(): SortState {
  try {
    const raw = localStorage.getItem(SORT_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<SortState>) : null;
    const by =
      parsed?.by === 'modified' || parsed?.by === 'manual' ? parsed.by : 'name';
    const dir = parsed?.dir === 'desc' ? 'desc' : 'asc';
    return { by, dir };
  } catch {
    return { by: 'name', dir: 'asc' };
  }
}

function persistSort(sort: SortState): void {
  try {
    localStorage.setItem(SORT_KEY, JSON.stringify(sort));
  } catch {
    // private mode
  }
}

export type ManualOrder = Record<string, string[]>;

function loadOrder(): ManualOrder {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ManualOrder = {};
    for (const [parent, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      out[parent] = list.filter((item): item is string => typeof item === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

function persistOrder(order: ManualOrder): void {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(order));
  } catch {
    // private mode
  }
}

function childrenOf(nodes: VaultNode[], parent: string): VaultNode[] {
  if (!parent) return nodes;
  for (const node of nodes) {
    if (node.path === parent) return node.children ?? [];
    if (node.children) {
      const hit = childrenOf(node.children, parent);
      if (hit.length > 0) return hit;
    }
  }
  return [];
}

function parentOf(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join('/');
}

/**
 * Tauri → реальный диск, Capacitor (Android) → app-private vault,
 * браузер → in-memory демо.
 */
async function createPlatform(): Promise<Platform> {
  if (isTauri()) return createTauriPlatform();

  const capacitor = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  }).Capacitor;
  if (capacitor?.isNativePlatform?.()) {
    // Динамический импорт: нативные плагины не попадают в desktop/browser бандл.
    const { createCapacitorPlatform } = await import('../platform/capacitor');
    return createCapacitorPlatform();
  }

  return createBrowserPlatform();
}

/**
 * Desktop использует реальную папку (app-data/vault), Android — app-private,
 * браузер — in-memory демо.
 */
async function resolveVaultRoot(platform: Platform): Promise<string> {
  if (platform.kind === 'capacitor') return 'vaultnote/vault';
  if (platform.kind !== 'tauri') return BROWSER_VAULT_ROOT;
  try {
    const saved = localStorage.getItem(VAULT_ROOT_KEY);
    if (saved) return saved;
  } catch {
    // localStorage недоступен — идём в app-data
  }
  const base = await platform.appDataDir();
  const root = `${base}/vault`;
  try {
    localStorage.setItem(VAULT_ROOT_KEY, root);
  } catch {
    // ignore
  }
  return root;
}

const DEFAULT_SETTINGS: Settings = {
  theme: 'field-log',
  fontSize: 16,
  graphDepth: 2,
  graphTags: false,
  customThemes: [],
  activeTheme: null,
};

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const customThemes = Array.isArray(parsed.customThemes)
      ? parsed.customThemes
          .map((item, index) => normalizeCustomTheme(item, index))
          .filter((item): item is CustomTheme => item !== null)
      : [];
    const activeTheme =
      typeof parsed.activeTheme === 'string' &&
      customThemes.some((item) => item.id === parsed.activeTheme)
        ? parsed.activeTheme
        : null;
    return {
      theme: normalizeTheme(parsed.theme),
      fontSize: clampFontSize(parsed.fontSize),
      graphDepth: clampDepth(parsed.graphDepth),
      graphTags: Boolean(parsed.graphTags),
      customThemes,
      activeTheme,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * Накатывает свою раскраску поверх базового пресета. Неуказанные переменные
 * остаются от пресета, поэтому тема не ломается при смене схемы.
 */
export function applyCustomPalette(theme: CustomTheme | null): void {
  const root = document.documentElement;
  const vars = [
    '--color-app-bg',
    '--color-sidebar-bg',
    '--color-panel-bg',
    '--color-panel-raised',
    '--color-editor-bg',
    '--color-text',
    '--color-text-muted',
    '--color-text-subtle',
    '--color-border',
    '--color-accent',
    '--color-accent-hover',
    '--color-accent-soft',
    '--color-on-accent',
    '--color-focus',
  ];
  if (!theme) {
    for (const name of vars) root.style.removeProperty(name);
    root.style.removeProperty('color-scheme');
    root.removeAttribute('data-custom-theme');
    return;
  }
  const c = theme.colors;
  const dark = theme.scheme === 'dark';
  const mix = (a: string, b: string, percent: number) =>
    `color-mix(in srgb, ${a} ${percent}%, ${b})`;
  const values: Record<string, string> = {
    '--color-app-bg': c.appBg,
    '--color-sidebar-bg': c.sidebarBg,
    '--color-panel-bg': c.panelBg,
    '--color-panel-raised': c.panelBg,
    '--color-editor-bg': c.editorBg,
    '--color-text': c.text,
    '--color-text-muted': mix(c.text, c.appBg, 66),
    '--color-text-subtle': mix(c.text, c.appBg, 46),
    '--color-border': c.border,
    '--color-accent': c.accent,
    '--color-accent-hover': mix(c.accent, dark ? '#ffffff' : '#000000', 82),
    '--color-accent-soft': mix(c.accent, c.panelBg, 22),
    '--color-on-accent': dark ? c.appBg : '#ffffff',
    '--color-focus': c.accent,
  };
  for (const [name, value] of Object.entries(values)) {
    root.style.setProperty(name, value);
  }
  root.style.setProperty('color-scheme', theme.scheme);
  root.dataset.customTheme = theme.id;
}

function clampFontSize(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 16;
  return Math.min(24, Math.max(12, Math.round(num)));
}

function clampDepth(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 2;
  return Math.min(4, Math.max(1, Math.round(num)));
}

function persistSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // приватный режим браузера — настройки живут до перезагрузки
  }
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

// Пароли живут только в памяти вкладки. На диск и в localStorage не попадают.
const sessionPassphrases = new Map<string, string>();

interface AppState {
  ready: boolean;
  bootError: string | null;
  notice: Notice | null;
  coreSource: CoreSource | null;
  core: CoreAPI | null;
  platform: Platform | null;
  vaultRoot: string;

  tree: VaultNode[];
  notes: NoteMeta[];
  tags: TagInfo[];
  indexVersion: number;

  activePath: string | null;
  activeNote: NoteMeta | null;
  backlinks: LinkRef[];
  tabs: string[];
  contents: Record<string, string>;
  dirty: Record<string, boolean>;

  mode: EditorMode;
  view: MainView;
  sidebarOpen: boolean;
  rightOpen: boolean;
  paletteOpen: boolean;
  paletteQuery: string;
  settingsOpen: boolean;
  settings: Settings;
  sidebarTab: SidebarTab;
  collapsed: string[];
  sort: SortState;
  order: ManualOrder;
  bookmarks: string[];
  locked: Record<string, boolean>;
  passphrasePrompt: PassphrasePrompt | null;

  boot(): Promise<void>;
  refreshTree(): Promise<void>;
  refreshIndex(): Promise<void>;
  syncActive(): void;
  openNote(path: string): Promise<void>;
  closeTab(path: string): void;
  setContent(path: string, text: string): void;
  flushSave(path?: string): Promise<void>;
  setMode(mode: EditorMode): void;
  setView(view: MainView): void;
  toggleSidebar(open?: boolean): void;
  toggleRight(open?: boolean): void;
  openPalette(query?: string): void;
  closePalette(): void;
  openSettings(open: boolean): void;
  updateSettings(patch: Partial<Settings>): void;
  resolveLink(raw: string): string | null;
  setNotice(message: string | null, kind?: NoticeKind, action?: NoticeAction): void;

  setSidebarTab(tab: SidebarTab): void;
  setSort(sort: SortState): void;
  moveInOrder(path: string, direction: 'up' | 'down'): void;
  toggleFolder(path: string): void;
  collapseAll(): void;
  createNote(parent?: string, name?: string): Promise<string | null>;
  createFolder(parent?: string, name?: string): Promise<string | null>;
  createCanvas(parent?: string, name?: string): Promise<string | null>;
  importPhoto(file: File): Promise<string | null>;
  renamePath(path: string, nextName: string): Promise<void>;
  deletePath(path: string): Promise<void>;
  toggleBookmark(path: string): void;
  searchNotes(
    query: string,
    opts?: { limit?: number; tags?: string[] },
  ): Promise<SearchResult[]>;

  isNoteLocked(path: string): boolean;
  requestLockNote(path: string): Promise<void>;
  requestLockActiveNote(): void;
  requestDecryptFragmentsFor(path?: string): Promise<void>;
  requestDecryptFragments(): void;
  requestEncryptSelection(start: number, end: number): void;
  submitPassphrase(passphrase: string): Promise<void>;
  cancelPassphrase(): void;
}

let bootPromise: Promise<void> | null = null;

export const useAppStore = create<AppState>()((set, get) => ({
  ready: false,
  bootError: null,
  notice: null,
  coreSource: null,
  core: null,
  platform: null,
  vaultRoot: BROWSER_VAULT_ROOT,

  tree: [],
  notes: [],
  tags: [],
  indexVersion: 0,

  activePath: null,
  activeNote: null,
  backlinks: [],
  tabs: [],
  contents: {},
  dirty: {},

  mode: 'split',
  view: 'editor',
  sidebarOpen: true,
  rightOpen: true,
  paletteOpen: false,
  paletteQuery: '',
  settingsOpen: false,
  settings: loadSettings(),
  sidebarTab: 'files',
  collapsed: loadCollapsed(),
  sort: loadSort(),
  order: loadOrder(),
  bookmarks: loadBookmarks(),
  locked: {},
  passphrasePrompt: null,

  async boot(): Promise<void> {
    if (bootPromise) return bootPromise;
    bootPromise = (async () => {
      const platform = await createPlatform();
      try {
        const root = await resolveVaultRoot(platform);
        const { core, source } = await bootCore(platform, root);
        const narrow = typeof window !== 'undefined' && window.innerWidth < 900;
        set({
          platform,
          core,
          coreSource: source,
          vaultRoot: root,
          sidebarOpen: !narrow,
          ready: true,
          bootError: null,
        });
        await get().refreshTree();
        await get().refreshIndex();

        const notes = get().notes;
        const start =
          notes.find((note) => note.path.toLowerCase() === 'readme.md') ?? notes[0] ?? null;
        if (start) await get().openNote(start.path);
      } catch (error) {
        set({
          ready: true,
          coreSource: null,
          bootError: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return bootPromise;
  },

  async refreshTree(): Promise<void> {
    const core = get().core;
    if (!core) return;
    try {
      const tree = await core.vault.tree();
      set({ tree });
    } catch (error) {
      set({ bootError: error instanceof Error ? error.message : String(error) });
    }
  },

  async refreshIndex(): Promise<void> {
    const core = get().core;
    if (!core) return;
    try {
      const notes = core.index.getAllNotes();
      const tags = core.index.getTags();
      set((state) => ({ notes, tags, indexVersion: state.indexVersion + 1 }));
      get().syncActive();
    } catch (error) {
      set({ bootError: error instanceof Error ? error.message : String(error) });
    }
  },

  syncActive(): void {
    const { core, activePath } = get();
    if (!core || !activePath) {
      set({ activeNote: null, backlinks: [] });
      return;
    }
    set({
      activeNote: core.index.getNote(activePath),
      backlinks: core.index.getBacklinks(activePath),
    });
  },

  async openNote(path: string): Promise<void> {
    const state = get();
    const core = state.core;
    if (!core || !path) return;

    const tabs = state.tabs.includes(path) ? state.tabs : [...state.tabs, path];
    const narrow = typeof window !== 'undefined' && window.innerWidth < 900;
    set({
      activePath: path,
      tabs,
      view: 'editor',
      paletteOpen: false,
      paletteQuery: '',
      sidebarOpen: narrow ? false : state.sidebarOpen,
    });

    // Бинарные документы (pdf/docx/xlsx) не читаем как текст — их открывает DocumentRouter.
    // Canvas — JSON, поэтому читаем как текст и отдаём холсту.
    let kind: DocKind = 'md';
    try {
      kind = core.documents.kindOf(path);
    } catch {
      kind = 'md';
    }

    if ((kind === 'md' || kind === 'canvas') && state.contents[path] === undefined) {
      try {
        const text = await core.vault.read(path);
        if (isEncryptedMarkdown(text)) {
          const cached = sessionPassphrases.get(path);
          if (cached) {
            try {
              const plain = await decryptMarkdown(text, cached);
              set((s) => ({
                contents: { ...s.contents, [path]: plain },
                locked: { ...s.locked, [path]: true },
              }));
            } catch {
              sessionPassphrases.delete(path);
              set({
                passphrasePrompt: {
                  mode: 'open',
                  path,
                  title: 'Разблокировать заметку',
                  submitLabel: 'Открыть',
                  error: null,
                },
              });
            }
          } else {
            set({
              passphrasePrompt: {
                mode: 'open',
                path,
                title: 'Разблокировать заметку',
                submitLabel: 'Открыть',
                error: null,
              },
            });
          }
        } else {
          set((s) => ({ contents: { ...s.contents, [path]: text } }));
        }
      } catch (error) {
        get().setNotice(
          `Не удалось открыть ${path}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          'error',
        );
        return;
      }
    }
    set({ activeNote: core.index.getNote(path), backlinks: core.index.getBacklinks(path) });
  },

  closeTab(path: string): void {
    const { tabs, activePath } = get();
    const idx = tabs.indexOf(path);
    if (idx === -1) return;
    const nextTabs = tabs.filter((tab) => tab !== path);
    const nextActive =
      activePath === path ? (nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null) : activePath;
    set({
      tabs: nextTabs,
      activePath: nextActive,
    });
    if (nextActive) {
      const core = get().core;
      set({
        activeNote: core?.index.getNote(nextActive) ?? null,
        backlinks: core?.index.getBacklinks(nextActive) ?? [],
      });
    } else {
      set({ activeNote: null, backlinks: [] });
    }
  },

  setContent(path: string, text: string): void {
    set((state) => ({
      contents: { ...state.contents, [path]: text },
      dirty: { ...state.dirty, [path]: true },
    }));

    const pending = saveTimers.get(path);
    if (pending) clearTimeout(pending);
    saveTimers.set(
      path,
      setTimeout(() => {
        saveTimers.delete(path);
        void get().flushSave(path);
      }, SAVE_DEBOUNCE_MS),
    );
  },

  async flushSave(path?: string): Promise<void> {
    const targets = path ? [path] : [...saveTimers.keys()];
    for (const target of targets) {
      const timer = saveTimers.get(target);
      if (timer) {
        clearTimeout(timer);
        saveTimers.delete(target);
      }
      const { core, contents, locked } = get();
      const text = contents[target];
      if (!core || text === undefined) continue;
      try {
        const passphrase = sessionPassphrases.get(target);
        const payload = locked[target] && passphrase
          ? await encryptMarkdown(text, passphrase)
          : text;
        await core.vault.write(target, payload);
        await core.index.updateFile(target);
        set((state) => ({ dirty: { ...state.dirty, [target]: false } }));
        await get().refreshIndex();
        await get().refreshTree();
      } catch (error) {
        get().setNotice(
          `Сохранение ${target} не удалось: ${
            error instanceof Error ? error.message : String(error)
          }`,
          'error',
        );
      }
    }
  },

  setMode(mode: EditorMode): void {
    set({ mode, view: 'editor' });
  },

  setView(view: MainView): void {
    set({ view });
  },

  toggleSidebar(open?: boolean): void {
    set((state) => ({ sidebarOpen: open ?? !state.sidebarOpen }));
  },

  toggleRight(open?: boolean): void {
    set((state) => ({ rightOpen: open ?? !state.rightOpen }));
  },

  openPalette(query = ''): void {
    set({ paletteOpen: true, paletteQuery: query });
  },

  closePalette(): void {
    set({ paletteOpen: false, paletteQuery: '' });
  },

  openSettings(open: boolean): void {
    set({ settingsOpen: open });
  },

  updateSettings(patch: Partial<Settings>): void {
    const next: Settings = { ...get().settings, ...patch };
    if (patch.theme !== undefined) next.theme = normalizeTheme(patch.theme);
    if (patch.fontSize !== undefined) next.fontSize = clampFontSize(patch.fontSize);
    if (patch.graphDepth !== undefined) next.graphDepth = clampDepth(patch.graphDepth);
    set({ settings: next });
    persistSettings(next);
  },

  resolveLink(raw: string): string | null {
    const core = get().core;
    if (!core) return null;
    const target = raw.split('|')[0].split('#')[0].trim();
    if (!target) return null;
    const needle = target.replace(/\.md$/i, '').toLowerCase();
    const notes = core.index.getAllNotes();
    const exact = notes.find((note) => note.path.replace(/\.md$/i, '').toLowerCase() === needle);
    if (exact) return exact.path;
    const byName = notes.find(
      (note) =>
        note.path
          .split('/')
          .pop()
          ?.replace(/\.md$/i, '')
          .toLowerCase() === needle.toLowerCase(),
    );
    if (byName) return byName.path;
    const byTitle = notes.find((note) => note.title.toLowerCase() === needle);
    return byTitle?.path ?? null;
  },

  setNotice(message: string | null, kind: NoticeKind = 'info', action?: NoticeAction): void {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (!message) {
      set({ notice: null });
      return;
    }
    set({ notice: { message, kind, action } });
    // Ошибки не исчезают сами: пользователь должен успеть прочитать причину.
    if (kind === 'error') return;
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      set({ notice: null });
    }, action ? 8000 : 4500);
  },

  setSidebarTab(tab: SidebarTab): void {
    set({ sidebarTab: tab });
  },

  setSort(sort: SortState): void {
    persistSort(sort);
    set({ sort });
  },

  /**
   * Ручной порядок: сдвигает запись на строку выше/ниже среди соседей.
   * Соседи вне сохранённого списка подставляются по алфавиту, поэтому
   * первое нажатие всегда двигает то, что видно на экране.
   */
  moveInOrder(path: string, direction: 'up' | 'down'): void {
    const state = get();
    if (!path) return;
    const parent = parentOf(path);
    const siblings = childrenOf(state.tree, parent)
      .map((node) => node.path)
      .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true, sensitivity: 'base' }));

    const saved = state.order[parent] ?? [];
    const ordered = [
      ...saved.filter((item) => siblings.includes(item)),
      ...siblings.filter((item) => !saved.includes(item)),
    ];

    const index = ordered.indexOf(path);
    if (index === -1) return;
    const next = direction === 'up' ? index - 1 : index + 1;
    if (next < 0 || next >= ordered.length) return;

    const swapped = [...ordered];
    [swapped[index], swapped[next]] = [swapped[next], swapped[index]];

    const order = { ...state.order, [parent]: swapped };
    const sort: SortState = { by: 'manual', dir: 'asc' };
    persistOrder(order);
    persistSort(sort);
    set({ order, sort });
  },

  /**
   * Импорт фото: кладёт байты в attachments/ и возвращает путь для markdown.
   * Имя делается безопасным (без пробелов и кириллицы) и не перезаписывает
   * существующий файл — при совпадении добавляется суффикс.
   */
  async importPhoto(file: File): Promise<string | null> {
    const platform = get().platform;
    if (!platform) return null;

    const dot = file.name.lastIndexOf('.');
    const rawExt = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : '';
    const ext = /^(png|jpe?g|gif|webp|avif|svg|bmp)$/.test(rawExt) ? rawExt : 'png';
    const baseRaw = dot > 0 ? file.name.slice(0, dot) : file.name;
    const slug =
      baseRaw
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'photo';

    let buffer: ArrayBuffer;
    try {
      buffer = await file.arrayBuffer();
    } catch (error) {
      get().setNotice(
        error instanceof Error ? error.message : String(error),
        'error',
      );
      return null;
    }

    try {
      await platform.storage.mkdir('attachments');
    } catch {
      // Папка уже существует — mkdir не идемпотентен на всех адаптерах.
    }

    for (let attempt = 1; attempt <= 50; attempt += 1) {
      const name = attempt === 1 ? `${slug}.${ext}` : `${slug}-${attempt}.${ext}`;
      const path = `attachments/${name}`;
      const exists = await platform.storage.stat(path).catch(() => null);
      if (exists) continue;
      try {
        await platform.storage.writeBinary(path, new Uint8Array(buffer));
        await get().refreshTree();
        return path;
      } catch (error) {
        get().setNotice(
          error instanceof Error ? error.message : String(error),
          'error',
        );
        return null;
      }
    }
    return null;
  },

  toggleFolder(path: string): void {
    set((state) => {
      const next = state.collapsed.includes(path)
        ? state.collapsed.filter((item) => item !== path)
        : [...state.collapsed, path];
      persistCollapsed(next);
      return { collapsed: next };
    });
  },

  collapseAll(): void {
    const folders: string[] = [];
    const walk = (nodes: VaultNode[]): void => {
      for (const node of nodes) {
        if (!node.isDir) continue;
        folders.push(node.path);
        if (node.children) walk(node.children);
      }
    };
    walk(get().tree);
    persistCollapsed(folders);
    set({ collapsed: folders });
  },

  async createNote(parent = '', name = 'Untitled'): Promise<string | null> {
    const core = get().core;
    if (!core) return null;
    const dir = parent.replace(/\/+$/, '');
    const base = dir ? `${dir}/` : '';
    const clean = name.trim().replace(/\.md$/i, '') || 'Untitled';
    for (let index = 1; index <= 100; index += 1) {
      const path = `${base}${clean}${index === 1 ? '' : ` ${index}`}.md`;
      try {
        await core.vault.create(path, `# ${clean}\n\n`);
        await core.index.updateFile(path);
        await get().refreshTree();
        await get().refreshIndex();
        await get().openNote(path);
        return path;
      } catch (error) {
        const code = (error as { code?: string } | null)?.code;
        if (
          code === 'ALREADY_EXISTS' ||
          (error instanceof Error && /already exists/i.test(error.message))
        ) {
          continue;
        }
        throw error;
      }
    }
    return null;
  },

  async createFolder(parent = '', name = 'New folder'): Promise<string | null> {
    const platform = get().platform;
    if (!platform) return null;
    const dir = parent.replace(/\/+$/, '');
    const base = dir ? `${dir}/` : '';
    const clean = name.trim() || 'New folder';
    let path = `${base}${clean}`;
    for (let index = 2; index <= 100; index += 1) {
      const stat = await platform.storage.stat(path);
      if (!stat) break;
      path = `${base}${clean} ${index}`;
    }
    await platform.storage.mkdir(path);
    await get().refreshTree();
    return path;
  },

  async createCanvas(parent = '', name = 'Canvas'): Promise<string | null> {
    const platform = get().platform;
    if (!platform) return null;
    const dir = parent.replace(/\/+$/, '');
    const base = dir ? `${dir}/` : '';
    const clean = name.trim().replace(/\.canvas$/i, '') || 'Canvas';
    const empty = JSON.stringify({ nodes: [], edges: [] }, null, 2);
    for (let index = 1; index <= 100; index += 1) {
      const path = `${base}${clean}${index === 1 ? '' : ` ${index}`}.canvas`;
      const exists = await platform.storage.stat(path).catch(() => null);
      if (exists) continue;
      await platform.storage.writeText(path, empty);
      await get().refreshTree();
      await get().openNote(path);
      return path;
    }
    return null;
  },

  async renamePath(path: string, nextName: string): Promise<void> {    const core = get().core;
    if (!core) return;
    const parts = path.split('/');
    const oldName = parts.pop() ?? path;
    const parent = parts.join('/');
    const isMarkdown = /\.md$/i.test(oldName);
    const isCanvas = /\.canvas$/i.test(oldName);
    let name = nextName.trim();
    if (!name) return;
    if (isMarkdown && !/\.md$/i.test(name)) name += '.md';
    if (isCanvas && !/\.canvas$/i.test(name)) name += '.canvas';
    const target = parent ? `${parent}/${name}` : name;
    if (target === path) return;

    await core.vault.rename(path, target);
    const passphrase = sessionPassphrases.get(path);
    if (passphrase) {
      sessionPassphrases.delete(path);
      sessionPassphrases.set(target, passphrase);
    }
    set((state) => {
      const rebase = <T,>(record: Record<string, T>): Record<string, T> => {
        if (!(path in record)) return record;
        const next = { ...record };
        next[target] = next[path];
        delete next[path];
        return next;
      };
      return {
        tabs: state.tabs.map((tab) => (tab === path ? target : tab)),
        activePath: state.activePath === path ? target : state.activePath,
        contents: rebase(state.contents),
        dirty: rebase(state.dirty),
        locked: rebase(state.locked),
        bookmarks: state.bookmarks.map((item) => (item === path ? target : item)),
      };
    });
    persistBookmarks(get().bookmarks);
    await get().refreshTree();
    await get().refreshIndex();
  },

  async deletePath(path: string): Promise<void> {
    const core = get().core;
    if (!core) return;
    await core.vault.trash(path);
    sessionPassphrases.delete(path);
    set((state) => {
      const locked = { ...state.locked };
      delete locked[path];
      return {
        tabs: state.tabs.filter((tab) => tab !== path),
        activePath: state.activePath === path ? null : state.activePath,
        bookmarks: state.bookmarks.filter((item) => item !== path),
        locked,
      };
    });
    persistBookmarks(get().bookmarks);
    await get().refreshTree();
    await get().refreshIndex();
    get().syncActive();
  },

  toggleBookmark(path: string): void {
    set((state) => {
      const next = state.bookmarks.includes(path)
        ? state.bookmarks.filter((item) => item !== path)
        : [...state.bookmarks, path];
      persistBookmarks(next);
      return { bookmarks: next };
    });
  },

  async searchNotes(
    query: string,
    opts?: { limit?: number; tags?: string[] },
  ): Promise<SearchResult[]> {
    const core = get().core;
    if (!core || !query.trim()) return [];
    return core.search.query(query, {
      limit: opts?.limit ?? 50,
      tags: opts?.tags,
    });
  },

  isNoteLocked(path: string): boolean {
    return Boolean(get().locked[path]);
  },

  async requestLockNote(path: string): Promise<void> {
    const core = get().core;
    if (!core) return;
    if (!/\.md$/i.test(path)) {
      get().setNotice('Шифрование доступно для заметок .md', 'info');
      return;
    }

    let text = get().contents[path];
    if (text === undefined) {
      try {
        const loaded = await core.vault.read(path);
        set((state) => ({ contents: { ...state.contents, [path]: loaded } }));
        text = loaded;
      } catch (error) {
        get().setNotice(
          `Не удалось прочитать ${path}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          'error',
        );
        return;
      }
    }

    if (isEncryptedMarkdown(text)) {
      get().setNotice('Заметка уже зашифрована', 'info');
      return;
    }

    set({
      passphrasePrompt: {
        mode: 'lock',
        path,
        title: `Зашифровать «${path}»`,
        submitLabel: 'Зашифровать',
        error: null,
      },
    });
  },

  requestLockActiveNote(): void {
    const activePath = get().activePath;
    if (activePath) void get().requestLockNote(activePath);
  },

  async requestDecryptFragmentsFor(path?: string): Promise<void> {
    const target = path ?? get().activePath;
    const core = get().core;
    if (!target || !core) return;

    let text = get().contents[target];
    if (text === undefined) {
      try {
        const loaded = await core.vault.read(target);
        set((state) => ({ contents: { ...state.contents, [target]: loaded } }));
        text = loaded;
      } catch {
        return;
      }
    }

    if (!hasEncryptedFragments(text)) {
      get().setNotice('В заметке нет зашифрованных фрагментов', 'info');
      return;
    }

    set({
      passphrasePrompt: {
        mode: 'fragments',
        path: target,
        title: `Расшифровать фрагменты «${target}»`,
        submitLabel: 'Расшифровать',
        error: null,
      },
    });
  },

  requestDecryptFragments(): void {
    const activePath = get().activePath;
    if (activePath) void get().requestDecryptFragmentsFor(activePath);
  },

  requestEncryptSelection(start: number, end: number): void {
    const { activePath } = get();
    if (!activePath || start === end) {
      get().setNotice('Выделите текст для шифрования', 'info');
      return;
    }
    set({
      passphrasePrompt: {
        mode: 'fragment',
        path: activePath,
        title: 'Зашифровать фрагмент',
        submitLabel: 'Зашифровать',
        error: null,
        selection: { start: Math.min(start, end), end: Math.max(start, end) },
      },
    });
  },

  async submitPassphrase(passphrase: string): Promise<void> {
    const prompt = get().passphrasePrompt;
    const core = get().core;
    if (!prompt || !core) return;
    try {
      if (prompt.mode === 'open') {
        const encrypted = await core.vault.read(prompt.path);
        const plain = await decryptMarkdown(encrypted, passphrase);
        sessionPassphrases.set(prompt.path, passphrase);
        set((state) => ({
          contents: { ...state.contents, [prompt.path]: plain },
          locked: { ...state.locked, [prompt.path]: true },
          passphrasePrompt: null,
        }));
        return;
      }

      const current = get().contents[prompt.path] ?? '';

      if (prompt.mode === 'lock') {
        const encrypted = await encryptMarkdown(current, passphrase);
        sessionPassphrases.set(prompt.path, passphrase);
        await core.vault.write(prompt.path, encrypted);
        await core.index.updateFile(prompt.path);
        set((state) => ({
          locked: { ...state.locked, [prompt.path]: true },
          passphrasePrompt: null,
        }));
        return;
      }

      if (prompt.mode === 'fragments') {
        const plain = await decryptFragments(current, passphrase);
        sessionPassphrases.set(prompt.path, passphrase);
        set((state) => ({
          contents: { ...state.contents, [prompt.path]: plain },
          passphrasePrompt: null,
        }));
        get().setContent(prompt.path, plain);
        return;
      }

      if (prompt.mode === 'fragment' && prompt.selection) {
        const { start, end } = prompt.selection;
        const token = await encryptFragment(current.slice(start, end), passphrase);
        const next = current.slice(0, start) + token + current.slice(end);
        sessionPassphrases.set(prompt.path, passphrase);
        set((state) => ({
          contents: { ...state.contents, [prompt.path]: next },
          passphrasePrompt: null,
        }));
        get().setContent(prompt.path, next);
      }
    } catch {
      set((state) => ({
        passphrasePrompt: state.passphrasePrompt
          ? {
              ...state.passphrasePrompt,
              error: 'Неверный пароль или повреждённые данные',
            }
          : null,
      }));
    }
  },

  cancelPassphrase(): void {
    set({ passphrasePrompt: null });
  },
}));

export function noteName(path: string): string {
  const name = path.split('/').pop() ?? path;
  return name.replace(/\.md$/i, '');
}

export function noteFolder(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join('/');
}
