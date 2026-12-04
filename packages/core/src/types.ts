// Единственный источник публичных типов. Реализация — в соседних модулях.
// Изменения только через оркестратора (docs/CHANGES.md). Версия контракта: 1.0.

// ─────────────────────────────── errors ───────────────────────────────

export type VaultErrorCode =
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'IO'
  | 'PARSE'
  | 'UNSUPPORTED'
  | 'NOT_IMPLEMENTED'
  | 'SYNC_CONFLICT';

export class VaultError extends Error {
  constructor(
    public code: VaultErrorCode,
    message: string,
    public cause?: unknown,
  ) {
    super(message);
    this.name = 'VaultError';
  }
}

// ─────────────────────────────── storage ──────────────────────────────

export interface FileStat {
  path: string; // relative to vault root, POSIX separators
  isDir: boolean;
  size: number;
  mtime: number; // epoch ms
}

export interface StorageEvent {
  type: 'create' | 'update' | 'delete';
  path: string;
}

export interface StorageAdapter {
  readonly kind: 'tauri' | 'capacitor' | 'browser';
  init(root: string): Promise<void>;
  root(): string;
  readText(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
  writeText(path: string, data: string): Promise<void>;
  writeBinary(path: string, data: Uint8Array): Promise<void>;
  remove(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  list(dir: string): Promise<FileStat[]>;
  stat(path: string): Promise<FileStat | null>;
  watch(cb: (evt: StorageEvent) => void): () => void;
}

// ─────────────────────────────── platform ─────────────────────────────

export interface NotificationAdapter {
  requestPermission(): Promise<boolean>;
  schedule(n: { id: string; title: string; body: string; at: string }): Promise<void>;
  cancel(id: string): Promise<void>;
  listScheduled(): Promise<string[]>;
}

export interface Platform {
  kind: 'tauri' | 'capacitor' | 'browser';
  storage: StorageAdapter;
  notifications: NotificationAdapter;
  openExternal(target: string): Promise<void>;
  pickVaultFolder?(): Promise<string | null>;
  appDataDir(): Promise<string>;
}

// ─────────────────────────────── vault ────────────────────────────────

export interface VaultNode {
  path: string;
  name: string;
  isDir: boolean;
  children?: VaultNode[];
}

export interface VaultChange {
  type: 'create' | 'update' | 'delete';
  path: string;
}

export interface VaultService {
  open(root: string): Promise<void>;
  root(): string;
  tree(): Promise<VaultNode[]>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  create(path: string, content?: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  trash(path: string): Promise<void>;
  on(event: 'change', cb: (e: VaultChange) => void): () => void;
}

// ─────────────────────────────── index ────────────────────────────────

export interface Heading {
  level: number;
  text: string;
  line: number;
}

export interface OutgoingLink {
  raw: string;
  target: string | null;
  kind: 'wikilink' | 'embed' | 'mdlink';
  line: number;
}

export interface LinkRef {
  source: string;
  line: number;
  context: string;
}

export type FileKind = 'md' | 'docx' | 'xlsx' | 'pdf' | 'image' | 'other';

export interface NoteMeta {
  path: string;
  title: string;
  aliases: string[];
  tags: string[];
  headings: Heading[];
  links: OutgoingLink[];
  frontmatter: Record<string, unknown>;
  mtime: number;
  size: number;
  kind: FileKind;
}

export interface TagInfo {
  name: string;
  count: number;
}

export interface IndexService {
  rebuild(): Promise<void>;
  updateFile(path: string): Promise<void>;
  removeFile(path: string): Promise<void>;
  getNote(path: string): NoteMeta | null;
  getAllNotes(): NoteMeta[];
  getBacklinks(path: string): LinkRef[];
  getUnlinkedMentions(path: string): LinkRef[];
  getTags(): TagInfo[];
  getNotesByTag(tag: string): string[];
  getBrokenLinks(): OutgoingLink[];
}

// ─────────────────────────────── graph ────────────────────────────────

export interface GraphNode {
  id: string;
  label: string;
  kind: 'note' | 'tag' | 'attachment';
  degree: number;
  folder: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'link' | 'tag' | 'embed';
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphService {
  getGraph(opts?: {
    center?: string;
    depth?: number;
    includeTags?: boolean;
    limit?: number;
  }): GraphData;
}

// ─────────────────────────────── search ───────────────────────────────

export interface SearchResult {
  path: string;
  title: string;
  snippet: string;
  score: number;
  matches: { line: number; text: string }[];
}

export interface SearchService {
  query(q: string, opts?: { limit?: number; tags?: string[] }): Promise<SearchResult[]>;
}

// ─────────────────────────────── documents ────────────────────────────

export type DocKind = 'pdf' | 'docx' | 'xlsx' | 'md' | 'canvas' | 'unknown';

export interface PdfAnnotation {
  id: string;
  page: number;
  kind: 'highlight' | 'comment' | 'ink';
  rects?: { x: number; y: number; w: number; h: number }[];
  color?: string;
  text?: string;
  createdAt: string;
}

export interface SheetCell {
  v: string | number | boolean | null;
  f?: string;
}

export interface WorkbookSheet {
  name: string;
  rows: number;
  cols: number;
  data: SheetCell[][];
}

export interface WorkbookData {
  sheets: WorkbookSheet[];
}

export interface DocumentService {
  kindOf(path: string): DocKind;
  readPdf(path: string): Promise<Uint8Array>;
  readDocxHtml(path: string): Promise<string>;
  readXlsx(path: string): Promise<WorkbookData>;
  annotations(path: string): Promise<PdfAnnotation[]>;
  saveAnnotations(path: string, list: PdfAnnotation[]): Promise<void>;
}

// ─────────────────────────────── calendar ─────────────────────────────

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  start: string;
  end: string;
  allDay?: boolean;
  rrule?: string;
  reminders: { minutesBefore: number }[];
  mark?: 'done' | 'skipped' | 'note' | null;
  linkedNote?: string;
  source: { provider: string; externalId?: string };
}

export interface CalendarProviderInfo {
  id: string;
  name: string;
  connected: boolean;
  kind: 'local' | 'google' | 'caldav';
}

export interface CalendarService {
  list(range: { start: string; end: string }): Promise<CalendarEvent[]>;
  get(id: string): Promise<CalendarEvent | null>;
  create(e: Omit<CalendarEvent, 'id'>): Promise<CalendarEvent>;
  update(id: string, patch: Partial<CalendarEvent>): Promise<CalendarEvent>;
  remove(id: string): Promise<void>;
  importIcs(text: string): Promise<number>;
  exportIcs(range: { start: string; end: string }): Promise<string>;
  providers(): CalendarProviderInfo[];
  connect(providerId: string): Promise<void>;
  disconnect(providerId: string): Promise<void>;
}

// ─────────────────────────────── sync ─────────────────────────────────

export interface SyncResult {
  pulled: number;
  pushed: number;
  conflicts: string[];
  at: string;
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'error' | 'offline';
  lastSync?: string;
  message?: string;
}

export interface SyncConfig {
  repo?: string;
  branch?: string;
  token?: string;
  endpoint?: string;
  path?: string;
}

export interface SyncProvider {
  readonly id: string;
  readonly name: string;
  status(): Promise<SyncStatus>;
  connect(config: SyncConfig): Promise<void>;
  disconnect(): Promise<void>;
  pull(): Promise<SyncResult>;
  push(): Promise<SyncResult>;
}

export interface SyncState {
  activeProvider: string | null;
  status: SyncStatus;
  lastResult?: SyncResult;
}

export interface SyncService {
  providers(): SyncProvider[];
  register(p: SyncProvider): void;
  syncNow(providerId: string): Promise<SyncResult>;
  getState(): SyncState;
}

// ─────────────────────────────── events ───────────────────────────────

export interface EventBus {
  on<T = unknown>(event: string, cb: (payload: T) => void): () => void;
  emit<T = unknown>(event: string, payload: T): void;
}

// ─────────────────────────────── core ─────────────────────────────────

export interface CoreAPI {
  vault: VaultService;
  index: IndexService;
  graph: GraphService;
  search: SearchService;
  documents: DocumentService;
  calendar: CalendarService;
  sync: SyncService;
  events: EventBus;
}
