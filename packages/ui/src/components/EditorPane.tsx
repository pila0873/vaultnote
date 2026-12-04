import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { MarkdownEditor, type EditorHandle } from '../editor/MarkdownEditor';
import { EditorToolbar } from '../editor/EditorToolbar';
import { useAppStore } from '../store/useAppStore';
import { plural } from '../lib/plural';
import { Preview } from './Preview';

// Тяжёлые viewer'ы (pdf.js/exceljs/mammoth) грузим отдельным чанком.
const DocumentRouter = lazy(() =>
  import('../features/documents').then((m) => ({ default: m.DocumentRouter })),
);

const CanvasView = lazy(() =>
  import('../features/canvas').then((m) => ({ default: m.CanvasView })),
);

const SPLIT_KEY = 'vaultnote.editor.split';
const SPLIT_MIN = 0.22;
const SPLIT_MAX = 0.78;
const SPLIT_DEFAULT = 0.5;
const SPLIT_STEP = 0.03;
const SPLIT_GUTTER = 8;

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return SPLIT_DEFAULT;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value));
}

function readSplitRatio(): number {
  try {
    const raw = window.localStorage.getItem(SPLIT_KEY);
    if (raw === null) return SPLIT_DEFAULT;
    return clampRatio(Number(raw));
  } catch {
    return SPLIT_DEFAULT;
  }
}

function writeSplitRatio(value: number): void {
  try {
    window.localStorage.setItem(SPLIT_KEY, String(value));
  } catch {
    // Приватный режим может запретить storage: доля живёт до перезагрузки.
  }
}

