// Mock-ядро: реализует CoreAPI на in-memory StorageAdapter.
// Нужно, пока packages/core не готов, и как страховка, если createCore упал.
// Источник истины здесь — тот же StorageAdapter, что и у настоящего ядра,
// поэтому подмена на createCore не меняет поведение UI.

import { VaultError } from '@vaultnote/core';
import type {
  CalendarEvent,
  CalendarProviderInfo,
  CalendarService,
  CoreAPI,
  DocumentService,
  EventBus,
  FileStat,
  GraphData,
  GraphEdge,
  GraphNode,
  GraphService,
  IndexService,
  LinkRef,
  NoteMeta,
  OutgoingLink,
  PdfAnnotation,
  Platform,
  SearchResult,
  SearchService,
  StorageEvent,
  SyncProvider,
  SyncResult,
  SyncService,
  SyncState,
  TagInfo,
  VaultChange,
  VaultNode,
  VaultService,
  WorkbookData,
} from '@vaultnote/core';
import { basename, fileKind, lineContext, makeResolver, parseNote } from './parse';

function busFactory(): EventBus {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  return {
    on<T>(event: string, cb: (payload: T) => void): () => void {
      const set = handlers.get(event) ?? new Set();
      set.add(cb as (payload: unknown) => void);
      handlers.set(event, set);
      return () => set.delete(cb as (payload: unknown) => void);
    },
    emit<T>(event: string, payload: T): void {
      handlers.get(event)?.forEach((cb) => cb(payload));
    },
  };
}

