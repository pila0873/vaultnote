import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react';
import type { NoteMeta } from '@vaultnote/core';
import './canvas.css';

/**
 * Canvas — холст Obsidian-формата `.canvas`: JSON с узлами и связями.
 * Файл остаётся обычным текстом в vault, поэтому синхронизируется и
 * редактируется снаружи. Здесь — просмотр и правка узлов: карточки текста,
 * ссылки на заметки, перетаскивание, связи, масштаб.
 */

type Side = 'top' | 'right' | 'bottom' | 'left';

interface CanvasNode {
  id: string;
  type: 'text' | 'file';
  text?: string;
  file?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

interface CanvasEdge {
  id: string;
  fromNode: string;
  fromSide?: Side;
  toNode: string;
  toSide?: Side;
  label?: string;
}

interface CanvasDoc {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export interface CanvasViewProps {
  path: string;
  text: string;
  notes: NoteMeta[];
  onChange: (next: string) => void;
  onOpenNote: (path: string) => void;
}

const MIN_SCALE = 0.2;
const MAX_SCALE = 3;
const MIN_SIZE = 140;

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function emptyDoc(): CanvasDoc {
  return { nodes: [], edges: [] };
}

function parseDoc(text: string): CanvasDoc {
  try {
    const raw = JSON.parse(text) as Partial<CanvasDoc> | null;
    if (!raw || typeof raw !== 'object') return emptyDoc();
    const nodes: CanvasNode[] = Array.isArray(raw.nodes)
      ? raw.nodes
          .filter((node): node is CanvasNode => Boolean(node) && typeof node === 'object')
          .map((node) => ({
            id: String(node.id ?? newId()),
            type: node.type === 'file' ? 'file' : 'text',
            text: typeof node.text === 'string' ? node.text : undefined,
            file: typeof node.file === 'string' ? node.file : undefined,
            x: Number.isFinite(node.x) ? Number(node.x) : 0,
            y: Number.isFinite(node.y) ? Number(node.y) : 0,
            width: Number.isFinite(node.width) ? Math.max(MIN_SIZE, Number(node.width)) : 260,
            height: Number.isFinite(node.height) ? Math.max(MIN_SIZE, Number(node.height)) : 180,
            color: typeof node.color === 'string' ? node.color : undefined,
          }))
      : [];
    const ids = new Set(nodes.map((node) => node.id));
    const edges: CanvasEdge[] = Array.isArray(raw.edges)
      ? raw.edges
          .filter((edge): edge is CanvasEdge => Boolean(edge) && typeof edge === 'object')
          .filter((edge) => ids.has(edge.fromNode) && ids.has(edge.toNode))
          .map((edge, index) => ({
            id: String(edge.id ?? `edge-${index}`),
            fromNode: String(edge.fromNode),
            toNode: String(edge.toNode),
            fromSide: edge.fromSide,
            toSide: edge.toSide,
            label: typeof edge.label === 'string' ? edge.label : undefined,
          }))
      : [];
    return { nodes, edges };
  } catch {
    return emptyDoc();
  }
}

function centerOf(node: CanvasNode): { x: number; y: number } {
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

function edgePath(from: CanvasNode, to: CanvasNode): string {
  const a = centerOf(from);
  const b = centerOf(to);
  const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
  return `M ${a.x} ${a.y} C ${a.x + Math.sign(b.x - a.x || 1) * dx} ${a.y}, ${
    b.x - Math.sign(b.x - a.x || 1) * dx
  } ${b.y}, ${b.x} ${b.y}`;
}

export function CanvasView({ path, text, notes, onChange, onOpenNote }: CanvasViewProps) {
  const initial = useMemo(() => parseDoc(text), [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const [doc, setDoc] = useState<CanvasDoc>(initial);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selected, setSelected] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [filter, setFilter] = useState('');

  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<
    | { kind: 'pan'; startX: number; startY: number; originX: number; originY: number }
    | { kind: 'node'; id: string; startX: number; startY: number; originX: number; originY: number }
    | { kind: 'resize'; id: string; startX: number; startY: number; width: number; height: number }
    | null
  >(null);

  const commit = useCallback(
    (next: CanvasDoc) => {
      setDoc(next);
      onChange(JSON.stringify(next, null, 2));
    },
    [onChange],
  );

  const patchNode = (id: string, patch: Partial<CanvasNode>) => {
    commit({
      ...doc,
      nodes: doc.nodes.map((node) => (node.id === id ? { ...node, ...patch } : node)),
    });
  };

  const zoomBy = (factor: number, anchor?: { x: number; y: number }) => {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
    if (anchor) {
      setPan((origin) => ({
        x: anchor.x - ((anchor.x - origin.x) / scale) * next,
        y: anchor.y - ((anchor.y - origin.y) / scale) * next,
      }));
    }
    setScale(next);
  };

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const rect = surfaceRef.current?.getBoundingClientRect();
    const anchor = rect
      ? { x: event.clientX - rect.left, y: event.clientY - rect.top }
      : undefined;
    zoomBy(event.deltaY < 0 ? 1.1 : 1 / 1.1, anchor);
  };

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.cv-node, .cv-toolbar, .cv-picker')) return;
    dragRef.current = {
      kind: 'pan',
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected([]);
  };

  const startNodeDrag = (event: ReactPointerEvent<HTMLElement>, node: CanvasNode) => {
    event.stopPropagation();
    if ((event.target as HTMLElement).closest('.cv-resize, .cv-node-body')) return;
    setSelected((current) =>
      event.shiftKey
        ? current.includes(node.id)
          ? current.filter((item) => item !== node.id)
          : [...current, node.id]
        : [node.id],
    );
    dragRef.current = {
      kind: 'node',
      id: node.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: node.x,
      originY: node.y,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const startResize = (event: ReactPointerEvent<HTMLElement>, node: CanvasNode) => {
    event.stopPropagation();
    dragRef.current = {
      kind: 'resize',
      id: node.id,
      startX: event.clientX,
      startY: event.clientY,
      width: node.width,
      height: node.height,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = (event.clientX - drag.startX) / scale;
      const dy = (event.clientY - drag.startY) / scale;
      if (drag.kind === 'pan') {
        setPan({ x: drag.originX + (event.clientX - drag.startX), y: drag.originY + (event.clientY - drag.startY) });
        return;
      }
      if (drag.kind === 'node') {
        setDoc((current) => ({
          ...current,
          nodes: current.nodes.map((node) =>
            node.id === drag.id ? { ...node, x: drag.originX + dx, y: drag.originY + dy } : node,
          ),
        }));
        return;
      }
      setDoc((current) => ({
        ...current,
        nodes: current.nodes.map((node) =>
          node.id === drag.id
            ? {
                ...node,
                width: Math.max(MIN_SIZE, drag.width + dx),
                height: Math.max(MIN_SIZE, drag.height + dy),
              }
            : node,
        ),
      }));
    };

    const onUp = () => {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      if (drag.kind !== 'pan') {
        setDoc((current) => {
          onChange(JSON.stringify(current, null, 2));
          return current;
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [scale, onChange]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (selected.length === 0) return;
      event.preventDefault();
      const remove = new Set(selected);
      commit({
        nodes: doc.nodes.filter((node) => !remove.has(node.id)),
        edges: doc.edges.filter((edge) => !remove.has(edge.fromNode) && !remove.has(edge.toNode)),
      });
      setSelected([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commit, doc, selected]);

  const addText = () => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    const stagger = doc.nodes.length * 24;
    const x = rect ? (-pan.x + rect.width / 2) / scale - 130 : 40;
    const y = rect ? (-pan.y + rect.height / 2) / scale - 90 : 40;
    const node: CanvasNode = {
      id: newId(),
      type: 'text',
      text: '',
      x: Math.round(x + stagger),
      y: Math.round(y + stagger),
      width: 260,
      height: 180,
    };
    commit({ ...doc, nodes: [...doc.nodes, node] });
    setSelected([node.id]);
  };

  const addNote = (notePath: string) => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    const x = rect ? (-pan.x + rect.width / 2) / scale - 130 : 40;
    const y = rect ? (-pan.y + rect.height / 2) / scale - 70 : 40;
    const node: CanvasNode = {
      id: newId(),
      type: 'file',
      file: notePath,
      x: Math.round(x + doc.nodes.length * 24),
      y: Math.round(y + doc.nodes.length * 24),
      width: 260,
      height: 150,
    };
    commit({ ...doc, nodes: [...doc.nodes, node] });
    setSelected([node.id]);
    setPickerOpen(false);
    setFilter('');
  };

  const connectSelected = () => {
    if (selected.length < 2) return;
    const [fromNode, toNode] = selected;
    if (doc.edges.some((edge) => edge.fromNode === fromNode && edge.toNode === toNode)) return;
    commit({
      ...doc,
      edges: [...doc.edges, { id: newId(), fromNode, toNode }],
    });
  };

  const deleteSelected = () => {
    if (selected.length === 0) return;
    const remove = new Set(selected);
    commit({
      nodes: doc.nodes.filter((node) => !remove.has(node.id)),
      edges: doc.edges.filter((edge) => !remove.has(edge.fromNode) && !remove.has(edge.toNode)),
    });
    setSelected([]);
  };

  useEffect(() => {
    setDoc(parseDoc(text));
    setSelected([]);
    // Новый файл — новый холст; правки того же файла приходят через doc.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const filteredNotes = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const list = term
      ? notes.filter((note) => note.path.toLowerCase().includes(term))
      : notes;
    return list.slice(0, 60);
  }, [notes, filter]);

  // Начальное положение: холст открывается по центру первой карточки.
  useEffect(() => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect || doc.nodes.length === 0) return;
    const minX = Math.min(...doc.nodes.map((node) => node.x));
    const minY = Math.min(...doc.nodes.map((node) => node.y));
    setPan({ x: 40 - minX * scale, y: 40 - minY * scale });
    // Только при открытии файла.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const byId = new Map(doc.nodes.map((node) => [node.id, node]));

  return (
    <div className="canvas-root" aria-label={`Холст: ${path}`}>
      <div className="cv-toolbar">
        <button type="button" className="cv-button" onClick={addText}>
          + Карточка
        </button>
        <button type="button" className="cv-button" onClick={() => setPickerOpen((open) => !open)}>
          + Заметка
        </button>
        <button
          type="button"
          className="cv-button"
          onClick={connectSelected}
          disabled={selected.length < 2}
          title="Выделите две карточки (Shift+клик)"
        >
          Связать
        </button>
        <button
          type="button"
          className="cv-button"
          onClick={deleteSelected}
          disabled={selected.length === 0}
        >
          Удалить
        </button>
        <span className="cv-spacer" />
        <button type="button" className="cv-button" onClick={() => zoomBy(1 / 1.2)} aria-label="Уменьшить">
          −
        </button>
        <span className="cv-zoom">{Math.round(scale * 100)}%</span>
        <button type="button" className="cv-button" onClick={() => zoomBy(1.2)} aria-label="Увеличить">
          +
        </button>
        <button
          type="button"
          className="cv-button"
          onClick={() => {
            setScale(1);
            setPan({ x: 40, y: 40 });
          }}
        >
          Сброс
        </button>
      </div>

      {pickerOpen ? (
        <div className="cv-picker" role="dialog" aria-label="Добавить заметку на холст">
          <input
            className="cv-picker-input"
            value={filter}
            placeholder="Поиск заметки"
            aria-label="Поиск заметки"
            autoFocus
            onChange={(event) => setFilter(event.target.value)}
          />
          <div className="cv-picker-list">
            {filteredNotes.map((note) => (
              <button
                key={note.path}
                type="button"
                className="cv-picker-item"
                onClick={() => addNote(note.path)}
              >
                <span>{note.title || note.path}</span>
                <span className="cv-picker-path">{note.path}</span>
              </button>
            ))}
            {filteredNotes.length === 0 ? <p className="cv-picker-empty">Ничего не найдено</p> : null}
          </div>
          <button type="button" className="cv-button" onClick={() => setPickerOpen(false)}>
            Закрыть
          </button>
        </div>
      ) : null}

      <div
        ref={surfaceRef}
        className="cv-surface"
        onPointerDown={startPan}
        onWheel={onWheel}
      >
        <div
          className="cv-world"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}
        >
          <svg className="cv-edges" aria-hidden="true">
            {doc.edges.map((edge) => {
              const from = byId.get(edge.fromNode);
              const to = byId.get(edge.toNode);
              if (!from || !to) return null;
              return (
                <path
                  key={edge.id}
                  d={edgePath(from, to)}
                  className="cv-edge"
                  onClick={() => {
                    commit({ ...doc, edges: doc.edges.filter((item) => item.id !== edge.id) });
                  }}
                />
              );
            })}
          </svg>

          {doc.nodes.map((node) => {
            const isSelected = selected.includes(node.id);
            return (
              <div
                key={node.id}
                className={`cv-node${isSelected ? ' is-selected' : ''}${
                  node.type === 'file' ? ' is-file' : ''
                }`}
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  height: node.height,
                  borderColor: node.color,
                }}
                onPointerDown={(event) => startNodeDrag(event, node)}
              >
                <div className="cv-node-head">
                  <span className="cv-node-kind">
                    {node.type === 'file' ? node.file ?? 'заметка' : 'карточка'}
                  </span>
                  {node.type === 'file' && node.file ? (
                    <button
                      type="button"
                      className="cv-node-open"
                      onClick={(event) => {
                        event.stopPropagation();
                        if (node.file) onOpenNote(node.file);
                      }}
                    >
                      открыть
                    </button>
                  ) : null}
                </div>
                {node.type === 'file' ? (
                  <div className="cv-node-body cv-node-link">
                    {node.file ? node.file.split('/').pop()?.replace(/\.md$/i, '') : 'файл не выбран'}
                  </div>
                ) : (
                  <textarea
                    className="cv-node-body cv-node-text"
                    value={node.text ?? ''}
                    placeholder="Текст карточки…"
                    onChange={(event) => patchNode(node.id, { text: event.target.value })}
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                  />
                )}
                <span
                  className="cv-resize"
                  role="presentation"
                  onPointerDown={(event) => startResize(event, node)}
                />
              </div>
            );
          })}
        </div>

        {doc.nodes.length === 0 ? (
          <div className="cv-empty">
            <p>Холст пуст.</p>
            <p className="muted">Добавьте карточку или заметку и свяжите их линией.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default CanvasView;

