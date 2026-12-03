import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, KeyboardEvent, MouseEvent } from 'react';
import type { VaultNode } from '@vaultnote/core';
import { useAppStore } from '../../store/useAppStore';
import { useSelectionStore } from '../../store/useSelectionStore';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FileTypeIcon,
  FolderIcon,
  FolderOpenIcon,
  LockIcon,
  MoreIcon,
} from '../../components/icons';
import type { CreateDraft, TreeRow } from './tree';
import { DEFAULT_ROW_HEIGHT } from './tree';
import { InlineCreateRow } from './InlineCreateRow';
import { canMove } from './move';

interface TreeViewProps {
  rows: TreeRow[];
  draft: CreateDraft | null;
  onCommitDraft: (name: string) => Promise<void>;
  onCancelDraft: () => void;
  onOpen: (path: string) => void;
  onMenu: (node: VaultNode, x: number, y: number) => void;
  onMore: (node: VaultNode, anchor: HTMLElement) => void;
  onMove: (from: string, toDir: string) => void;
}

const OVERSCAN = 8;

function ModifierClick(event: MouseEvent | KeyboardEvent): 'toggle' | 'range' | 'single' {
  if (event.metaKey || event.ctrlKey) return 'toggle';
  if (event.shiftKey) return 'range';
  return 'single';
}

/**
 * Виртуализированное дерево: в DOM живут только строки видимого окна плюс
 * запас. Высота строки фиксирована и приходит из CSS-переменной, поэтому
 * мобильный размер (44px) и десктопный (26px) считаются одинаково корректно.
 */
