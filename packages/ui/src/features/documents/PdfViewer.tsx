// PdfViewer: постраничный рендер через pdf.js, text layer, поиск, аннотации.
//
// Аннотации хранятся в page-space: rect { x, y, w, h } в долях страницы (0..1),
// origin: левый верхний угол. Так они переживают изменение масштаба и DPI.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url';

import type { DocumentService, PdfAnnotation } from '@vaultnote/core';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const HIGHLIGHT_COLORS = ['#ffd54f', '#81c784', '#64b5f6', '#f06292', '#ba68c8'];
const MAX_SEARCH_MATCHES = 500;
const MAX_SELECTION_TEXT = 500;
const MIN_QUERY_LENGTH = 2;

interface PdfViewerProps {
  path: string;
  documents: DocumentService;
}

interface SelectionDraft {
  page: number;
  rects: NonNullable<PdfAnnotation['rects']>;
  text: string;
}

interface SearchMatch {
  page: number;
  item: number;
}

type LoadState = 'loading' | 'ready' | 'error';

export default function PdfViewer({ path, documents }: PdfViewerProps) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);

  const [scale, setScale] = useState(1.2);
  const [pageText, setPageText] = useState<string[][]>([]);

  const [query, setQuery] = useState('');
  const [activeMatch, setActiveMatch] = useState(0);

  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);

  const [draft, setDraft] = useState<SelectionDraft | null>(null);
  const [color, setColor] = useState(HIGHLIGHT_COLORS[0]);
  const [commentText, setCommentText] = useState('');
  const [commentOpen, setCommentOpen] = useState(false);

  const pagesRef = useRef<HTMLDivElement>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());

  // ── загрузка документа ────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let loadingTask: ReturnType<typeof pdfjs.getDocument> | null = null;

    setState('loading');
    setError(null);
    setDoc(null);
    setPageText([]);
    setDraft(null);
    setAnnotations([]);
    setSaveState('idle');

    (async () => {
      const bytes = await documents.readPdf(path);
      if (cancelled) return;
      const task = pdfjs.getDocument({ data: bytes });
      loadingTask = task;
      const pdf = await task.promise;
      if (cancelled) {
        await task.destroy();
        return;
      }
      setDoc(pdf);
      setState('ready');
    })().catch((err: unknown) => {
      if (cancelled) return;
      setError(messageOf(err));
      setState('error');
    });

    // Аннотации грузим отдельно: битый sidecar не должен закрывать просмотр.
    documents
      .annotations(path)
      .then((list) => {
        if (!cancelled) setAnnotations(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSaveState('error');
          setSaveError(messageOf(err));
        }
      });

    return () => {
      cancelled = true;
      void loadingTask?.destroy();
    };
  }, [path, documents]);

  // ── текст страниц для поиска ──────────────────────────────────────────
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;

    (async () => {
      const collected: string[][] = [];
      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
        const page = await doc.getPage(pageNumber);
        const content = await page.getTextContent();
        const strings: string[] = [];
        for (const item of content.items) {
          if ('str' in item) strings.push(item.str);
        }
        collected.push(strings);
      }
      if (!cancelled) setPageText(collected);
    })().catch(() => {
      // Поиск по тексту: необязательная функция; рендер продолжает работать.
      if (!cancelled) setPageText([]);
    });

    return () => {
      cancelled = true;
    };
  }, [doc]);

  const matches = useMemo<SearchMatch[]>(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < MIN_QUERY_LENGTH) return [];

    const found: SearchMatch[] = [];
    for (let page = 0; page < pageText.length; page += 1) {
      const items = pageText[page];
      for (let item = 0; item < items.length; item += 1) {
        if (items[item].toLowerCase().includes(needle)) {
          found.push({ page: page + 1, item });
          if (found.length >= MAX_SEARCH_MATCHES) return found;
        }
      }
    }
    return found;
  }, [pageText, query]);

  useEffect(() => {
    setActiveMatch(0);
  }, [query]);

  const activeMatchEntry = matches.length > 0 ? matches[Math.min(activeMatch, matches.length - 1)] : null;

  const goToMatch = useCallback(
    (delta: number) => {
      if (matches.length === 0) return;
      setActiveMatch((current) => (current + delta + matches.length) % matches.length);
    },
    [matches.length],
  );

  useEffect(() => {
    if (!activeMatchEntry) return;
    const pageEl = pagesRef.current?.querySelector<HTMLElement>(
      `[data-page="${activeMatchEntry.page}"]`,
    );
    pageEl?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [activeMatchEntry?.page]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── аннотации ─────────────────────────────────────────────────────────
  const persist = useCallback(
    (next: PdfAnnotation[]) => {
      setAnnotations(next);
      setSaveState('saving');
      setSaveError(null);
      saveChain.current = saveChain.current
        .then(() => documents.saveAnnotations(path, next))
        .then(() => setSaveState('saved'))
        .catch((err: unknown) => {
          setSaveState('error');
          setSaveError(messageOf(err));
        });
    },
    [documents, path],
  );

  const addAnnotation = useCallback(
    (annotation: PdfAnnotation) => {
      persist([...annotations, annotation]);
    },
    [annotations, persist],
  );

  const removeAnnotation = useCallback(
    (id: string) => {
      persist(annotations.filter((item) => item.id !== id));
    },
    [annotations, persist],
  );

  const handleHighlight = useCallback(() => {
    if (!draft) return;
    addAnnotation({
      id: createId(),
      page: draft.page,
      kind: 'highlight',
      rects: draft.rects,
      color,
      text: draft.text,
      createdAt: new Date().toISOString(),
    });
    setDraft(null);
    window.getSelection()?.removeAllRanges();
  }, [addAnnotation, color, draft]);

  const handleComment = useCallback(() => {
    if (!draft) return;
    const text = commentText.trim();
    addAnnotation({
      id: createId(),
      page: draft.page,
      kind: 'comment',
      rects: draft.rects,
      color,
      text: text.length > 0 ? text : draft.text,
      createdAt: new Date().toISOString(),
    });
    setDraft(null);
    setCommentText('');
    setCommentOpen(false);
    window.getSelection()?.removeAllRanges();
  }, [addAnnotation, color, commentText, draft]);

  const handleSelection = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      setDraft(null);
      return;
    }

    const range = selection.getRangeAt(0);
    const startNode = range.startContainer;
    const startEl =
      startNode instanceof Element ? startNode : (startNode.parentElement as Element | null);
    const pageEl = startEl?.closest<HTMLElement>('[data-page]');
    if (!pageEl || !pagesRef.current?.contains(pageEl)) {
      setDraft(null);
      return;
    }

    const page = Number(pageEl.dataset.page);
    if (!Number.isFinite(page)) {
      setDraft(null);
      return;
    }

    const pageRect = pageEl.getBoundingClientRect();
    if (pageRect.width <= 0 || pageRect.height <= 0) {
      setDraft(null);
      return;
    }

    const rects: NonNullable<PdfAnnotation['rects']> = [];
    for (const clientRect of Array.from(range.getClientRects())) {
      if (clientRect.width < 1 || clientRect.height < 1) continue;
      const centerX = clientRect.left + clientRect.width / 2;
      if (centerX < pageRect.left || centerX > pageRect.right) continue;
      rects.push({
        x: clamp01((clientRect.left - pageRect.left) / pageRect.width),
        y: clamp01((clientRect.top - pageRect.top) / pageRect.height),
        w: clamp01(clientRect.width / pageRect.width),
        h: clamp01(clientRect.height / pageRect.height),
      });
    }

    if (rects.length === 0) {
      setDraft(null);
      return;
    }

    const text = selection.toString().replace(/\s+/g, ' ').trim().slice(0, MAX_SELECTION_TEXT);
    setDraft({ page, rects, text });
    setCommentOpen(false);
    setCommentText('');
  }, []);

  const highlightItems = useMemo(() => {
    const map = new Map<number, PdfAnnotation[]>();
    for (const annotation of annotations) {
      const list = map.get(annotation.page) ?? [];
      list.push(annotation);
      map.set(annotation.page, list);
    }
    return map;
  }, [annotations]);

  if (state === 'error') {
    return (
      <div className="vn-doc-message vn-doc-message-error">
        <strong>PDF не открылся</strong>
        <span>{error}</span>
      </div>
    );
  }

  return (
    <div className="vn-pdf">
      <div className="vn-doc-toolbar vn-pdf-toolbar">
        <div className="vn-doc-toolbar-group">
          <button type="button" className="vn-doc-button" onClick={() => setScale((s) => Math.max(0.4, round(s - 0.2)))}>
            −
          </button>
          <span className="vn-doc-zoom">{Math.round(scale * 100)}%</span>
          <button type="button" className="vn-doc-button" onClick={() => setScale((s) => Math.min(5, round(s + 0.2)))}>
            +
          </button>
        </div>

        <div className="vn-doc-toolbar-group vn-pdf-search">
          <input
            className="vn-doc-input"
            type="search"
            placeholder="Поиск по документу"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                goToMatch(event.shiftKey ? -1 : 1);
              }
            }}
          />
          <span className="vn-doc-hint">
            {query.trim().length < MIN_QUERY_LENGTH
              ? ''
              : matches.length === 0
                ? 'нет совпадений'
                : `${Math.min(activeMatch + 1, matches.length)} / ${matches.length}`}
          </span>
          <button type="button" className="vn-doc-button" disabled={matches.length === 0} onClick={() => goToMatch(-1)}>
            ↑
          </button>
          <button type="button" className="vn-doc-button" disabled={matches.length === 0} onClick={() => goToMatch(1)}>
            ↓
          </button>
        </div>

        <span className="vn-doc-hint">
          {saveState === 'saving'
            ? 'сохранение…'
            : saveState === 'saved'
              ? 'сохранено'
              : saveState === 'error'
                ? (saveError ?? 'ошибка сохранения')
                : ''}
        </span>
      </div>

      {draft && (
        <div className="vn-doc-toolbar vn-pdf-draft">
          <span className="vn-doc-hint">
            стр. {draft.page}: {draft.text.length > 0 ? `«${truncate(draft.text, 90)}»` : 'выделение'}
          </span>
          <div className="vn-pdf-colors">
            {HIGHLIGHT_COLORS.map((value) => (
              <button
                key={value}
                type="button"
                aria-label={`цвет ${value}`}
                className={`vn-pdf-color${value === color ? ' is-active' : ''}`}
                style={{ background: value }}
                onClick={() => setColor(value)}
              />
            ))}
          </div>
          <button type="button" className="vn-doc-button vn-doc-button-primary" onClick={handleHighlight}>
            Хайлайт
          </button>
          <button type="button" className="vn-doc-button" onClick={() => setCommentOpen((open) => !open)}>
            Комментарий
          </button>
          {commentOpen && (
            <>
              <input
                className="vn-doc-input vn-pdf-comment-input"
                placeholder="Текст комментария"
                value={commentText}
                onChange={(event) => setCommentText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') handleComment();
                }}
              />
              <button type="button" className="vn-doc-button" onClick={handleComment}>
                Добавить
              </button>
            </>
          )}
          <button type="button" className="vn-doc-button" onClick={() => setDraft(null)}>
            Отмена
          </button>
        </div>
      )}

      <div className="vn-pdf-body">
        <div className="vn-pdf-pages" ref={pagesRef} onMouseUp={handleSelection}>
          {doc ? (
            Array.from({ length: doc.numPages }, (_, index) => {
              const pageNumber = index + 1;
              return (
                <PdfPage
                  key={`${path}:${pageNumber}:${scale}`}
                  doc={doc}
                  pageNumber={pageNumber}
                  scale={scale}
                  annotations={highlightItems.get(pageNumber) ?? []}
                  query={query}
                  activeItem={
                    activeMatchEntry && activeMatchEntry.page === pageNumber
                      ? activeMatchEntry.item
                      : null
                  }
                />
              );
            })
          ) : (
            <div className="vn-doc-message">Загрузка PDF…</div>
          )}
        </div>

        <aside className="vn-pdf-sidebar">
          <div className="vn-pdf-sidebar-head">
            <strong>Аннотации</strong>
            <span className="vn-doc-hint">{annotations.length}</span>
          </div>
          {annotations.length === 0 ? (
            <p className="vn-doc-hint">
              Выделите текст на странице и нажмите «Хайлайт» или «Комментарий».
            </p>
          ) : (
            <ul className="vn-pdf-annotations-list">
              {[...annotations]
                .sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt))
                .map((annotation) => (
                  <li key={annotation.id} className="vn-pdf-annotation-item">
                    <button
                      type="button"
                      className="vn-pdf-annotation-jump"
                      onClick={() => {
                        pagesRef.current
                          ?.querySelector<HTMLElement>(`[data-page="${annotation.page}"]`)
                          ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                      }}
                    >
                      <span className="vn-doc-hint">стр. {annotation.page} · {annotation.kind}</span>
                      <span className="vn-pdf-annotation-text">
                        {annotation.text && annotation.text.length > 0 ? truncate(annotation.text, 120) : '·'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="vn-doc-button"
                      aria-label="Удалить аннотацию"
                      onClick={() => removeAnnotation(annotation.id)}
                    >
                      ×
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}

// ─────────────────────────────── page ───────────────────────────────

interface PdfPageProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  annotations: PdfAnnotation[];
  query: string;
  activeItem: number | null;
}

function PdfPage({
  doc,
  pageNumber,
  scale,
  annotations,
  query,
  activeItem,
}: PdfPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  // Text layer рисуется асинхронно после canvas: тик заставляет переприменить поиск.
  const [textTick, setTextTick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = textRef.current;
    if (!canvas || !container) return;

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;
    let textLayer: pdfjs.TextLayer | null = null;

    setPageError(null);

    (async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;

      const viewport = page.getViewport({ scale });
      const outputScale = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      setSize({ width: Math.floor(viewport.width), height: Math.floor(viewport.height) });

      const task = page.render({
        canvas,
        viewport,
        transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
      });
      renderTask = task;
      await task.promise;
      if (cancelled) return;

      container.replaceChildren();
      textLayer = new pdfjs.TextLayer({
        textContentSource: page.streamTextContent(),
        container,
        viewport,
      });
      await textLayer.render();
      if (!cancelled) setTextTick((tick) => tick + 1);
    })().catch((err: unknown) => {
      if (cancelled) return;
      if (err instanceof Error && err.name === 'RenderingCancelledException') return;
      setPageError(messageOf(err));
    });

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // страница уже отрисована
      }
      try {
        textLayer?.cancel();
      } catch {
        // text layer уже отменён
      }
    };
  }, [doc, pageNumber, scale]);

  // Подсветка совпадений поиска поверх text layer.
  useEffect(() => {
    const container = textRef.current;
    if (!container) return;

    const spans = Array.from(container.querySelectorAll<HTMLElement>('span'));
    const needle = query.trim().toLowerCase();

    spans.forEach((span, index) => {
      span.classList.remove('vn-pdf-hit', 'vn-pdf-hit-active');
      if (needle.length < MIN_QUERY_LENGTH) return;
      if (!(span.textContent ?? '').toLowerCase().includes(needle)) return;
      span.classList.add('vn-pdf-hit');
      if (activeItem === index) span.classList.add('vn-pdf-hit-active');
    });

    if (activeItem !== null) {
      const active = spans[activeItem];
      if (active?.classList.contains('vn-pdf-hit')) {
        active.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }, [query, activeItem, size, textTick]);

  return (
    <div
      className="vn-pdf-page"
      data-page={pageNumber}
      style={{ '--scale-factor': String(scale) } as CSSProperties}
    >
      <canvas ref={canvasRef} className="vn-pdf-canvas" />
      {size && (
        <div className="vn-pdf-annotations" aria-hidden="true">
          {annotations.flatMap((annotation) =>
            (annotation.rects ?? []).map((rect, index) => (
              <span
                key={`${annotation.id}:${index}`}
                className={`vn-pdf-annotation vn-pdf-annotation-${annotation.kind}`}
                title={annotation.text ?? ''}
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                  ...(annotation.kind === 'highlight' && annotation.color
                    ? { background: annotation.color }
                    : {}),
                }}
              />
            )),
          )}
        </div>
      )}
      <div className="textLayer" ref={textRef} />
      {pageError && <div className="vn-pdf-page-error">{pageError}</div>}
      <span className="vn-pdf-page-number">{pageNumber}</span>
    </div>
  );
}

// ─────────────────────────────── helpers ───────────────────────────────

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function truncate(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function createId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
