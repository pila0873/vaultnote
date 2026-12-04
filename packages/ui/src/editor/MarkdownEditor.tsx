import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Compartment, EditorSelection, EditorState, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { redo, undo } from '@codemirror/commands';
import { basicSetup } from 'codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import type { NoteMeta } from '@vaultnote/core';
import { useAppStore } from '../store/useAppStore';
import { markdownHighlights } from './highlight';
import { vaultnoteSyntax } from './syntax';

export interface MarkdownEditorProps {
  value: string;
  fontSize: number;
  onChange: (next: string) => void;
  onOpenLink: (target: string) => void;
  /** Пустое выделение / нет: нужно тулбару, чтобы гасить команды выделения. */
  onSelectionChange?: (empty: boolean) => void;
}

export interface SelectionRange {
  from: number;
  to: number;
}

/** Команды, которые дергает тулбар: все меняют документ через dispatch. */
export interface EditorHandle {
  focus(): void;
  undo(): void;
  redo(): void;
  wrapSelection(before: string, after: string): void;
  toggleLinePrefix(prefix: string): void;
  insertBlock(text: string): void;
  getSelection(): string;
  getSelectionRange(): SelectionRange;
  replaceSelection(text: string): void;
  clearFormatting(): void;
}

/**
 * contentAttributes вешает атрибуты на .cm-content — это и есть textbox.
 * Без aria-label axe ругается aria-input-field-name, а скринридер не знает,
 * что поле редактирует заметку. aria-multiline добавлен явно: contenteditable
 * с переносами строк иначе объявляется однострочным.
 */
const editorAttributes = EditorView.contentAttributes.of({
  'aria-label': 'Редактор заметки',
  'aria-multiline': 'true',
});

function fontTheme(size: number) {
  return EditorView.theme({
    '&': { fontSize: `${size}px` },
    '.cm-scroller': { fontFamily: 'var(--font-mono)' },
    '.cm-content': { padding: '18px 0 40vh' },
    '.cm-line': { padding: '0 22px' },
  });
}

const WIKILINK_OPEN_RE = /\[\[([^[\]]*)$/;

/**
 * Автодополнение вики-ссылок: набираешь `[[` — список заметок из индекса,
 * выбор вставляет `[[path]]`. Вне незакрытых `[[` источник молчит и обычный
 * набор не трогает.
 */
function createWikilinkSource(getNotes: () => NoteMeta[]) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const match = WIKILINK_OPEN_RE.exec(before);
    if (!match) return null;

    const fragment = match[1];
    const from = context.pos - fragment.length;
    const notes = getNotes();
    if (notes.length === 0) return null;

    // [[ уже закрыты closeBrackets — тогда скобки не дублируем.
    const closed = context.state.sliceDoc(context.pos, context.pos + 2) === ']]';

    const seen = new Set<string>();
    const options = [];
    for (const note of notes.slice(0, 400)) {
      if (seen.has(note.path)) continue;
      seen.add(note.path);
      options.push({
        label: note.title || note.path,
        detail: note.path,
        apply: (view: EditorView, _completion: unknown, applyFrom: number, applyTo: number) => {
          const insert = closed ? note.path : `${note.path}]]`;
          view.dispatch({
            changes: { from: applyFrom, to: applyTo, insert },
            selection: EditorSelection.cursor(applyFrom + insert.length),
          });
        },
      });
    }
    if (options.length === 0) return null;

    return { from, options, validFor: /^[^[\]]*$/ };
  };
}

const HEADING_RE = /^(#{1,6})\s+/;
const QUOTE_RE = /^(?:>\s?)+/;
const TASK_RE = /^[-*+]\s+\[[ xX]\]\s+/;
const BULLET_RE = /^[-*+]\s+/;
const NUMBER_RE = /^\d+\.\s+/;

/** Сколько символов в начале строки занимает маркер того же типа, что prefix. */
function leadingMarkerLength(text: string, prefix: string): number {
  if (/^#{1,6}\s$/.test(prefix)) {
    return HEADING_RE.exec(text)?.[0].length ?? 0;
  }
  if (/^\d+\.\s$/.test(prefix)) {
    const match = TASK_RE.exec(text) ?? BULLET_RE.exec(text) ?? NUMBER_RE.exec(text);
    return match?.[0].length ?? 0;
  }
  if (/^[-*+]\s\[[ xX]\]\s$/.test(prefix)) {
    const match = TASK_RE.exec(text) ?? BULLET_RE.exec(text) ?? NUMBER_RE.exec(text);
    return match?.[0].length ?? 0;
  }
  if (/^[-*+]\s$/.test(prefix)) {
    const match = TASK_RE.exec(text) ?? BULLET_RE.exec(text) ?? NUMBER_RE.exec(text);
    return match?.[0].length ?? 0;
  }
  if (prefix === '> ') {
    return QUOTE_RE.exec(text)?.[0].length ?? 0;
  }
  return text.startsWith(prefix) ? prefix.length : 0;
}

function lineHasPrefix(text: string, prefix: string): boolean {
  if (/^#{1,6}\s$/.test(prefix)) {
    const match = HEADING_RE.exec(text);
    return match !== null && match[1].length === prefix.trim().length;
  }
  if (/^\d+\.\s$/.test(prefix)) return NUMBER_RE.test(text);
  if (/^[-*+]\s\[[ xX]\]\s$/.test(prefix)) return TASK_RE.test(text);
  if (/^[-*+]\s$/.test(prefix)) return BULLET_RE.test(text) && !TASK_RE.test(text);
  if (prefix === '> ') return QUOTE_RE.test(text);
  return text.startsWith(prefix);
}

function stripFormatting(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__)(.*?)\1/g, '$2')
        .replace(/~~(.*?)~~/g, '$1')
        .replace(/==(.*?)==/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/(\*|_)(.*?)\1/g, '$2'),
    )
    .join('\n');
}

