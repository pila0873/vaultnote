// Цвета синтаксиса под тему: значения берутся из CSS-переменных, поэтому
// переключение темы не требует пересборки редактора.

import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

export const vaultnoteSyntax = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.heading, color: 'var(--syntax-heading)', fontWeight: '650' },
    { tag: t.strong, fontWeight: '700' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.link, color: 'var(--syntax-link)' },
    { tag: t.url, color: 'var(--syntax-link)' },
    {
      tag: t.monospace,
      color: 'var(--syntax-code)',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.94em',
    },
    { tag: t.processingInstruction, color: 'var(--syntax-marker)' },
    { tag: t.meta, color: 'var(--syntax-meta)' },
    { tag: t.quote, color: 'var(--syntax-quote)', fontStyle: 'italic' },
    { tag: t.comment, color: 'var(--syntax-meta)', fontStyle: 'italic' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
  ]),
);
