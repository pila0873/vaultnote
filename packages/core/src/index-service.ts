// IndexService: metadata for every file, link resolution in a second pass,
// backlinks, unlinked mentions, tags and broken links.

import { parseMarkdown } from './markdown';
import { VaultError } from './types';
import type {
  EventBus,
  FileKind,
  IndexService,
  LinkRef,
  NoteMeta,
  OutgoingLink,
  StorageAdapter,
  TagInfo,
} from './types';
import {
  basename,
  dirname,
  extname,
  isIgnoredPath,
  makeContext,
  normalizeVaultPath,
  stripExtension,
} from './utils';

interface IndexedFile {
  meta: NoteMeta;
  raw: string;
  body: string;
  bodyStartLine: number;
  lines: string[];
}

interface Lookup {
  byPath: Map<string, string>;
  byPathNoExt: Map<string, string[]>;
  byName: Map<string, string[]>;
  byAlias: Map<string, string[]>;
  paths: string[];
}

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.bmp',
  '.avif',
  '.ico',
]);

export function fileKindOf(path: string): FileKind {
  const ext = extname(path);
  if (ext === '.md' || ext === '.markdown') return 'md';
  if (ext === '.docx') return 'docx';
  if (ext === '.xlsx' || ext === '.xls') return 'xlsx';
  if (ext === '.pdf') return 'pdf';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  return 'other';
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

export class IndexServiceImpl implements IndexService {
  private files = new Map<string, IndexedFile>();
  private backlinks = new Map<string, LinkRef[]>();
  private mentions = new Map<string, LinkRef[]>();
  private broken: OutgoingLink[] = [];
  private lookup: Lookup = {
    byPath: new Map(),
    byPathNoExt: new Map(),
    byName: new Map(),
    byAlias: new Map(),
    paths: [],
  };

  constructor(
    private readonly storage: StorageAdapter,
    private readonly events: EventBus,
  ) {}

  async rebuild(): Promise<void> {
    this.files.clear();
    this.backlinks.clear();
    this.mentions.clear();
    this.broken = [];

    for (const path of await this.walk('')) {
      await this.indexFile(path);
    }
    this.resolveAll();
    this.events.emit('index:updated', { path: '' });
  }

  async updateFile(path: string): Promise<void> {
    const normalized = normalizeVaultPath(path);
    if (isIgnoredPath(normalized)) return;
    await this.indexFile(normalized);
    this.resolveAll();
    this.events.emit('index:updated', { path: normalized });
  }

  async removeFile(path: string): Promise<void> {
    const normalized = normalizeVaultPath(path);
    if (this.files.delete(normalized)) {
      this.resolveAll();
      this.events.emit('index:updated', { path: normalized });
    }
  }

  getNote(path: string): NoteMeta | null {
    const canonical = this.canonicalPath(path);
    return canonical ? (this.files.get(canonical)?.meta ?? null) : null;
  }

  getAllNotes(): NoteMeta[] {
    return [...this.files.values()].map((file) => file.meta);
  }

  getBacklinks(path: string): LinkRef[] {
    const canonical = this.canonicalPath(path);
    if (!canonical) return [];
    return [...(this.backlinks.get(canonical) ?? [])];
  }

  getUnlinkedMentions(path: string): LinkRef[] {
    const canonical = this.canonicalPath(path);
    if (!canonical) return [];
    return [...(this.mentions.get(canonical) ?? [])];
  }

  getTags(): TagInfo[] {
    const counts = new Map<string, TagInfo>();
    for (const file of this.files.values()) {
      if (file.meta.kind !== 'md') continue;
      for (const tag of file.meta.tags) {
        const key = tag.toLowerCase();
        const existing = counts.get(key);
        if (existing) existing.count += 1;
        else counts.set(key, { name: tag, count: 1 });
      }
    }
    return [...counts.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
  }

  getNotesByTag(tag: string): string[] {
    const needle = tag.replace(/^#/, '').trim().toLowerCase();
    if (!needle) return [];
    const result: string[] = [];
    for (const [path, file] of this.files) {
      if (file.meta.kind !== 'md') continue;
      const hit = file.meta.tags.some((candidate) => {
        const value = candidate.toLowerCase();
        return value === needle || value.startsWith(`${needle}/`);
      });
      if (hit) result.push(path);
    }
    return result.sort();
  }

  getBrokenLinks(): OutgoingLink[] {
    return [...this.broken];
  }

  // ────────────────────────── internal accessors ──────────────────────────

  /** Raw file contents, used by SearchService (not part of the public contract). */
  contentOf(path: string): string | null {
    const canonical = this.canonicalPath(path);
    if (!canonical) return null;
    return this.files.get(canonical)?.raw ?? null;
  }

  /** Body without frontmatter, used by SearchService for snippets. */
  bodyOf(path: string): string | null {
    const canonical = this.canonicalPath(path);
    if (!canonical) return null;
    return this.files.get(canonical)?.body ?? null;
  }

  // ───────────────────────────── indexing ────────────────────────────────

  private async walk(dir: string): Promise<string[]> {
    let entries;
    try {
      entries = await this.storage.list(dir);
    } catch (error) {
      if (error instanceof VaultError && error.code === 'NOT_FOUND') return [];
      throw error;
    }
    const result: string[] = [];
    for (const entry of entries) {
      if (isIgnoredPath(entry.path)) continue;
      if (entry.isDir) result.push(...(await this.walk(entry.path)));
      else result.push(entry.path);
    }
    return result;
  }

  private async indexFile(path: string): Promise<void> {
    const stat = await this.storage.stat(path);
    if (!stat || stat.isDir) {
      this.files.delete(path);
      return;
    }
    const kind = fileKindOf(path);
    if (kind !== 'md') {
      this.files.set(path, {
        meta: {
          path,
          title: stripExtension(basename(path)),
          aliases: [],
          tags: [],
          headings: [],
          links: [],
          frontmatter: {},
          mtime: stat.mtime,
          size: stat.size,
          kind,
        },
        raw: '',
        body: '',
        bodyStartLine: 0,
        lines: [],
      });
      return;
    }

    const raw = await this.storage.readText(path);
    const parsed = parseMarkdown(raw, path);
    // Зашифрованное тело не индексируем: иначе поиск и unlinked mentions
    // увидят base64-мусор, а не текст.
    const encrypted =
      parsed.frontmatter['vaultnote-encrypted'] === 1 ||
      parsed.frontmatter['vaultnote-encrypted'] === '1' ||
      parsed.frontmatter['vaultnote-encrypted'] === true;
    this.files.set(path, {
      meta: {
        path,
        title: parsed.title,
        aliases: parsed.aliases,
        tags: parsed.tags,
        headings: parsed.headings,
        links: parsed.links,
        frontmatter: parsed.frontmatter,
        mtime: stat.mtime,
        size: stat.size,
        kind,
      },
      raw,
      body: encrypted ? '' : parsed.body,
      bodyStartLine: encrypted ? 0 : parsed.bodyStartLine,
      lines: encrypted ? [] : raw.split(/\r?\n/),
    });
  }

  private canonicalPath(path: string): string | null {
    if (!path) return null;
    let normalized: string;
    try {
      normalized = normalizeVaultPath(path);
    } catch {
      return null;
    }
    const lower = normalized.toLowerCase();
    return this.lookup.byPath.get(lower) ?? null;
  }

  // ─────────────────────────── link resolution ───────────────────────────

  private resolveAll(): void {
    this.lookup = this.buildLookup();

    for (const [path, file] of this.files) {
      file.meta.links = file.meta.links.map((link) => ({
        ...link,
        target: this.resolveLink(link, path),
      }));
    }

    this.backlinks.clear();
    this.mentions.clear();
    this.broken = [];
    const linkedTargetsByLine = new Map<string, Map<number, Set<string>>>();

    for (const [path, file] of this.files) {
      const perLine = new Map<number, Set<string>>();
      for (const link of file.meta.links) {
        if (!link.target) {
          this.broken.push(link);
          continue;
        }
        if (link.target === path) continue;
        let set = perLine.get(link.line);
        if (!set) {
          set = new Set();
          perLine.set(link.line, set);
        }
        set.add(link.target);

        const sourceLine = file.lines[link.line - 1] ?? '';
        const focus = Math.max(0, sourceLine.indexOf(link.raw));
        this.pushRef(this.backlinks, link.target, {
          source: path,
          line: link.line,
          context: makeContext(sourceLine, focus),
        });
      }
      linkedTargetsByLine.set(path, perLine);
    }

    for (const [targetPath, targetFile] of this.files) {
      if (targetFile.meta.kind !== 'md') continue;
      const keys = [targetFile.meta.title, ...targetFile.meta.aliases]
        .map((key) => key.trim().toLowerCase())
        .filter((key, index, list) => key.length >= 2 && list.indexOf(key) === index);
      if (keys.length === 0) continue;

      for (const [sourcePath, sourceFile] of this.files) {
        if (sourcePath === targetPath || sourceFile.meta.kind !== 'md') continue;
        const linkedOnLine = linkedTargetsByLine.get(sourcePath);
        const bodyLines = sourceFile.body.split(/\r?\n/);
        for (let i = 0; i < bodyLines.length; i += 1) {
          const absoluteLine = i + sourceFile.bodyStartLine + 1;
          if (linkedOnLine?.get(absoluteLine)?.has(targetPath)) continue;
          const lowerLine = bodyLines[i].toLowerCase();
          let position = -1;
          for (const key of keys) {
            let at = lowerLine.indexOf(key);
            while (at !== -1) {
              const before = at > 0 ? lowerLine[at - 1] : '';
              const after = lowerLine[at + key.length] ?? '';
              const bounded =
                !(before && WORD_CHAR.test(before)) && !(after && WORD_CHAR.test(after));
              if (bounded) {
                position = at;
                break;
              }
              at = lowerLine.indexOf(key, at + 1);
            }
            if (position !== -1) break;
          }
          if (position === -1) continue;
          this.pushRef(this.mentions, targetPath, {
            source: sourcePath,
            line: absoluteLine,
            context: makeContext(bodyLines[i], position),
          });
        }
      }
    }
  }

  private buildLookup(): Lookup {
    const lookup: Lookup = {
      byPath: new Map(),
      byPathNoExt: new Map(),
      byName: new Map(),
      byAlias: new Map(),
      paths: [],
    };
    const add = (map: Map<string, string[]>, key: string, value: string) => {
      const list = map.get(key);
      if (list) {
        if (!list.includes(value)) list.push(value);
      } else {
        map.set(key, [value]);
      }
    };

    for (const [path, file] of this.files) {
      lookup.paths.push(path);
      lookup.byPath.set(path.toLowerCase(), path);
      add(lookup.byPathNoExt, stripExtension(path).toLowerCase(), path);
      add(lookup.byName, stripExtension(basename(path)).toLowerCase(), path);
      for (const alias of file.meta.aliases) {
        add(lookup.byAlias, alias.toLowerCase(), path);
      }
    }
    return lookup;
  }

  private resolveLink(link: OutgoingLink, sourcePath: string): string | null {
    return link.kind === 'mdlink'
      ? this.resolveMarkdownLink(link.raw, sourcePath)
      : this.resolveWikiLink(link.raw, sourcePath);
  }

  private resolveWikiLink(raw: string, sourcePath: string): string | null {
    let key = raw.split('|')[0].trim();
    const blockIndex = key.indexOf('^');
    if (blockIndex > 0) key = key.slice(0, blockIndex).trim();

    const hashIndex = key.indexOf('#');
    if (hashIndex !== -1) {
      const before = key.slice(0, hashIndex).trim();
      if (!before) return sourcePath; // [[#Heading]] points at the current note
      key = before;
    }

    key = decodeSafe(key).replace(/\\/g, '/').trim();
    key = key.replace(/^\.\//, '').replace(/^\/+/, '');
    if (!key) return sourcePath;
    if (/^[a-z][a-z0-9+.-]*:/i.test(key)) return null;
    return this.findByKey(key, sourcePath);
  }

  private resolveMarkdownLink(raw: string, sourcePath: string): string | null {
    let target = raw.trim();
    if (!target) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) return null;
    const hashIndex = target.indexOf('#');
    if (hashIndex !== -1) target = target.slice(0, hashIndex);
    const queryIndex = target.indexOf('?');
    if (queryIndex !== -1) target = target.slice(0, queryIndex);
    target = decodeSafe(target).replace(/\\/g, '/').trim();
    if (!target) return sourcePath;

    if (target.startsWith('/')) {
      return this.findByKey(target.replace(/^\/+/, ''), sourcePath);
    }

    const relative = resolveRelative(dirname(sourcePath), target);
    if (relative) {
      const hit = this.findByKey(relative, sourcePath);
      if (hit) return hit;
    }
    return this.findByKey(target, sourcePath);
  }

  private findByKey(key: string, sourcePath: string): string | null {
    const lower = key.toLowerCase();
    const exact = this.lookup.byPath.get(lower);
    if (exact) return exact;

    const noExt = this.lookup.byPathNoExt.get(lower) ?? this.lookup.byPathNoExt.get(stripExtension(lower));
    if (noExt && noExt.length > 0) return this.pick(noExt, sourcePath);

    if (lower.includes('/')) {
      const suffix = this.lookup.paths.filter((path) => {
        const value = path.toLowerCase();
        return value.endsWith(`/${lower}`) || value.endsWith(`/${stripExtension(lower)}`);
      });
      if (suffix.length > 0) return this.pick(suffix, sourcePath);
    }

    const name = stripExtension(basename(lower));
    const byName = this.lookup.byName.get(name);
    if (byName && byName.length > 0) return this.pick(byName, sourcePath);

    const alias = this.lookup.byAlias.get(lower) ?? this.lookup.byAlias.get(basename(lower));
    if (alias && alias.length > 0) return this.pick(alias, sourcePath);

    const aliasName = this.lookup.byAlias.get(name);
    if (aliasName && aliasName.length > 0) return this.pick(aliasName, sourcePath);

    return null;
  }

  /** Deterministic tie-break: same folder first, then shallowest path, then A–Z. */
  private pick(candidates: string[], sourcePath: string): string | null {
    const unique = [...new Set(candidates)];
    if (unique.length === 0) return null;
    if (unique.length === 1) return unique[0];
    const sourceDir = dirname(sourcePath).toLowerCase();
    const inFolder = unique.filter((path) => dirname(path).toLowerCase() === sourceDir);
    const pool = inFolder.length > 0 ? inFolder : unique;
    pool.sort((a, b) => {
      const depthDiff = depthOf(a) - depthOf(b);
      if (depthDiff !== 0) return depthDiff;
      const lengthDiff = a.length - b.length;
      if (lengthDiff !== 0) return lengthDiff;
      return a.localeCompare(b);
    });
    return pool[0];
  }

  private pushRef(map: Map<string, LinkRef[]>, target: string, ref: LinkRef): void {
    let list = map.get(target);
    if (!list) {
      list = [];
      map.set(target, list);
    }
    if (list.some((item) => item.source === ref.source && item.line === ref.line)) return;
    list.push(ref);
  }
}

function depthOf(path: string): number {
  return path.split('/').length;
}

function resolveRelative(baseDir: string, target: string): string | null {
  const parts = baseDir ? baseDir.split('/') : [];
  for (const segment of target.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
