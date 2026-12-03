// Подсветка [[wikilink]] и #tag в редакторе. Декорации пересобираются на
// изменение документа и на смену видимой области.

import { RangeSetBuilder, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';

const wikiMark = Decoration.mark({ class: 'cm-wikilink' });
const tagMark = Decoration.mark({ class: 'cm-tag' });

const WIKILINK_RE = /\[\[[^\]\n]{1,200}\]\]/g;
const TAG_RE = /(^|[\s(>])#[\p{L}\p{N}_][\p{L}\p{N}_/-]*/gu;

interface Range {
  from: number;
  to: number;
  deco: Decoration;
}

function collect(view: EditorView): DecorationSet {
  const ranges: Range[] = [];

  for (const { from, to } of view.visibleRanges) {
    const text = view.state.doc.sliceString(from, to);

    WIKILINK_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = WIKILINK_RE.exec(text)) !== null) {
      ranges.push({
        from: from + match.index,
        to: from + match.index + match[0].length,
        deco: wikiMark,
      });
    }

    TAG_RE.lastIndex = 0;
    while ((match = TAG_RE.exec(text)) !== null) {
      const hashIndex = match.index + match[1].length;
      ranges.push({
        from: from + hashIndex,
        to: from + hashIndex + match[0].length - match[1].length,
        deco: tagMark,
      });
    }
  }

  ranges.sort((a, b) => a.from - b.from || a.to - b.to);

  const builder = new RangeSetBuilder<Decoration>();
  let lastTo = -1;
  for (const range of ranges) {
    if (range.from < lastTo) continue;
    builder.add(range.from, range.to, range.deco);
    lastTo = range.to;
  }
  return builder.finish();
}

const highlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = collect(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = collect(update.view);
      }
    }
  },
  {
    decorations: (value) => value.decorations,
  },
);

function wikiTargetAt(view: EditorView, pos: number): string | null {
  const line = view.state.doc.lineAt(pos);
  const text = line.text;
  const re = /\[\[([^\]\n]+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (pos >= start && pos <= end) {
      return match[1].split('|')[0].split('#')[0].trim() || null;
    }
  }
  return null;
}

/** Ctrl/Cmd+клик по [[ссылке]] открывает заметку. */
export function markdownHighlights(onOpenLink?: (target: string) => void): Extension {
  const clickHandler = EditorView.domEventHandlers({
    mousedown(event, view) {
      if (!onOpenLink) return false;
      if (!(event.metaKey || event.ctrlKey)) return false;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos == null) return false;
      const target = wikiTargetAt(view, pos);
      if (!target) return false;
      event.preventDefault();
      onOpenLink(target);
      return true;
    },
  });

  return [highlightPlugin, clickHandler];
}