function parentFolder(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

export async function createMockCore(platform: Platform): Promise<CoreAPI> {
  const storage = platform.storage;
  const events = busFactory();
  const vaultListeners = new Set<(e: VaultChange) => void>();

  let rootPath = storage.root();
  const noteMap = new Map<string, NoteMeta>();
  const textMap = new Map<string, string>();
  const annotationsMap = new Map<string, PdfAnnotation[]>();
  const calendarEvents = new Map<string, CalendarEvent>();
  const syncProviders = new Map<string, SyncProvider>();

  let indexVersion = 0;

  // ── helpers ──────────────────────────────────────────────────────────────

  async function walk(dir: string, acc: FileStat[]): Promise<void> {
    const items = await storage.list(dir);
    for (const item of items) {
      if (item.isDir) await walk(item.path, acc);
      else acc.push(item);
    }
  }

  function resolveAllLinks(): void {
    const resolve = makeResolver(noteMap);
    for (const meta of noteMap.values()) {
      meta.links = meta.links.map((link) => ({
        ...link,
        target: resolve(link.raw, meta.path, link.kind),
      }));
    }
  }

  async function parseInto(path: string): Promise<void> {
    if (fileKind(path) !== 'md') return;
    const stat = await storage.stat(path);
    if (!stat) {
      noteMap.delete(path);
      textMap.delete(path);
      return;
    }
    const text = await storage.readText(path);
    const { meta, text: normalized } = parseNote(path, text, stat.mtime, stat.size);
    noteMap.set(path, meta);
    textMap.set(path, normalized);
  }

  function notify(change: VaultChange): void {
    vaultListeners.forEach((cb) => cb(change));
    events.emit<VaultChange>('vault:changed', change);
  }

  function markIndexUpdated(path: string): void {
    indexVersion += 1;
    events.emit('index:updated', { path });
  }

  async function rebuildAll(): Promise<void> {
    const files: FileStat[] = [];
    await walk('', files);
    noteMap.clear();
    textMap.clear();
    for (const file of files) {
      if (fileKind(file.path) !== 'md') continue;
      await parseInto(file.path);
    }
    resolveAllLinks();
    markIndexUpdated('');
  }

  // ── vault ────────────────────────────────────────────────────────────────

  const vault: VaultService = {
    async open(root: string): Promise<void> {
      await storage.init(root);
      rootPath = storage.root();
      await rebuildAll();
    },
    root(): string {
      return rootPath;
    },
    async tree(): Promise<VaultNode[]> {
      async function build(dir: string): Promise<VaultNode[]> {
        const items = await storage.list(dir);
        const nodes: VaultNode[] = [];
        for (const item of items) {
          const node: VaultNode = {
            path: item.path,
            name: basename(item.path),
            isDir: item.isDir,
          };
          if (item.isDir) node.children = await build(item.path);
          nodes.push(node);
        }
        return nodes;
      }
      return build('');
    },
    async read(path: string): Promise<string> {
      try {
        return await storage.readText(path);
      } catch (cause) {
        throw new VaultError('NOT_FOUND', `note not found: ${path}`, cause);
      }
    },
    async write(path: string, content: string): Promise<void> {
      await storage.writeText(path, content);
      await parseInto(path);
      resolveAllLinks();
      notify({ type: 'update', path });
      markIndexUpdated(path);
    },
    async create(path: string, content = ''): Promise<void> {
      const existing = await storage.stat(path);
      if (existing) throw new VaultError('ALREADY_EXISTS', `already exists: ${path}`);
      await storage.writeText(path, content);
      await parseInto(path);
      resolveAllLinks();
      notify({ type: 'create', path });
      markIndexUpdated(path);
    },
    async rename(from: string, to: string): Promise<void> {
      await storage.rename(from, to);
      await rebuildAll();
      notify({ type: 'delete', path: from });
      notify({ type: 'create', path: to });
      markIndexUpdated(to);
    },
    async trash(path: string): Promise<void> {
      await storage.remove(path);
      noteMap.delete(path);
      textMap.delete(path);
      resolveAllLinks();
      notify({ type: 'delete', path });
      markIndexUpdated(path);
    },
    on(_event: 'change', cb: (e: VaultChange) => void): () => void {
      vaultListeners.add(cb);
      return () => {
        vaultListeners.delete(cb);
      };
    },
  };

  // ── index ────────────────────────────────────────────────────────────────

  const index: IndexService = {
    rebuild: rebuildAll,
    async updateFile(path: string): Promise<void> {
      await parseInto(path);
      resolveAllLinks();
      markIndexUpdated(path);
    },
    async removeFile(path: string): Promise<void> {
      noteMap.delete(path);
      textMap.delete(path);
      resolveAllLinks();
      markIndexUpdated(path);
    },
    getNote(path: string): NoteMeta | null {
      return noteMap.get(path) ?? null;
    },
    getAllNotes(): NoteMeta[] {
      return [...noteMap.values()].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    },
    getBacklinks(path: string): LinkRef[] {
      const out: LinkRef[] = [];
      for (const meta of noteMap.values()) {
        if (meta.path === path) continue;
        const text = textMap.get(meta.path) ?? '';
        for (const link of meta.links) {
          if (link.target !== path) continue;
          out.push({ source: meta.path, line: link.line, context: lineContext(text, link.line) });
        }
      }
      return out.sort((a, b) => a.source.localeCompare(b.source, 'ru'));
    },
    getUnlinkedMentions(path: string): LinkRef[] {
      const meta = noteMap.get(path);
      if (!meta) return [];
      const needle = meta.title.toLowerCase();
      if (needle.length < 3) return [];
      const out: LinkRef[] = [];
      for (const other of noteMap.values()) {
        if (other.path === path) continue;
        if (other.links.some((link) => link.target === path)) continue;
        const lines = (textMap.get(other.path) ?? '').split('\n');
        for (let i = 0; i < lines.length; i += 1) {
          if (!lines[i].toLowerCase().includes(needle)) continue;
          out.push({ source: other.path, line: i, context: lineContext(lines.join('\n'), i) });
          break;
        }
      }
      return out;
    },
    getTags(): TagInfo[] {
      const counts = new Map<string, number>();
      for (const meta of noteMap.values()) {
        for (const tag of new Set(meta.tags)) {
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }
      return [...counts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'));
    },
    getNotesByTag(tag: string): string[] {
      const needle = tag.replace(/^#/, '').toLowerCase();
      return [...noteMap.values()]
        .filter((meta) => meta.tags.some((t) => t.toLowerCase() === needle))
        .map((meta) => meta.path);
    },
    getBrokenLinks(): OutgoingLink[] {
      const out: OutgoingLink[] = [];
      for (const meta of noteMap.values()) {
        for (const link of meta.links) if (!link.target) out.push(link);
      }
      return out;
    },
  };

  // ── graph ────────────────────────────────────────────────────────────────

  const graph: GraphService = {
    getGraph(opts): GraphData {
      const center = opts?.center;
      const depth = opts?.depth ?? 2;
      const includeTags = opts?.includeTags ?? false;
      const limit = opts?.limit ?? 5000;

      const edges: GraphEdge[] = [];
      const adjacency = new Map<string, Set<string>>();

      const link = (a: string, b: string, kind: GraphEdge['kind']): void => {
        edges.push({ source: a, target: b, kind });
        if (!adjacency.has(a)) adjacency.set(a, new Set());
        if (!adjacency.has(b)) adjacency.set(b, new Set());
        adjacency.get(a)!.add(b);
        adjacency.get(b)!.add(a);
      };

      for (const meta of noteMap.values()) {
        for (const l of meta.links) {
          if (!l.target) continue;
          link(meta.path, l.target, l.kind === 'embed' ? 'embed' : 'link');
        }
      }

      if (includeTags) {
        for (const meta of noteMap.values()) {
          for (const tag of new Set(meta.tags)) {
            link(meta.path, `#tag:${tag}`, 'tag');
          }
        }
      }

      let allowed: Set<string> | null = null;
      if (center) {
        allowed = new Set([center]);
        let frontier = [center];
        for (let d = 0; d < depth; d += 1) {
          const next: string[] = [];
          for (const id of frontier) {
            for (const neighbour of adjacency.get(id) ?? []) {
              if (allowed.has(neighbour)) continue;
              allowed.add(neighbour);
              next.push(neighbour);
            }
          }
          frontier = next;
          if (frontier.length === 0) break;
        }
      }

      const degree = new Map<string, number>();
      for (const edge of edges) {
        degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
        degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
      }

      const nodes: GraphNode[] = [];
      for (const meta of noteMap.values()) {
        if (allowed && !allowed.has(meta.path)) continue;
        nodes.push({
          id: meta.path,
          label: meta.title,
          kind: 'note',
          degree: degree.get(meta.path) ?? 0,
          folder: parentFolder(meta.path),
        });
      }

      if (includeTags) {
        const tagNames = new Set<string>();
        for (const meta of noteMap.values()) {
          for (const tag of meta.tags) tagNames.add(tag);
        }
        for (const tag of tagNames) {
          const id = `#tag:${tag}`;
          if (allowed && !allowed.has(id)) continue;
          nodes.push({
            id,
            label: `#${tag}`,
            kind: 'tag',
            degree: degree.get(id) ?? 0,
            folder: '',
          });
        }
      }

      const nodeIds = new Set(nodes.map((node) => node.id));
      const visibleEdges = edges.filter(
        (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
      );

      return {
        nodes: nodes.slice(0, limit),
        edges: visibleEdges.slice(0, limit * 4),
      };
    },
  };

  // ── search ───────────────────────────────────────────────────────────────

  const search: SearchService = {
    async query(q, opts): Promise<SearchResult[]> {
      const needle = q.trim().toLowerCase();
      if (!needle) return [];
      const tagFilter = (opts?.tags ?? []).map((t) => t.replace(/^#/, '').toLowerCase());
      const limit = opts?.limit ?? 20;
      const out: SearchResult[] = [];

      for (const meta of noteMap.values()) {
        if (tagFilter.length > 0) {
          const own = meta.tags.map((t) => t.toLowerCase());
          if (!tagFilter.every((t) => own.includes(t))) continue;
        }
        const text = textMap.get(meta.path) ?? '';
        const haystack = `${meta.title}\n${text}`.toLowerCase();
        if (!haystack.includes(needle)) continue;

        const matches: { line: number; text: string }[] = [];
        const lines = text.split('\n');
        for (let i = 0; i < lines.length && matches.length < 5; i += 1) {
          if (!lines[i].toLowerCase().includes(needle)) continue;
          matches.push({ line: i, text: lines[i].trim().slice(0, 160) });
        }

        const occurrences = haystack.split(needle).length - 1;
        out.push({
          path: meta.path,
          title: meta.title,
          snippet: matches[0]?.text ?? meta.title,
          score: occurrences + (meta.title.toLowerCase().includes(needle) ? 5 : 0),
          matches,
        });
      }

      return out.sort((a, b) => b.score - a.score).slice(0, limit);
    },
  };

  // ── documents ────────────────────────────────────────────────────────────

  const documents: DocumentService = {
    kindOf(path: string) {
      const kind = fileKind(path);
      if (kind === 'docx' || kind === 'xlsx' || kind === 'pdf' || kind === 'md') return kind;
      return 'unknown';
    },
    async readPdf(path: string): Promise<Uint8Array> {
      try {
        return await storage.readBinary(path);
      } catch (cause) {
        throw new VaultError('NOT_FOUND', `pdf not found: ${path}`, cause);
      }
    },
    async readDocxHtml(): Promise<string> {
      throw new VaultError('NOT_IMPLEMENTED', 'mock core cannot render docx');
    },
    async readXlsx(): Promise<WorkbookData> {
      throw new VaultError('NOT_IMPLEMENTED', 'mock core cannot render xlsx');
    },
    async annotations(path: string): Promise<PdfAnnotation[]> {
      return annotationsMap.get(path) ?? [];
    },
    async saveAnnotations(path: string, list: PdfAnnotation[]): Promise<void> {
      annotationsMap.set(path, list);
    },
  };

  // ── calendar ─────────────────────────────────────────────────────────────

  const providers: CalendarProviderInfo[] = [
    { id: 'local', name: 'Локальный', connected: true, kind: 'local' },
  ];

  const calendar: CalendarService = {
    async list(range): Promise<CalendarEvent[]> {
      const start = Date.parse(range.start);
      const end = Date.parse(range.end);
      return [...calendarEvents.values()]
        .filter((event) => {
          const from = Date.parse(event.start);
          const to = Date.parse(event.end);
          return to >= start && from <= end;
        })
        .sort((a, b) => a.start.localeCompare(b.start));
    },
    async get(id: string): Promise<CalendarEvent | null> {
      return calendarEvents.get(id) ?? null;
    },
    async create(event): Promise<CalendarEvent> {
      const created: CalendarEvent = {
        ...event,
        id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      };
      calendarEvents.set(created.id, created);
      events.emit('calendar:changed', { id: created.id });
      return created;
    },
    async update(id, patch): Promise<CalendarEvent> {
      const current = calendarEvents.get(id);
      if (!current) throw new VaultError('NOT_FOUND', `event not found: ${id}`);
      const next: CalendarEvent = { ...current, ...patch, id };
      calendarEvents.set(id, next);
      events.emit('calendar:changed', { id });
      return next;
    },
    async remove(id: string): Promise<void> {
      calendarEvents.delete(id);
      events.emit('calendar:changed', { id });
    },
    async importIcs(): Promise<number> {
      throw new VaultError('NOT_IMPLEMENTED', 'mock core cannot import ICS');
    },
    async exportIcs(): Promise<string> {
      throw new VaultError('NOT_IMPLEMENTED', 'mock core cannot export ICS');
    },
    providers(): CalendarProviderInfo[] {
      return providers;
    },
    async connect(): Promise<void> {
      throw new VaultError('NOT_IMPLEMENTED', 'mock core has only the local calendar');
    },
    async disconnect(): Promise<void> {
      throw new VaultError('NOT_IMPLEMENTED', 'mock core has only the local calendar');
    },
  };

  // ── sync ─────────────────────────────────────────────────────────────────

  let syncState: SyncState = { activeProvider: null, status: { state: 'idle' } };

  const sync: SyncService = {
    providers(): SyncProvider[] {
      return [...syncProviders.values()];
    },
    register(p: SyncProvider): void {
      syncProviders.set(p.id, p);
    },
    async syncNow(providerId: string): Promise<SyncResult> {
      const provider = syncProviders.get(providerId);
      if (!provider) throw new VaultError('NOT_FOUND', `sync provider not found: ${providerId}`);
      syncState = { ...syncState, activeProvider: providerId, status: { state: 'syncing' } };
      events.emit('sync:status', syncState.status);
      try {
        const result = await provider.pull();
        syncState = { activeProvider: providerId, status: { state: 'idle' }, lastResult: result };
        events.emit('sync:status', syncState.status);
        return result;
      } catch (cause) {
        syncState = {
          activeProvider: providerId,
          status: { state: 'error', message: String(cause) },
        };
        events.emit('sync:status', syncState.status);
        throw cause;
      }
    },
    getState(): SyncState {
      return syncState;
    },
  };

  // ── boot ─────────────────────────────────────────────────────────────────

  const api: CoreAPI = { vault, index, graph, search, documents, calendar, sync, events };

  if (!storage.root()) await storage.init('vaultnote-demo');
  rootPath = storage.root();
  await rebuildAll();

  return api;
}

export type { StorageEvent };
