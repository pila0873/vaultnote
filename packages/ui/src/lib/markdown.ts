// markdown-it с поддержкой [[wikilink]], ==highlight==, списков задач и
// callout-блоков. HTML-инъекции запрещены, внешние ссылки открываются в новой
// вкладке.

import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
  breaks: false,
});

const CALLOUT_LABELS: Record<string, string> = {
  note: 'Заметка',
  tip: 'Совет',
  info: 'Инфо',
  warning: 'Внимание',
  caution: 'Осторожно',
  danger: 'Опасность',
  important: 'Важно',
};

md.inline.ruler.before('link', 'wikilink', (state: any, silent: boolean) => {
  const src: string = state.src;
  const pos: number = state.pos;
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;

  const end = src.indexOf(']]', pos + 2);
  if (end === -1) return false;

  const raw = src.slice(pos + 2, end);
  if (!raw || raw.includes('\n') || raw.includes('[[')) return false;

  const [targetPart, alias] = raw.split('|');
  const target = targetPart.split('#')[0].trim();
  if (!target) return false;

  if (!silent) {
    const token = state.push('wikilink', '', 0);
    token.content = (alias ?? targetPart).trim() || target;
    token.meta = { target };
  }
  state.pos = end + 2;
  return true;
});

// ==текст== -> <mark>. Содержимое парсится как inline, поэтому **жирный**
// внутри подсветки продолжает работать.
md.inline.ruler.before('emphasis', 'highlight', (state: any, silent: boolean) => {
  const start: number = state.pos;
  const src: string = state.src;
  if (src.charCodeAt(start) !== 0x3d || src.charCodeAt(start + 1) !== 0x3d) return false;

  const end = src.indexOf('==', start + 2);
  if (end === -1 || end === start + 2) return false;

  const content = src.slice(start + 2, end);
  if (!content.trim() || content.includes('\n')) return false;

  if (!silent) {
    const open = state.push('mark_open', 'mark', 1);
    open.markup = '==';
    state.md.inline.parse(content, state.md, state.env, state.tokens);
    const close = state.push('mark_close', 'mark', -1);
    close.markup = '==';
  }
  state.pos = end + 2;
  return true;
});

md.renderer.rules.wikilink = (tokens, idx) => {
  const token = tokens[idx];
  const meta = (token.meta ?? {}) as { target?: string };
  const target = meta.target ?? '';
  const label = String(token.content || target);
  const safeTarget = md.utils.escapeHtml(target);
  return `<a class="wikilink" href="#${safeTarget}" data-wikilink="${safeTarget}">${md.utils.escapeHtml(
    label,
  )}</a>`;
};

md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
  const token = tokens[idx];
  const href = token.attrGet('href') ?? '';
  if (/^https?:/i.test(String(href))) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  }
  return self.renderToken(tokens, idx, options);
};

// - [ ] / - [x] -> отключённый чекбокс в превью. Исходник не меняется.
md.core.ruler.after('inline', 'task-checkboxes', (state: any) => {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type !== 'inline' || i < 2) continue;

    const paragraph = tokens[i - 1];
    const item = tokens[i - 2];
    if (paragraph.type !== 'paragraph_open' || item.type !== 'list_item_open') continue;

    const match = /^\[([ xX])\]\s+/.exec(token.content);
    if (!match) continue;

    const checked = match[1].toLowerCase() === 'x';
    token.content = token.content.slice(match[0].length);
    const first = token.children?.[0];
    if (first && first.type === 'text') first.content = first.content.slice(match[0].length);

    const checkbox = new state.Token('html_inline', '', 0);
    checkbox.content = `<input type="checkbox" disabled${
      checked ? ' checked' : ''
    } aria-label="${checked ? 'Выполнено' : 'Не выполнено'}"> `;
    token.children = [checkbox, ...(token.children ?? [])];

    item.attrJoin('class', 'task-list-item');
    for (let j = i - 3; j >= 0; j -= 1) {
      const parent = tokens[j];
      if (parent.type === 'bullet_list_open' || parent.type === 'ordered_list_open') {
        const existing = parent.attrGet('class');
        if (!existing || !existing.split(/\s+/).includes('task-list')) {
          parent.attrJoin('class', 'task-list');
        }
        break;
      }
      if (parent.type === 'bullet_list_close' || parent.type === 'ordered_list_close') break;
    }
  }
});

// > [!note] -> <div class="callout callout-note"> с заголовком.
md.core.ruler.after('inline', 'callouts', (state: any) => {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].type !== 'blockquote_open') continue;

    let depth = 0;
    let close = -1;
    for (let j = i; j < tokens.length; j += 1) {
      if (tokens[j].type === 'blockquote_open') depth += 1;
      else if (tokens[j].type === 'blockquote_close') {
        depth -= 1;
        if (depth === 0) {
          close = j;
          break;
        }
      }
    }
    if (close === -1) continue;

    const paragraph = tokens[i + 1];
    const inline = tokens[i + 2];
    if (paragraph?.type !== 'paragraph_open' || inline?.type !== 'inline') continue;

    const match = /^\[!([A-Za-z][\w-]*)\][+-]?\s*/.exec(inline.content);
    if (!match) continue;

    const type = match[1].toLowerCase();
    const label =
      CALLOUT_LABELS[type] ?? `${match[1].charAt(0).toUpperCase()}${match[1].slice(1).toLowerCase()}`;
    const rest = inline.content.slice(match[0].length);

    const open = tokens[i];
    open.type = 'callout_open';
    open.tag = 'div';
    open.meta = { type };

    const closeToken = tokens[close];
    closeToken.type = 'callout_close';
    closeToken.tag = 'div';

    const title = new state.Token('callout_title', '', 0);
    title.meta = { label };

    if (rest.trim()) {
      inline.content = rest;
      const children: unknown[] = [];
      state.md.inline.parse(rest, state.md, state.env, children);
      inline.children = children;
      tokens.splice(i + 1, 0, title);
    } else {
      tokens.splice(i + 1, 3, title);
    }
  }
});

md.renderer.rules.callout_open = (tokens, idx) => {
  const type = String((tokens[idx].meta as { type?: string } | null)?.type ?? 'note');
  return `<div class="callout callout-${md.utils.escapeHtml(type)}">`;
};

md.renderer.rules.callout_title = (tokens, idx) => {
  const label = String((tokens[idx].meta as { label?: string } | null)?.label ?? '');
  return `<p class="callout-title">${md.utils.escapeHtml(label)}</p>`;
};

md.renderer.rules.callout_close = () => '</div>';

export function renderMarkdown(text: string): string {
  return md.render(text);
}

/** Первые заголовки заметки - для оглавления в правой панели. */
export function extractHeadings(text: string): { level: number; text: string }[] {
  const out: { level: number; text: string }[] = [];
  let inFence = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) out.push({ level: match[1].length, text: match[2].trim() });
  }
  return out;
}
