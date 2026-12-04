# CONTRACTS — стабильные интерфейсы между агентами

> Версия: 1.0 (заморожена). Меняет только оркестратор.
> Все типы импортируются из `@vaultnote/core` (alias → `packages/core/src/index.ts`).
> Агент, которому нужен новый метод, пишет в `docs/CHANGES.md`, а не правит контракт молча.

## 0. Ошибки

```ts
export class VaultError extends Error {
  constructor(public code: VaultErrorCode, message: string, public cause?: unknown) {
    super(message);
    this.name = 'VaultError';
  }
}

export type VaultErrorCode =
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'IO'
  | 'PARSE'
  | 'UNSUPPORTED'
  | 'NOT_IMPLEMENTED'
  | 'SYNC_CONFLICT';
```

## 1. StorageAdapter — единственная точка доступа к файлам

Платформенные адаптеры: `browser` (mock, dev), `tauri` (desktop), `capacitor` (Android).
Ядро **никогда** не вызывает `fs`, `fetch` к диску или `@tauri-apps/api` напрямую — только через адаптер.

```ts
export interface FileStat {
  path: string;        // относительный путь от корня vault, POSIX-разделители
  isDir: boolean;
  size: number;
  mtime: number;       // epoch ms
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

  /** Возвращает unsubscribe. Debounce — на стороне ядра. */
  watch(cb: (evt: StorageEvent) => void): () => void;
}
```

## 2. Platform — то, что даёт оболочка (Tauri / Capacitor / браузер)

```ts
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
  /** Открыть файл внешним приложением (для DOCX/XLSX/PDF-escape-hatch). */
  openExternal(target: string): Promise<void>;
  /** Выбор папки vault. На Android — SAF. */
  pickVaultFolder?(): Promise<string | null>;
  appDataDir(): Promise<string>;
}
```

## 3. VaultService

```ts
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
```

## 4. IndexService — ссылки, теги, метаданные

```ts
export interface Heading { level: number; text: string; line: number; }

export interface OutgoingLink {
  raw: string;                 // как написано: "Заметка", "folder/Заметка|алиас"
  target: string | null;       // разрешённый путь, null = битая ссылка
  kind: 'wikilink' | 'embed' | 'mdlink';
  line: number;
}

export interface LinkRef {
  source: string;              // путь файла-источника
  line: number;
  context: string;             // строка вокруг ссылки, ≤ 200 символов
}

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
  kind: 'md' | 'docx' | 'xlsx' | 'pdf' | 'image' | 'other';
}

export interface TagInfo { name: string; count: number; }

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
```

## 5. GraphService

```ts
export interface GraphNode {
  id: string;                  // путь заметки или "#tag:name"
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

export interface GraphData { nodes: GraphNode[]; edges: GraphEdge[]; }

export interface GraphService {
  getGraph(opts?: {
    center?: string;           // local graph вокруг заметки
    depth?: number;            // default 2
    includeTags?: boolean;
    limit?: number;            // защита от больших vault, default 5000
  }): GraphData;
}
```

## 6. SearchService

```ts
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
```

## 7. DocumentService — MVP (чтение + аннотации)

```ts
export type DocKind = 'pdf' | 'docx' | 'xlsx' | 'md' | 'unknown';

export interface PdfAnnotation {
  id: string;
  page: number;
  kind: 'highlight' | 'comment' | 'ink';
  rects?: { x: number; y: number; w: number; h: number }[]; // page-space, 0..1
  color?: string;
  text?: string;
  createdAt: string;
}

export interface SheetCell { v: string | number | boolean | null; f?: string; }
export interface WorkbookSheet {
  name: string;
  rows: number;
  cols: number;
  data: SheetCell[][];         // MVP: только значения + формулы как строки
}
export interface WorkbookData { sheets: WorkbookSheet[]; }

export interface DocumentService {
  kindOf(path: string): DocKind;
  readPdf(path: string): Promise<Uint8Array>;
  readDocxHtml(path: string): Promise<string>;
  readXlsx(path: string): Promise<WorkbookData>;

  annotations(path: string): Promise<PdfAnnotation[]>;
  saveAnnotations(path: string, list: PdfAnnotation[]): Promise<void>;
}
```

## 8. CalendarService

```ts
export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  start: string;               // ISO 8601 с таймзоной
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
```

## 9. SyncService — GitHub primary, остальное заглушки

```ts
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
  repo?: string;               // "owner/repo" для GitHub
  branch?: string;             // default "main"
  token?: string;              // PAT, хранится в platform secure storage
  endpoint?: string;           // для own-server
  path?: string;               // подпапка в облаке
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

export interface SyncService {
  providers(): SyncProvider[];
  register(p: SyncProvider): void;
  syncNow(providerId: string): Promise<SyncResult>;
  getState(): SyncState;
}

export interface SyncState {
  activeProvider: string | null;
  status: SyncStatus;
  lastResult?: SyncResult;
}
```

Провайдеры v1:
- `github` — **основной**, REST Contents API, приватный репозиторий, PAT.
- `own-server` — заглушка (`NOT_IMPLEMENTED`), но с рабочим интерфейсом и UI-формой.
- `google-drive` — заглушка.
- `dropbox` — заглушка.

## 10. CoreAPI — фабрика

```ts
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

export interface EventBus {
  on<T = unknown>(event: string, cb: (payload: T) => void): () => void;
  emit<T = unknown>(event: string, payload: T): void;
}

export function createCore(platform: Platform): Promise<CoreAPI>;
```

События шины (строковые константы):
- `vault:changed` → `VaultChange`
- `index:updated` → `{ path: string }`
- `sync:status` → `SyncStatus`
- `calendar:changed` → `{ id: string }`

## 11. Правила совместимости

1. Все пути — относительные, POSIX-разделители (`/`), без ведущего слеша.
2. Время — ISO 8601 строки в публичных типах, epoch ms только в `FileStat`.
3. Ядро не знает про React. UI не знает про файловую систему.
4. Любой метод, который может упасть по вводу, кидает `VaultError` с кодом.
5. Заглушки обязаны кидать `VaultError('NOT_IMPLEMENTED', ...)`, а не молча возвращать `null`.