export function TreeView({
  rows,
  draft,
  onCommitDraft,
  onCancelDraft,
  onOpen,
  onMenu,
  onMore,
  onMove,
}: TreeViewProps) {
  const activePath = useAppStore((state) => state.activePath);
  const locked = useAppStore((state) => state.locked);
  const collapsed = useAppStore((state) => state.collapsed);
  const toggleFolder = useAppStore((state) => state.toggleFolder);

  const selected = useSelectionStore((state) => state.selected);
  const selectOnly = useSelectionStore((state) => state.selectOnly);
  const toggleSelected = useSelectionStore((state) => state.toggle);
  const selectRange = useSelectionStore((state) => state.selectRange);
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const visiblePaths = useMemo(
    () => rows.filter((row) => row.node !== null).map((row) => row.node!.path),
    [rows],
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [rowHeight, setRowHeight] = useState(DEFAULT_ROW_HEIGHT);
  const [viewport, setViewport] = useState({ top: 0, height: 640 });

  const [dragPath, setDragPath] = useState<string | null>(null);
  const [dropPath, setDropPath] = useState<string | null>(null);
  const dragRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    const read = () => {
      const raw = getComputedStyle(element).getPropertyValue('--files-row-height');
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed) && parsed > 0) setRowHeight(parsed);
      setViewport((current) =>
        current.height === element.clientHeight
          ? current
          : { ...current, height: element.clientHeight },
      );
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    window.addEventListener('resize', read);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', read);
    };
  }, []);

  useEffect(() => {
    if (!dragPath) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      dragRef.current = null;
      setDragPath(null);
      setDropPath(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dragPath]);

  const draftKey = draft ? `${draft.kind}:${draft.parent}` : null;
  useEffect(() => {
    if (!draftKey) return;
    const index = rows.findIndex((row) => row.draft);
    const element = scrollRef.current;
    if (index === -1 || !element) return;
    const top = index * rowHeight;
    const bottom = top + rowHeight;
    if (top < element.scrollTop || bottom > element.scrollTop + element.clientHeight) {
      element.scrollTop = Math.max(0, top - element.clientHeight / 2);
    }
  }, [draftKey, rows, rowHeight]);

  const activate = (node: VaultNode, event: MouseEvent<HTMLElement> | KeyboardEvent) => {
    const mode = ModifierClick(event);
    if (mode === 'toggle') {
      toggleSelected(node.path);
      return;
    }
    if (mode === 'range') {
      selectRange(node.path, visiblePaths);
      return;
    }
    selectOnly(node.path);
    if (node.isDir) toggleFolder(node.path);
    else onOpen(node.path);
  };

  const startDrag = (event: DragEvent<HTMLElement>, node: VaultNode) => {
    dragRef.current = node.path;
    setDragPath(node.path);
    setDropPath(null);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', node.path);
  };

  const endDrag = () => {
    dragRef.current = null;
    setDragPath(null);
    setDropPath(null);
  };

  const dropOn = (event: DragEvent<HTMLElement>, target: string) => {
    event.preventDefault();
    event.stopPropagation();
    const from = dragRef.current;
    endDrag();
    if (!from || !canMove(from, target)) return;
    onMove(from, target);
  };

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    setViewport((current) =>
      current.top === element.scrollTop ? current : { ...current, top: element.scrollTop },
    );
  };

  const top = Math.min(
    viewport.top,
    Math.max(0, rows.length * rowHeight - viewport.height),
  );
  const start = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN);
  const end = Math.min(
    rows.length,
    Math.ceil((top + viewport.height) / rowHeight) + OVERSCAN,
  );
  const windowRows = rows.slice(start, end);

  return (
    <nav
      ref={scrollRef}
      className={`sidebar-scroll files-tree-scroll${dropPath === '' ? ' is-root-drop' : ''}`}
      aria-label="Файлы vault"
      onScroll={onScroll}
      onDragOver={(event) => {
        if (!dragRef.current) return;
        if (dragRef.current && canMove(dragRef.current, '')) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setDropPath('');
        }
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDropPath((current) => (current === '' ? null : current));
      }}
      onDrop={(event) => dropOn(event, '')}
    >
      <ul className="files-tree" style={{ height: rows.length * rowHeight }}>
        {windowRows.map((row, index) => {
          const absolute = start + index;
          const style = {
            top: absolute * rowHeight,
            height: rowHeight,
          } as CSSProperties;

          if (row.draft) {
            return (
              <li key={row.key} className="files-tree-row" style={style}>
                <InlineCreateRow
                  kind={row.draft.kind}
                  depth={row.depth}
                  onCommit={onCommitDraft}
                  onCancel={onCancelDraft}
                />
              </li>
            );
          }

          const node = row.node;
          if (!node) return null;

          const isActive = activePath === node.path;
          const isSelected = selectedSet.has(node.path);
          const isCollapsed = collapsed.includes(node.path);
          const isDropTarget = dropPath === node.path;

          const moreButton = (
            <button
              type="button"
              className="tree-more"
              aria-label={`Действия: ${node.name}`}
              draggable={false}
              onClick={(event) => {
                event.stopPropagation();
                onMore(node, event.currentTarget);
              }}
            >
              <MoreIcon size={13} />
            </button>
          );

          const className = [
            'tree-item',
            isActive ? 'is-active' : '',
            isSelected ? 'files-selected' : '',
            isDropTarget ? 'files-drop' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <li key={row.key} className="files-tree-row" style={style}>
              <div
                className={className}
                onDragOver={(event) => {
                  event.stopPropagation();
                  if (!node.isDir || !dragRef.current) return;
                  if (!canMove(dragRef.current, node.path)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  setDropPath(node.path);
                }}
                onDragLeave={() => {
                  setDropPath((current) => (current === node.path ? null : current));
                }}
                onDrop={(event) => {
                  event.stopPropagation();
                  if (node.isDir) dropOn(event, node.path);
                }}
              >
                {node.isDir ? (
                  <button
                    type="button"
                    className="tree-row tree-folder-row"
                    draggable
                    aria-expanded={!isCollapsed}
                    title={node.path}
                    style={{ '--depth': row.depth } as CSSProperties}
                    onDragStart={(event) => startDrag(event, node)}
                    onDragEnd={endDrag}
                    onClick={(event) => activate(node, event)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      onMenu(node, event.clientX, event.clientY);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                        event.preventDefault();
                        onMore(node, event.currentTarget);
                        return;
                      }
                      if (
                        (event.ctrlKey || event.metaKey || event.shiftKey) &&
                        (event.key === ' ' || event.key === 'Enter')
                      ) {
                        event.preventDefault();
                        activate(node, event);
                      }
                    }}
                  >
                    <span className="tree-caret" aria-hidden="true">
                      {isCollapsed ? <ChevronRightIcon size={10} /> : <ChevronDownIcon size={10} />}
                    </span>
                    <span className="tree-icon" aria-hidden="true">
                      {isCollapsed ? <FolderIcon size={14} /> : <FolderOpenIcon size={14} />}
                    </span>
                    <span className="tree-label">{node.name}</span>
                    <span className="tree-count">{node.children?.length ?? 0}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`tree-row tree-file-row${isActive ? ' is-active' : ''}`}
                    draggable
                    aria-pressed={isSelected}
                    title={node.path}
                    style={{ '--depth': row.depth } as CSSProperties}
                    onDragStart={(event) => startDrag(event, node)}
                    onDragEnd={endDrag}
                    onClick={(event) => activate(node, event)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      onMenu(node, event.clientX, event.clientY);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                        event.preventDefault();
                        onMore(node, event.currentTarget);
                        return;
                      }
                      if (
                        (event.ctrlKey || event.metaKey || event.shiftKey) &&
                        (event.key === ' ' || event.key === 'Enter')
                      ) {
                        event.preventDefault();
                        activate(node, event);
                      }
                    }}
                  >
                    <span className="tree-icon" aria-hidden="true">
                      <FileTypeIcon path={node.path} size={14} />
                    </span>
                    <span className="tree-label">{node.name.replace(/\.md$/i, '')}</span>
                    {locked[node.path] ? (
                      <span
                        className="tree-lock"
                        role="img"
                        aria-label="Зашифровано"
                        title="Зашифровано"
                      >
                        <LockIcon size={11} />
                      </span>
                    ) : null}
                  </button>
                )}
                {moreButton}
              </div>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
