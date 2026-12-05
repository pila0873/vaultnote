import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { VaultNode } from '@vaultnote/core';
import { hasEncryptedFragments } from '@vaultnote/core';
import {
  noteFolder,
  useAppStore,
  type SidebarTab,
} from '../store/useAppStore';
import { useSelectionStore } from '../store/useSelectionStore';
import { BookmarksPanel, SearchPanel } from '../features/search';
import {
  BulkActionBar,
  MoveDialog,
  TreeView,
  TrashDialog,
  buildRows,
  deleteWithUndo,
  listFolders,
  noteDisplayName,
  plural,
  restoreRecords,
  topLevelPaths,
  type CreateDraft,
} from '../features/files';
import { moveNode, canMove, lockedWithin } from '../features/files/move';
import { onInlineCreateRequest } from '../features/files/createRequest';
import { UpdateButton } from '../features/updater';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { RenameDialog } from './Dialogs';
import {
  BookmarkIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  CollapseIcon,
  CopyIcon,
  FolderIcon,
  FolderPlusIcon,
  GraphIcon,
  LockIcon,
  NoteIcon,
  NotePlusIcon,
  SearchIcon,
  SortAscIcon,
  SortDescIcon,
  TrashIcon,
} from './icons';

interface MenuState {
  x: number;
  y: number;
  kind: 'sort' | 'node';
  items: MenuItem[];
}

interface MoveState {
  paths: string[];
  initial: string;
}

const SIDEBAR_TABS: { id: SidebarTab; label: string; Icon: typeof FolderIcon }[] = [
  { id: 'files', label: 'Файлы', Icon: FolderIcon },
  { id: 'search', label: 'Поиск', Icon: SearchIcon },
  { id: 'bookmarks', label: 'Закладки', Icon: BookmarkIcon },
];

function findNode(nodes: VaultNode[], path: string): VaultNode | null {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.children) {
      const hit = findNode(node.children, path);
      if (hit) return hit;
    }
  }
  return null;
}

function collectPaths(nodes: VaultNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    out.push(node.path);
    if (node.children) collectPaths(node.children, out);
  }
  return out;
}