function toggleLinePrefix(view: EditorView, prefix: string): void {
  const state = view.state;
  const selection = state.selection.main;
  const firstLine = state.doc.lineAt(selection.from);
  const lastPos =
    selection.to > selection.from && state.doc.lineAt(selection.to).from === selection.to
      ? selection.to - 1
      : selection.to;
  const lastLine = state.doc.lineAt(lastPos);

  const lines = [];
  for (let number = firstLine.number; number <= lastLine.number; number += 1) {
    lines.push(state.doc.line(number));
  }
  if (lines.length === 0) return;

  const allHave = lines.every((line) => lineHasPrefix(line.text, prefix));
  const ordered = /^\d+\.\s$/.test(prefix);

  const changes = lines.map((line, index) => {
    const removed = leadingMarkerLength(line.text, prefix);
    const insert = allHave ? '' : ordered ? `${index + 1}. ` : prefix;
    return { from: line.from, to: line.from + removed, insert };
  });

  // Пустой курсор держим после вставленного маркера, иначе набор уходит
  // перед "- [ ] " и строка ломается.
  const firstChange = changes[0];
  const delta = firstChange.insert.length - (firstChange.to - firstChange.from);
  const head = lines[0].from;

  view.dispatch({
    changes,
    selection: selection.empty
      ? EditorSelection.cursor(Math.max(head, selection.from + delta))
      : undefined,
    scrollIntoView: true,
  });
  view.focus();
}

function insertBlock(view: EditorView, text: string): void {
  const state = view.state;
  const selection = state.selection.main;
  const doc = state.doc;
  const prevChar = selection.from > 0 ? doc.sliceString(selection.from - 1, selection.from) : '\n';
  const nextChar = selection.to < doc.length ? doc.sliceString(selection.to, selection.to + 1) : '\n';
  const lead = prevChar === '\n' ? '' : '\n\n';
  const trail = nextChar === '\n' ? '' : '\n';
  const insert = `${lead}${text}${trail}`;
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert },
    selection: EditorSelection.cursor(selection.from + lead.length + text.length),
    scrollIntoView: true,
  });
  view.focus();
}

/**
 * Вставка фото из буфера и перетаскиванием: файл уходит в attachments/,
 * в текст попадает относительная ссылка. Асинхронно, поэтому курсор
 * фиксируется на момент начала импорта.
 */
async function importImageFiles(view: EditorView, files: File[]): Promise<void> {
  for (const file of files) {
    const path = await useAppStore.getState().importPhoto(file);
    if (!path) continue;
    const alt = file.name.replace(/\.[^.]+$/, '') || 'фото';
    const insert = `![${alt}](${path})`;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert },
      selection: EditorSelection.cursor(from + insert.length),
      scrollIntoView: true,
    });
  }
}

function imageFilesOf(list: FileList | null | undefined): File[] {
  if (!list) return [];
  return Array.from(list).filter((file) => file.type.startsWith('image/'));
}

const imageDropHandler = EditorView.domEventHandlers({
  paste(event, view) {
    const images = imageFilesOf(event.clipboardData?.files);
    if (images.length === 0) return false;
    event.preventDefault();
    void importImageFiles(view, images);
    return true;
  },
  drop(event, view) {
    const images = imageFilesOf(event.dataTransfer?.files);
    if (images.length === 0) return false;
    event.preventDefault();
    void importImageFiles(view, images);
    return true;
  },
});

