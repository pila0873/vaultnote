// Мини-парсер Markdown для mock-ядра: frontmatter, заголовки, теги, ссылки.
// Повторяет контракт IndexService, но не претендует на полноту настоящего ядра.

import type { FileKind, Heading, NoteMeta, OutgoingLink } from '@vaultnote/core';

export function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? path : path.slice(idx + 1);
}

export function stripMdExt(name: string): string {
  return name.replace(/\.md$/i, '');
}

export function fileKind(path: string): FileKind {
  const ext = path.toLowerCase().split('.').pop() ?? '';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') return 'xlsx';
  if (ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(ext)) return 'image';
  return 'other';
}

interface Frontmatter {
  data: Record<string, unknown>;
  /** Сколько строк занимает блок frontmatter вместе с разделителями. */
  lineOffset: number;
}

function readFrontmatter(text: string): Frontmatter {
  if (!text.startsWith('---')) return { data: {}, lineOffset: 0 };
  const lines = text.split('\n');
  if (lines[0].trim() !== '---') return { data: {}, lineOffset: 0 };
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }
  if (end === -1) return { data: {}, lineOffset: 0 };

  const data: Record<string, unknown> = {};
  let currentKey: string | null = null;
  for (let i = 1; i < end; i += 1) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const listItem = /^\s*-\s+(.*)$/.exec(line);
    if (listItem && currentKey) {
      const prev = data[currentKey];
      const arr = Array.isArray(prev) ? prev : [];
      arr.push(unquote(listItem[1].trim()));
      data[currentKey] = arr;
      continue;
    }

    const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    currentKey = kv[1];
    const rawValue = kv[2].trim();
    if (!rawValue) {
      data[currentKey] = [];
      continue;
    }
    if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      data[currentKey] = rawValue
        .slice(1, -1)
        .split(',')
        .map((part) => unquote(part.trim()))
        .filter(Boolean);
    } else {
      data[currentKey] = unquote(rawValue);
    }
  }
  return { data, lineOffset: end + 1 };
}

function unquote(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string') {
    return value
      .split(/[,\s]+/)
      .map((v) => v.replace(/^#/, '').trim())
      .filter(Boolean);
  }
  return [];
}

const WIKILINK_RE = /(!?)\[\[([^\]\n]+)\]\]/g;
const MDLINK_RE = /\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const INLINE_TAG_RE = /(^|[\s(>])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;

export interface ParsedNote {
  meta: NoteMeta;
  text: string;
}

/**
 * Разбирает файл заметки. `target` у ссылок остаётся null — разрешение
 * делается вторым проходом по всему индексу.
 */
export function parseNote(path: string, text: string, mtime: number, size: number): ParsedNote {
  const normalized = text.replace(/\r\n?/g, '\n');
  const { data: frontmatter, lineOffset } = readFrontmatter(normalized);
  const lines = normalized.split('\n');

  const headings: Heading[] = [];
  const links: OutgoingLink[] = [];
  const tags = new Set<string>(toStringArray(frontmatter.tags).map((t) => t.replace(/^#/, '')));

  let inFence = false;
  let fenceMarker = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fence[1][0];
      } else if (fence[1][0] === fenceMarker) {
        inFence = false;
      }
      continue;
    }
    if (inFence) continue;

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      headings.push({ level: heading[1].length, text: heading[2].trim(), line: i });
    }

    // Инлайн-код не участвует в ссылках и тегах: маскируем его пробелами,
    // сохраняя длину строки.
    const masked = line.replace(/`[^`]*`/g, (chunk) => ' '.repeat(chunk.length));

    WIKILINK_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = WIKILINK_RE.exec(masked)) !== null) {
      const inner = match[2];
      const targetPart = inner.split('|')[0].split('#')[0].trim();
      if (!targetPart) continue;
      links.push({
        raw: inner,
        target: null,
        kind: match[1] === '!' ? 'embed' : 'wikilink',
        line: i,
      });
    }

    MDLINK_RE.lastIndex = 0;
    while ((match = MDLINK_RE.exec(masked)) !== null) {
      const href = match[2].trim();
      if (/^(https?:|mailto:|tel:|#)/i.test(href)) continue;
      links.push({ raw: href, target: null, kind: 'mdlink', line: i });
    }

    INLINE_TAG_RE.lastIndex = 0;
    while ((match = INLINE_TAG_RE.exec(masked)) !== null) {
      const tag = match[2].replace(/[.,;:!?]+$/, '');
      if (tag) tags.add(tag);
    }
  }

  const h1 = headings.find((h) => h.level === 1);
  const name = basename(path);

  const meta: NoteMeta = {
    path,
    title: h1 ? h1.text : stripMdExt(name),
    aliases: toStringArray(frontmatter.aliases),
    tags: [...tags],
    headings,
    links,
    frontmatter,
    mtime,
    size,
    kind: fileKind(path),
  };

  return { meta, text: normalized };
}

function stripMdExtFromRaw(raw: string): string {
  const clean = raw.split('|')[0].split('#')[0].trim();
  return stripMdExt(clean.replace(/^\.\//, ''));
}

function joinRelative(fromPath: string, target: string): string {
  const baseParts = fromPath.split('/').slice(0, -1);
  const targetParts = target.split('/');
  const stack = [...baseParts];
  for (const part of targetParts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

export interface LinkResolver {
  (raw: string, sourcePath: string, kind: OutgoingLink['kind']): string | null;
}

/** Разрешение ссылок: точный путь → имя файла → заголовок/алиас. */
export function makeResolver(notes: Map<string, NoteMeta>): LinkResolver {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string | null>();
  const byAlias = new Map<string, string>();

  for (const [path, meta] of notes) {
    byPath.set(path.toLowerCase(), path);
    byPath.set(stripMdExt(path).toLowerCase(), path);

    const name = stripMdExt(basename(path)).toLowerCase();
    byName.set(name, byName.has(name) ? null : path);

    byAlias.set(meta.title.toLowerCase(), path);
    for (const alias of meta.aliases) {
      const key = alias.toLowerCase();
      if (!byAlias.has(key)) byAlias.set(key, path);
    }
  }

  return (raw, sourcePath, kind) => {
    let candidate = stripMdExtFromRaw(raw);
    if (!candidate) return null;

    if (kind === 'mdlink' && (candidate.includes('/') || candidate.startsWith('.'))) {
      candidate = joinRelative(sourcePath, candidate);
    }
    const withExt = /\.md$/i.test(candidate) ? candidate : `${candidate}.md`;

    const direct = byPath.get(candidate.toLowerCase()) ?? byPath.get(withExt.toLowerCase());
    if (direct) return direct;

    const nameKey = stripMdExt(basename(candidate)).toLowerCase();
    const byNameHit = byName.get(nameKey);
    if (byNameHit) return byNameHit;

    return byAlias.get(candidate.toLowerCase()) ?? null;
  };
}

export function lineContext(text: string, line: number): string {
  const lineText = text.split('\n')[line] ?? '';
  const trimmed = lineText.trim();
  return trimmed.length <= 200 ? trimmed : `${trimmed.slice(0, 197)}…`;
}