export function EditorPane() {
  const activePath = useAppStore((s) => s.activePath);
  const activeNote = useAppStore((s) => s.activeNote);
  const contents = useAppStore((s) => s.contents);
  const dirty = useAppStore((s) => s.dirty);
  const mode = useAppStore((s) => s.mode);
  const settings = useAppStore((s) => s.settings);
  const notes = useAppStore((s) => s.notes);
  const setContent = useAppStore((s) => s.setContent);
  const openNote = useAppStore((s) => s.openNote);
  const openPalette = useAppStore((s) => s.openPalette);
  const resolveLink = useAppStore((s) => s.resolveLink);
  const platform = useAppStore((s) => s.platform);
  const core = useAppStore((s) => s.core);
  const isNoteLocked = useAppStore((s) => s.isNoteLocked);
  const requestLockActiveNote = useAppStore((s) => s.requestLockActiveNote);
  const requestDecryptFragments = useAppStore((s) => s.requestDecryptFragments);
  const requestEncryptSelection = useAppStore((s) => s.requestEncryptSelection);

  const paneRef = useRef<HTMLDivElement | null>(null);
  const [editor, setEditor] = useState<EditorHandle | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [selectionEmpty, setSelectionEmpty] = useState(true);
  const [splitRatio, setSplitRatio] = useState(readSplitRatio);
  const [stacked, setStacked] = useState(
    () => window.matchMedia?.('(max-width: 900px)').matches ?? false,
  );
  const [resizing, setResizing] = useState(false);
  const ratioRef = useRef(splitRatio);
  const draggingRef = useRef(false);

  useEffect(() => {
    ratioRef.current = splitRatio;
  }, [splitRatio]);

  // Разделитель живёт только в широком сплите; на <=900px панели стекаются.
  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 900px)');
    if (!query) return;
    const onChange = () => setStacked(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!resizing) return;
    const stop = () => {
      draggingRef.current = false;
      setResizing(false);
      writeSplitRatio(ratioRef.current);
    };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [resizing]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      if (!draggingRef.current) return;
      const pane = paneRef.current;
      if (!pane) return;
      const rect = pane.getBoundingClientRect();
      if (rect.width <= 0) return;
      setSplitRatio(clampRatio((event.clientX - rect.left) / rect.width));
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [resizing]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    // preventDefault гасит и фокус от мыши: без него стрелки не работают.
    event.currentTarget.focus({ preventScroll: true });
    draggingRef.current = true;
    setResizing(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const resetResize = () => {
    ratioRef.current = SPLIT_DEFAULT;
    setSplitRatio(SPLIT_DEFAULT);
    writeSplitRatio(SPLIT_DEFAULT);
  };

  const nudgeResize = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? SPLIT_MIN : SPLIT_MAX;
      ratioRef.current = next;
      setSplitRatio(next);
      writeSplitRatio(next);
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = clampRatio(ratioRef.current + (event.key === 'ArrowRight' ? 1 : -1) * SPLIT_STEP);
    ratioRef.current = next;
    setSplitRatio(next);
    writeSplitRatio(next);
  };

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  // Expand имеет смысл только в split: в edit превью и так скрыто.
  useEffect(() => {
    if (mode !== 'split') setExpanded(false);
    if (mode === 'preview') setFullscreen(false);
  }, [mode]);

  const toggleFullscreen = () => setFullscreen((prev) => !prev);

  const text = activePath ? (contents[activePath] ?? '') : '';

  const stats = useMemo(() => {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return { words, chars: text.length, lines: text.split('\n').length };
  }, [text]);

  if (!activePath) {
    return (
      <div className="empty-state">
        <div className="empty-mark">◈</div>
        <h2>Vault открыт, заметка не выбрана</h2>
        <p className="muted">
          Выберите файл в дереве слева или начните с быстрого перехода.
        </p>
        <button type="button" className="primary-button" onClick={() => openPalette('')}>
          Открыть заметку <kbd>Ctrl K</kbd>
        </button>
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
      </div>
    );
  }

  const openLink = (raw: string) => {
    const path = resolveLink(raw);
    if (path) void openNote(path);
  };

  // Документы (pdf/docx/xlsx) уходят в свой роутер, а не в markdown-редактор.
  let docKind: ReturnType<NonNullable<typeof core>['documents']['kindOf']> = 'md';
  if (core) {
    try {
      docKind = core.documents.kindOf(activePath);
    } catch {
      docKind = 'md';
    }
  }
  const isDocument = docKind === 'pdf' || docKind === 'docx' || docKind === 'xlsx';

  if (isDocument) {
    if (!platform || !core) return null;
    return (
      <div className="editor-pane document-pane">
        <Suspense
          fallback={
            <div className="empty-state">
              <p className="muted">Загружаем просмотрщик…</p>
            </div>
          }
        >
          <DocumentRouter path={activePath} platform={platform} documents={core.documents} />
        </Suspense>
      </div>
    );
  }

  if (docKind === 'canvas') {
    return (
      <div className="editor-pane document-pane">
        <Suspense
          fallback={
            <div className="empty-state">
              <p className="muted">Открываем холст…</p>
            </div>
          }
        >
          <CanvasView
            path={activePath}
            text={text}
            notes={notes}
            onChange={(next) => setContent(activePath, next)}
            onOpenNote={(target) => void openNote(target)}
          />
        </Suspense>
      </div>
    );
  }

  const paneClasses = [
    'editor-pane',
    `mode-${mode}`,
    mode !== 'preview' ? 'with-toolbar' : '',
    expanded ? 'is-expanded' : '',
    fullscreen ? 'is-fullscreen' : '',
    resizing ? 'is-resizing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // Своя доля панелей вместо фиксированных 50/50; в стеке и в expand не нужна.
  const splitColumns =
    mode === 'split' && !expanded && !stacked
      ? {
          gridTemplateColumns: `minmax(0, ${splitRatio}fr) ${SPLIT_GUTTER}px minmax(0, ${
            1 - splitRatio
          }fr)`,
        }
      : undefined;

  const noteLocked = activePath ? isNoteLocked(activePath) : false;
  const hasEncryptedFragments = text.includes('%%vnenc:');

  return (
    <div
      className={paneClasses}
      ref={paneRef}
      style={splitColumns}
      id="editor-panel"
      role="tabpanel"
      aria-label="Редактор"
      tabIndex={-1}
    >
      {mode !== 'preview' ? (
        <EditorToolbar
          editor={editor}
          noteLocked={noteLocked}
          hasEncryptedFragments={hasEncryptedFragments}
          selectionEmpty={selectionEmpty}
          onLockNote={requestLockActiveNote}
          onDecryptFragments={requestDecryptFragments}
          onEncryptSelection={requestEncryptSelection}
          expanded={expanded}
          canExpand={mode === 'split'}
          onToggleExpanded={() => setExpanded((prev) => !prev)}
          fullscreen={fullscreen}
          onToggleFullscreen={toggleFullscreen}
        />
      ) : null}

      {mode !== 'preview' ? (
        <div className="editor-column">
          <MarkdownEditor
            key={activePath}
            ref={setEditor}
            value={text}
            fontSize={settings.fontSize}
            onChange={(next) => setContent(activePath, next)}
            onOpenLink={openLink}
            onSelectionChange={setSelectionEmpty}
          />
        </div>
      ) : null}

      {mode !== 'edit' ? (
        <div className="preview-column">
          <Preview text={text} onOpenLink={openLink} />
        </div>
      ) : null}

      {mode === 'split' && !expanded && !stacked ? (
        <div
          className="editor-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Разделитель редактора и превью"
          aria-valuemin={Math.round(SPLIT_MIN * 100)}
          aria-valuemax={Math.round(SPLIT_MAX * 100)}
          aria-valuenow={Math.round(splitRatio * 100)}
          tabIndex={0}
          data-dragging={resizing ? 'true' : undefined}
          title="Потяните, чтобы изменить ширину. Двойной клик сбрасывает."
          onPointerDown={startResize}
          onDoubleClick={resetResize}
          onKeyDown={nudgeResize}
        />
      ) : null}

      <div className="status-bar">
        <span className="status-path" title={activePath}>
          {activePath}
        </span>
        <span className="status-spacer" />
        <span>
          {activeNote?.headings.length ?? 0}{' '}
          {plural.headings(activeNote?.headings.length ?? 0)}
        </span>
        <span>
          {stats.words} {plural.words(stats.words)} · {stats.chars}{' '}
          {plural.chars(stats.chars)}
        </span>
        <span>
          {stats.lines} {plural.lines(stats.lines)}
        </span>
        <span className={dirty[activePath] ? 'status-dirty is-dirty' : 'status-dirty'}>
          {dirty[activePath] ? 'сохраняется…' : 'сохранено'}
        </span>
        <span className="status-hint">Ctrl+клик по [[ссылке]]</span>
      </div>
    </div>
  );
}