export const MarkdownEditor = forwardRef<EditorHandle, MarkdownEditorProps>(function MarkdownEditor(
  { value, fontSize, onChange, onOpenLink, onSelectionChange },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartment = useRef(new Compartment());
  const applyingExternal = useRef(false);

  // Индекс заметок читаем по требованию: список не копируется в состояние
  // редактора, поэтому новые заметки видны без пересоздания вью.
  const core = useAppStore((s) => s.core);
  const coreRef = useRef(core);
  coreRef.current = core;
  const getNotes = useRef<() => NoteMeta[]>(() => []);
  getNotes.current = () => {
    const active = coreRef.current;
    if (!active) return [];
    try {
      return active.index.getAllNotes();
    } catch {
      return [];
    }
  };
  const wikilinkSource = useMemo(
    () => createWikilinkSource(() => getNotes.current()),
    [],
  );

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onOpenRef = useRef(onOpenLink);
  onOpenRef.current = onOpenLink;
  const onSelectionRef = useRef(onSelectionChange);
  onSelectionRef.current = onSelectionChange;

  const initialValue = useRef(value);
  const initialFontSize = useRef(fontSize);

  useImperativeHandle(
    ref,
    (): EditorHandle => ({
      focus() {
        viewRef.current?.focus();
      },
      undo() {
        const view = viewRef.current;
        if (!view) return;
        undo(view);
        view.focus();
      },
      redo() {
        const view = viewRef.current;
        if (!view) return;
        redo(view);
        view.focus();
      },
      wrapSelection(before, after) {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        const selected = view.state.sliceDoc(from, to);
        const insert = `${before}${selected}${after}`;
        view.dispatch({
          changes: { from, to, insert },
          selection: selected
            ? EditorSelection.range(from + before.length, from + before.length + selected.length)
            : EditorSelection.cursor(from + before.length),
          scrollIntoView: true,
        });
        view.focus();
      },
      toggleLinePrefix(prefix) {
        const view = viewRef.current;
        if (!view) return;
        toggleLinePrefix(view, prefix);
      },
      insertBlock(text) {
        const view = viewRef.current;
        if (!view) return;
        insertBlock(view, text);
      },
      getSelection() {
        const view = viewRef.current;
        if (!view) return '';
        const { from, to } = view.state.selection.main;
        return view.state.sliceDoc(from, to);
      },
      getSelectionRange() {
        const view = viewRef.current;
        if (!view) return { from: 0, to: 0 };
        const { from, to } = view.state.selection.main;
        return { from, to };
      },
      replaceSelection(text) {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: text },
          selection: EditorSelection.cursor(from + text.length),
          scrollIntoView: true,
        });
        view.focus();
      },
      clearFormatting() {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        if (from === to) {
          const line = view.state.doc.lineAt(from);
          const cleaned = stripFormatting(line.text);
          view.dispatch({
            changes: { from: line.from, to: line.to, insert: cleaned },
            selection: EditorSelection.cursor(line.from + cleaned.length),
            scrollIntoView: true,
          });
        } else {
          const cleaned = stripFormatting(view.state.sliceDoc(from, to));
          view.dispatch({
            changes: { from, to, insert: cleaned },
            selection: EditorSelection.cursor(from + cleaned.length),
            scrollIntoView: true,
          });
        }
        view.focus();
      },
    }),
    [],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: initialValue.current,
        extensions: [
          basicSetup,
          markdown(),
          editorAttributes,
          vaultnoteSyntax,
          EditorView.lineWrapping,
          imageDropHandler,
          themeCompartment.current.of(fontTheme(initialFontSize.current)),
          autocompletion({ override: [wikilinkSource], icons: false }),
          markdownHighlights((target) => onOpenRef.current(target)),
          EditorView.updateListener.of((update) => {
            if (update.selectionSet) {
              onSelectionRef.current?.(update.state.selection.main.empty);
            }
            if (!update.docChanged || applyingExternal.current) return;
            onChangeRef.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    // .cm-scroller — единственный реальный скролл-контейнер, но CodeMirror не
    // ставит его в Tab-порядок. Без tabIndex=0 ловим
    // scrollable-region-focusable и клавиатура не может прокрутить текст.
    view.scrollDOM.tabIndex = 0;
    onSelectionRef.current?.(view.state.selection.main.empty);

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Внешнее изменение буфера (переключение вкладки, загрузка с диска).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;

    applyingExternal.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
      selection: { anchor: Math.min(view.state.selection.main.anchor, value.length) },
      // Загрузка/переключение заметки не должна попадать в undo: иначе
      // Ctrl+Z откатывает не правку, а весь только что открытый файл.
      annotations: Transaction.addToHistory.of(false),
    });
    applyingExternal.current = false;
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompartment.current.reconfigure(fontTheme(fontSize)),
    });
  }, [fontSize]);

  return <div className="editor-host" ref={hostRef} />;
});
