// Markdown indexing: frontmatter, headings, wikilinks/embeds, md links, inline tags.
// markdown-it supplies the block/inline structure; link and tag scanning walks source
// lines so every finding carries an exact 1-based line number.

import MarkdownIt from 'markdown-it';
import type { Heading, OutgoingLink } from './types';
import { basename, stripExtension } from './utils';

const md = new MarkdownIt({ html: true, linkify: false, typographer: false });

export interface ParsedMarkdown {
  frontmatter: Record<string, unknown>;
  body: string;
  bodyStartLine: number; // 0-based index of the first body line in the original file
  title: string;
  aliases: string[];
  tags: string[];
  headings: Heading[];
  links: OutgoingLink[];
}

const FRONTMATTER_DELIMITER = /^---[ \t]*$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const INLINE_CODE = /(`+)([\s\S]*?)\1/g;
const EMBED_WIKI = /!\[\[([^[\]\n]+)\]\]/g;
const WIKILINK = /\[\[([^[\]\n]+)\]\]/g;
const MD_IMAGE = /!\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
const MD_LINK = /\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
const BARE_URL = /(?:https?:\/\/|mailto:|tel:)[^\s<>()]+/gi;
const TAG = /(^|[\s([{'"«„,;:!?])#([\p{L}\p{N}_/-]*[\p{L}_-][\p{L}\p{N}_/-]*)/gu;

/** Split `---` frontmatter from the body. Minimal YAML: scalars, inline arrays, block lists. */
export function splitFrontmatter(text: string): {
  data: Record<string, unknown>;
  body: string;
  bodyStartLine: number;
} {
  const source = text.replace(/^\uFEFF/, '');
  const lines = source.split(/\r?\n/);
  if (lines.length === 0 || !FRONTMATTER_DELIMITER.test(lines[0])) {
    return { data: {}, body: source, bodyStartLine: 0 };
  }

  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (FRONTMATTER_DELIMITER.test(lines[i])) {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { data: {}, body: source, bodyStartLine: 0 };
  }

  const data: Record<string, unknown> = {};
  let currentKey: string | null = null;
  for (let i = 1; i < end; i += 1) {
    const raw = lines[i];
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;

    const blockItem = /^\s*-\s+(.*)$/.exec(raw);
    if (blockItem && currentKey) {
      const existing = data[currentKey];
      const list = Array.isArray(existing) ? existing : [];
      list.push(parseScalar(blockItem[1]));
      data[currentKey] = list;
      continue;
    }

    const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(raw);
    if (!kv) continue;
    const key = kv[1];
    const value = kv[2].trim();
    currentKey = key;
    data[key] = value === '' ? [] : parseScalar(value);
  }

  return {
    data,
    body: lines.slice(end + 1).join('\n'),
    bodyStartLine: end + 1,
  };
}

function parseScalar(input: string): unknown {
  const value = input.trim();
  if (value === '') return '';
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => parseScalar(item));
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : String(item)))
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

/** Replace inline code spans with spaces so their contents are never indexed. */
function maskInlineCode(line: string): string {
  return line.replace(INLINE_CODE, (match) => ' '.repeat(match.length));
}

function maskRanges(line: string, ranges: Array<[number, number]>): string {
  if (ranges.length === 0) return line;
  const chars = line.split('');
  for (const [start, end] of ranges) {
    for (let i = start; i < end && i < chars.length; i += 1) chars[i] = ' ';
  }
  return chars.join('');
}

function normalizeTagName(raw: string): string | null {
  const name = raw.replace(/^#/, '').replace(/\/+$/, '').trim();
  if (!name) return null;
  if (!/[\p{L}_-]/u.test(name)) return null; // numeric-only is not a tag
  return name;
}

/** Parse a note. Link targets are resolved later by the index (second pass). */
export function parseMarkdown(text: string, filePath: string): ParsedMarkdown {
  const { data, body, bodyStartLine } = splitFrontmatter(text);
  const lines = body.split(/\r?\n/);
  const headings: Heading[] = [];
  const links: OutgoingLink[] = [];
  const tags: string[] = [];
  const tagSeen = new Set<string>();

  const frontmatterTags = toStringList(data.tags ?? data.tag).flatMap((item) =>
    item
      .split(/\s+/)
      .map((part) => normalizeTagName(part))
      .filter((part): part is string => Boolean(part)),
  );
  for (const tag of frontmatterTags) {
    if (tagSeen.has(tag.toLowerCase())) continue;
    tagSeen.add(tag.toLowerCase());
    tags.push(tag);
  }

  const tokens = md.parse(body, {});
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type !== 'heading_open' || !token.map) continue;
    const inline = tokens[i + 1];
    const textContent = (inline?.children ?? [])
      .filter((child) => child.type === 'text' || child.type === 'code_inline')
      .map((child) => child.content)
      .join('');
    const level = Number(token.tag.replace('h', '')) || 1;
    headings.push({ level, text: textContent.trim(), line: token.map[0] + bodyStartLine + 1 });
  }

  let fence: { marker: string; length: number } | null = null;
  let inHtmlComment = false;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const absoluteLine = lineIndex + bodyStartLine + 1;

    if (fence) {
      const close = new RegExp(`^ {0,3}${fence.marker === '`' ? '`' : '~'}{${fence.length},}\\s*$`);
      if (close.test(line)) fence = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      fence = { marker: open[1][0], length: open[1].length };
      continue;
    }

    if (inHtmlComment) {
      if (line.includes('-->')) inHtmlComment = false;
      continue;
    }
    if (line.trimStart().startsWith('<!--')) {
      if (!line.includes('-->')) inHtmlComment = true;
      continue;
    }

    const masked = maskInlineCode(line);
    const ranges: Array<[number, number]> = [];
    const lineLinks: Array<{ column: number; link: OutgoingLink }> = [];

    for (const match of masked.matchAll(EMBED_WIKI)) {
      const start = match.index ?? 0;
      ranges.push([start, start + match[0].length]);
      lineLinks.push({
        column: start,
        link: { raw: match[1].trim(), target: null, kind: 'embed', line: absoluteLine },
      });
    }
    for (const match of masked.matchAll(WIKILINK)) {
      const start = match.index ?? 0;
      if (start > 0 && masked[start - 1] === '!') continue;
      ranges.push([start, start + match[0].length]);
      lineLinks.push({
        column: start,
        link: { raw: match[1].trim(), target: null, kind: 'wikilink', line: absoluteLine },
      });
    }
    for (const match of masked.matchAll(MD_IMAGE)) {
      const start = match.index ?? 0;
      ranges.push([start, start + match[0].length]);
      const target = stripAngleBrackets(match[2]);
      if (target) {
        lineLinks.push({
          column: start,
          link: { raw: target, target: null, kind: 'embed', line: absoluteLine },
        });
      }
    }
    for (const match of masked.matchAll(MD_LINK)) {
      const start = match.index ?? 0;
      if (start > 0 && masked[start - 1] === '!') continue;
      ranges.push([start, start + match[0].length]);
      const target = stripAngleBrackets(match[2]);
      if (target) {
        lineLinks.push({
          column: start,
          link: { raw: target, target: null, kind: 'mdlink', line: absoluteLine },
        });
      }
    }

    lineLinks.sort((a, b) => a.column - b.column);
    for (const item of lineLinks) links.push(item.link);

    const tagLine = maskRanges(masked, ranges).replace(BARE_URL, (match) => ' '.repeat(match.length));
    for (const match of tagLine.matchAll(TAG)) {
      const name = normalizeTagName(match[2]);
      if (!name || tagSeen.has(name.toLowerCase())) continue;
      tagSeen.add(name.toLowerCase());
      tags.push(name);
    }
  }

  const aliases = toStringList(data.aliases ?? data.alias).filter(
    (alias, index, list) => alias && list.indexOf(alias) === index,
  );

  const firstH1 = headings.find((heading) => heading.level === 1);
  const fmTitle = typeof data.title === 'string' ? data.title.trim() : '';
  const title = fmTitle || firstH1?.text || stripExtension(basename(filePath)) || filePath;

  return {
    frontmatter: data,
    body,
    bodyStartLine,
    title,
    aliases,
    tags,
    headings,
    links,
  };
}

function stripAngleBrackets(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) return trimmed.slice(1, -1).trim();
  return trimmed;
}