function lockedUnder(paths: string[]): string | null {
  for (const path of paths) {
    const hit = lockedWithin(path);
    if (hit) return hit;
  }
  return null;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export function Sidebar() {
  const tree = useAppStore((s) => s.tree);
  const notes = useAppStore((s) => s.notes);
  const tags = useAppStore((s) => s.tags);
  const activePath = useAppStore((s) => s.activePath);
  const sidebarTab = useAppStore((s) => s.sidebarTab);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const sort = useAppStore((s) => s.sort);
  const setSort = useAppStore((s) => s.setSort);
  const order = useAppStore((s) => s.order);
  const moveInOrder = useAppStore((s) => s.moveInOrder);
  const collapsed = useAppStore((s) => s.collapsed);
  const toggleFolder = useAppStore((s) => s.toggleFolder);
  const collapseAll = useAppStore((s) => s.collapseAll);
  const createNote = useAppStore((s) => s.createNote);
  const createFolder = useAppStore((s) => s.createFolder);
  const createCanvas = useAppStore((s) => s.createCanvas);
  const renamePath = useAppStore((s) => s.renamePath);
  const bookmarks = useAppStore((s) => s.bookmarks);
  const toggleBookmark = useAppStore((s) => s.toggleBookmark);
  const locked = useAppStore((s) => s.locked);
  const contents = useAppStore((s) => s.contents);
  const requestLockNote = useAppStore((s) => s.requestLockNote);
  const requestDecryptFragmentsFor = useAppStore((s) => s.requestDecryptFragmentsFor);
  const openNote = useAppStore((s) => s.openNote);
  const setNotice = useAppStore((s) => s.setNotice);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const vaultRoot = useAppStore((s) => s.vaultRoot);

  const selected = useSelectionStore((s) => s.selected);
  const clearSelection = useSelectionStore((s) => s.clear);
  const pruneSelection = useSelectionStore((s) => s.prune);

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renameTarget, setRenameTarget] = useState<VaultNode | null>(null);
  const [draft, setDraft] = useState<CreateDraft | null>(null);
  const [filter, setFilter] = useState('');
  const deferredFilter = useDeferredValue(filter);
  const [trashOpen, setTrashOpen] = useState(false);
  const [moveState, setMoveState] = useState<MoveState | null>(null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  const mtimeByPath = useMemo(() => {
    const map = new Map<string, number>();
    for (const note of notes) map.set(note.path, note.mtime);
    return map;
  }, [notes]);

  const tagsByPath = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const note of notes) {
      map.set(note.path, new Set(note.tags.map((tag) => tag.toLowerCase())));
    }
    return map;
  }, [notes]);

  const rows = useMemo(
    () =>
      buildRows({
        nodes: tree,
        sort,
        mtime: mtimeByPath,
        collapsed,
        query: deferredFilter,
        tagsByPath,
        draft,
        order,
      }),
    [tree, sort, mtimeByPath, collapsed, deferredFilter, tagsByPath, draft, order],
  );

  const allPaths = useMemo(() => collectPaths(tree), [tree]);
  useEffect(() => {
    pruneSelection(allPaths);
  }, [allPaths, pruneSelection]);

  const folders = useMemo(() => listFolders(tree), [tree]);

  const moveFolders = useMemo(() => {
    if (!moveState) return folders;
    return folders.filter((folder) =>
      moveState.paths.every((path) => canMove(path, folder.path)),
    );
  }, [folders, moveState]);

  const targetDir = useMemo(() => {
    if (selected.length === 1) {
      const only = selected[0];
      const node = findNode(tree, only);
      if (node?.isDir) return only;
    }
    return activePath ? noteFolder(activePath) : '';
  }, [selected, tree, activePath]);

  const openSortMenu = (anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    setMenu({
      x: rect.left,
      y: rect.bottom + 4,
      kind: 'sort',
      items: [
        { label: 'По имени, A-Я', onSelect: () => setSort({ by: 'name', dir: 'asc' }) },
        { label: 'По имени, Я-A', onSelect: () => setSort({ by: 'name', dir: 'desc' }) },
        { divider: true, label: '' },
        { label: 'По дате, старые', onSelect: () => setSort({ by: 'modified', dir: 'asc' }) },
        { label: 'По дате, новые', onSelect: () => setSort({ by: 'modified', dir: 'desc' }) },
        { divider: true, label: '' },
        {
          label: 'Вручную (своя очередь)',
          onSelect: () => setSort({ by: 'manual', dir: 'asc' }),
        },
      ],
    });
  };

  const beginCreate = (kind: 'note' | 'folder', parent = targetDir) => {
    // Строка ввода должна попасть в видимую папку, иначе фильтр её спрячет.
    if (filter) setFilter('');
    if (parent && collapsed.includes(parent)) toggleFolder(parent);
    setDraft({ kind, parent });
    setMenu(null);
  };

  const beginCreateRef = useRef(beginCreate);
  beginCreateRef.current = beginCreate;

  // Header, FAB и Ctrl+N открывают ту же inline-строку, а не создают Untitled.
  useEffect(
    () =>
      onInlineCreateRequest(({ kind, parent }) => {
        setSidebarTab('files');
        if (typeof window !== 'undefined' && window.innerWidth < 900) toggleSidebar(true);
        beginCreateRef.current(kind, parent);
      }),
    [setSidebarTab, toggleSidebar],
  );

  const commitDraft = async (name: string) => {
    if (!draft) return;
    const current = draft;
    const created =
      current.kind === 'note'
        ? await createNote(current.parent, name)
        : await createFolder(current.parent, name);
    if (!created) throw new Error('Не удалось создать запись в vault');
    // Пока шло создание, пользователь мог начать другую строку - её не трогаем.
    setDraft((prev) =>
      prev && prev.kind === current.kind && prev.parent === current.parent ? null : prev,
    );
  };

  const deleteNodes = async (paths: string[]) => {
    const targets = topLevelPaths(paths);
    if (targets.length === 0) return;
    try {
      const records = await deleteWithUndo(targets);
      const state = useAppStore.getState();
      const underTarget = (path: string) =>
        targets.some((target) => path === target || path.startsWith(`${target}/`));
      for (const path of [...state.bookmarks]) {
        if (underTarget(path)) state.toggleBookmark(path);
      }
      for (const tab of [...state.tabs]) {
        if (underTarget(tab)) state.closeTab(tab);
      }
      clearSelection();
      if (records.length === 0) {
        setNotice('Удалено', 'success');
        return;
      }
      const label =
        records.length === 1
          ? `Удалено: ${noteDisplayName(records[0].name)}`
          : `Удалено: ${records.length} ${plural(records.length, ['запись', 'записи', 'записей'])}`;
      setNotice(label, 'success', {
        label: 'Вернуть',
        onSelect: () => {
          void restoreRecords(records)
            .then((result) => {
              if (result.failed.length > 0) {
                setNotice(result.failed[0].message, 'error');
                return;
              }
              setNotice(
                result.restored.length === 1
                  ? `Восстановлено: ${result.restored[0]}`
                  : `Восстановлено: ${result.restored.length}`,
                'success',
              );
            })
            .catch((error: unknown) => {
              setNotice(error instanceof Error ? error.message : String(error), 'error');
            });
        },
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const deleteSelection = () => {
    void deleteNodes(selected);
  };

  const startMove = (paths: string[]) => {
    const targets = topLevelPaths(paths);
    if (targets.length === 0) return;
    const blocked = lockedUnder(targets);
    if (blocked) {
      setNotice(
        `Зашифрованную заметку нельзя перенести: ключ сессии привязан к пути «${blocked}».`,
        'error',
      );
      return;
    }
    setMoveError(null);
    setMoveState({ paths: targets, initial: '' });
  };

  const confirmMove = async (target: string) => {
    if (!moveState || moveBusy) return;
    const blocked = lockedUnder(moveState.paths);
    if (blocked) {
      const message = `Зашифрованную заметку нельзя перенести: ключ сессии привязан к пути «${blocked}».`;
      setMoveError(message);
      setNotice(message, 'error');
      return;
    }
    setMoveBusy(true);
    setMoveError(null);
    const failures: string[] = [];
    let moved = 0;

    for (const path of moveState.paths) {
      if (!canMove(path, target)) continue;
      try {
        await moveNode(path, target);
        moved += 1;
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }

    setMoveBusy(false);
    if (failures.length > 0) {
      setMoveError(failures[0]);
      setNotice(failures[0], 'error');
      return;
    }

    setMoveState(null);
    clearSelection();
    setNotice(
      moved === 0
        ? 'Записи уже в этой папке'
        : moved === 1
          ? 'Перемещено: 1'
          : `Перемещено: ${moved}`,
      'success',
    );
  };

  const moveByDrop = (from: string, toDir: string) => {
    const blocked = lockedWithin(from);
    if (blocked) {
      setNotice(
        `Зашифрованную заметку нельзя перенести: ключ сессии привязан к пути «${blocked}».`,
        'error',
      );
      return;
    }
    void moveNode(from, toDir)
      .then(() => setNotice(`Перемещено: ${noteDisplayName(from)}`, 'success'))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        setNotice(
          /already exists/i.test(message)
            ? `В этой папке уже есть «${from.split('/').pop() ?? from}»`
            : message,
          'error',
        );
      });
  };

  const selectionNotes = useMemo(
    () =>
      selected.filter((path) => {
        const node = findNode(tree, path);
        return node !== null && !node.isDir;
      }),
    [selected, tree],
  );

  const allBookmarked =
    selectionNotes.length > 0 && selectionNotes.every((path) => bookmarks.includes(path));

  const bulkBookmark = () => {
    for (const path of selectionNotes) {
      const has = bookmarks.includes(path);
      if (allBookmarked ? has : !has) toggleBookmark(path);
    }
  };

  const showNodeMenu = (node: VaultNode, x: number, y: number) => {
    const bookmarked = bookmarks.includes(node.path);
    const items: MenuItem[] = [];

    if (node.isDir) {
      items.push(
        {
          label: 'Новая заметка в папке',
          icon: <NotePlusIcon size={13} />,
          onSelect: () => beginCreate('note', node.path),
        },
        {
          label: 'Новая папка',
          icon: <FolderPlusIcon size={13} />,
          onSelect: () => beginCreate('folder', node.path),
        },
        {
          label: 'Новый холст',
          icon: <GraphIcon size={13} />,
          onSelect: () => {
            void createCanvas(node.path);
          },
        },
      );
    } else {
      items.push({
        label: 'Открыть',
        icon: <NoteIcon size={13} />,
        onSelect: () => void openNote(node.path),
      });
    }

    items.push({ divider: true, label: '' });

    if (!node.isDir) {
      items.push({
        label: bookmarked ? 'Убрать из закладок' : 'В закладки',
        icon: <BookmarkIcon size={13} />,
        onSelect: () => toggleBookmark(node.path),
      });
    }

    if (!node.isDir && /\.md$/i.test(node.path)) {
      const isLocked = Boolean(locked[node.path]);
      items.push({
        label: 'Зашифровать заметку',
        icon: <LockIcon size={13} />,
        disabled: isLocked,
        hint: isLocked ? 'уже зашифрована' : undefined,
        onSelect: () => {
          void requestLockNote(node.path).catch((error: unknown) => {
            setNotice(error instanceof Error ? error.message : String(error), 'error');
          });
        },
      });

      const text = contents[node.path];
      if (text !== undefined && hasEncryptedFragments(text)) {
        items.push({
          label: 'Расшифровать фрагменты',
          icon: <LockIcon size={13} />,
          onSelect: () => {
            void requestDecryptFragmentsFor(node.path).catch((error: unknown) => {
              setNotice(error instanceof Error ? error.message : String(error), 'error');
            });
          },
        });
      }
    }

    items.push(
      {
        label: 'Переместить в…',
        icon: <FolderIcon size={13} />,
        onSelect: () => startMove([node.path]),
      },
      {
        label: 'Выше в списке',
        icon: <ChevronUpIcon size={13} />,
        onSelect: () => moveInOrder(node.path, 'up'),
      },
      {
        label: 'Ниже в списке',
        icon: <ChevronDownIcon size={13} />,
        onSelect: () => moveInOrder(node.path, 'down'),
      },
      {
        label: 'Переименовать',
        onSelect: () => setRenameTarget(node),
      },
      {
        label: 'Удалить',
        icon: <TrashIcon size={13} />,
        danger: true,
        onSelect: () => void deleteNodes([node.path]),
      },
      { divider: true, label: '' },
      {
        label: 'Копировать путь',
        icon: <CopyIcon size={13} />,
        onSelect: () => {
          void copyToClipboard(node.path).then((ok) => {
            setNotice(ok ? `Путь скопирован: ${node.path}` : `Путь: ${node.path}`);
          });
        },
      },
    );

    setMenu({ x, y, kind: 'node', items });
  };

  const openNodeMenu = (node: VaultNode, x: number, y: number) => showNodeMenu(node, x, y);

  const openNodeMenuFromAnchor = (node: VaultNode, anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    showNodeMenu(node, rect.left, rect.bottom + 4);
  };

  const filterActive = deferredFilter.trim().length > 0;
  const sortLabel = sort.by === 'name' ? 'Имя' : sort.by === 'manual' ? 'Вручную' : 'Дата';
  const rootEmpty = tree.length === 0 && !draft;
  const filterEmpty = !rootEmpty && rows.length === 0 && !draft;

  return (
    <aside className="sidebar" aria-label="Навигация по vault">
      <div className="sidebar-tabs" role="tablist" aria-label="Разделы">
        {SIDEBAR_TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={sidebarTab === id}
            className={`sidebar-tab${sidebarTab === id ? ' is-active' : ''}`}
            onClick={() => setSidebarTab(id)}
          >
            <Icon size={14} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {sidebarTab === 'files' ? (
        <>
          <div className="sidebar-tools" role="toolbar" aria-label="Операции с файлами">
            <button
              type="button"
              className="tool-button"
              title="Новая заметка"
              aria-label="Новая заметка"
              onClick={() => beginCreate('note')}
            >
              <NotePlusIcon size={15} />
            </button>
            <button
              type="button"
              className="tool-button"
              title="Новая папка"
              aria-label="Новая папка"
              onClick={() => beginCreate('folder')}
            >
              <FolderPlusIcon size={15} />
            </button>
            <button
              type="button"
              className="tool-button"
              title="Новый холст"
              aria-label="Новый холст"
              onClick={() => void createCanvas(targetDir)}
            >
              <GraphIcon size={15} />
            </button>
            <button
              type="button"
              className={`tool-button tool-sort${menu?.kind === 'sort' ? ' is-open' : ''}`}
              title="Сортировка"
              aria-label={`Сортировка: ${sortLabel}, ${
                sort.dir === 'asc' ? 'по возрастанию' : 'по убыванию'
              }`}
              aria-haspopup="menu"
              aria-expanded={menu?.kind === 'sort'}
              onClick={(event) => openSortMenu(event.currentTarget)}
            >
              {sort.dir === 'asc' ? <SortAscIcon size={15} /> : <SortDescIcon size={15} />}
              <span className="tool-sort-label">{sortLabel}</span>
            </button>
            <span className="tool-spacer" />
            <button
              type="button"
              className="tool-button"
              title="Корзина"
              aria-label="Открыть корзину"
              onClick={() => setTrashOpen(true)}
            >
              <TrashIcon size={15} />
            </button>
            <button
              type="button"
              className="tool-button"
              title="Свернуть всё"
              aria-label="Свернуть все папки"
              onClick={collapseAll}
            >
              <CollapseIcon size={15} />
            </button>
          </div>

          <div className="files-filter-row">
            <SearchIcon size={12} />
            <input
              type="search"
              className="files-filter-input"
              value={filter}
              placeholder="Фильтр: имя или #тег"
              aria-label="Фильтр по имени или тегу"
              spellCheck={false}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  if (filter) setFilter('');
                  else event.currentTarget.blur();
                }
              }}
            />
            {filter ? (
              <button
                type="button"
                className="files-filter-clear"
                onClick={() => setFilter('')}
                aria-label="Очистить фильтр"
                title="Очистить фильтр"
              >
                <CloseIcon size={11} />
              </button>
            ) : filterActive ? (
              <span className="files-filter-count" aria-hidden="true">
                {rows.length}
              </span>
            ) : null}
          </div>

          {selected.length > 1 ? (
            <BulkActionBar
              count={selected.length}
              bookmarkable={selectionNotes.length > 0}
              allBookmarked={allBookmarked}
              onBookmark={bulkBookmark}
              onMove={() => startMove(selected)}
              onDelete={deleteSelection}
              onClear={clearSelection}
            />
          ) : null}

          {rootEmpty ? (
            <div className="files-empty">
              <div className="files-empty-mark" aria-hidden="true">
                <FolderIcon size={22} />
              </div>
              <p className="files-empty-title">Vault пуст</p>
              <p>Заметок пока нет. Имя задаётся сразу, без Untitled.</p>
              <div className="files-empty-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => beginCreate('note', '')}
                >
                  Создать заметку
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => beginCreate('folder', '')}
                >
                  Создать папку
                </button>
              </div>
            </div>
          ) : filterEmpty ? (
            <div className="files-empty">
              <div className="files-empty-mark" aria-hidden="true">
                <SearchIcon size={20} />
              </div>
              <p className="files-empty-title">Ничего не найдено</p>
              <p>По запросу «{filter.trim()}» нет заметок и папок.</p>
              <div className="files-empty-actions">
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => setFilter('')}
                >
                  Очистить фильтр
                </button>
              </div>
            </div>
          ) : (
            <TreeView
              rows={rows}
              draft={draft}
              onCommitDraft={commitDraft}
              onCancelDraft={() => setDraft(null)}
              onOpen={(path) => void openNote(path)}
              onMenu={openNodeMenu}
              onMore={openNodeMenuFromAnchor}
              onMove={moveByDrop}
            />
          )}
        </>
      ) : sidebarTab === 'search' ? (
        <div className="sidebar-panel">
          <SearchPanel />
        </div>
      ) : (
        <div className="sidebar-panel">
          <BookmarksPanel />
        </div>
      )}

      <div className="sidebar-foot" title={vaultRoot}>
        <div className="stat-line">
          <span>
            {notes.length} {plural(notes.length, ['заметка', 'заметки', 'заметок'])} ·{' '}
            {tags.length} {plural(tags.length, ['тег', 'тега', 'тегов'])}
          </span>
        </div>
        <UpdateButton />
        <button
          type="button"
          className="sidebar-close"
          onClick={() => toggleSidebar(false)}
        >
          <CloseIcon size={12} />
          свернуть
        </button>
      </div>

      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          onClose={() => setMenu(null)}
          label={menu.kind === 'sort' ? 'Сортировка' : 'Действия с файлом'}
        />
      ) : null}

      {renameTarget ? (
        <RenameDialog
          path={renameTarget.path}
          initialName={renameTarget.name}
          onCancel={() => setRenameTarget(null)}
          onRename={async (nextName) => {
            await renamePath(renameTarget.path, nextName);
            setRenameTarget(null);
          }}
        />
      ) : null}

      {trashOpen ? <TrashDialog onClose={() => setTrashOpen(false)} /> : null}

      {moveState ? (
        <MoveDialog
          count={moveState.paths.length}
          folders={moveFolders}
          initial={moveState.initial}
          busy={moveBusy}
          error={moveError}
          onClose={() => {
            if (moveBusy) return;
            setMoveState(null);
            setMoveError(null);
          }}
          onConfirm={(target) => void confirmMove(target)}
        />
      ) : null}
    </aside>
  );
}
