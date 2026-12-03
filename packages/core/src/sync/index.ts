// SyncService — GitHub is the only working provider in v1 (REST Contents API).
// own-server / google-drive / dropbox implement the interface but throw
// NOT_IMPLEMENTED on pull/push; connect() persists their config so the UI form
// can be exercised end to end.

import type {
  EventBus,
  IndexService,
  Platform,
  StorageAdapter,
  SyncConfig,
  SyncProvider,
  SyncResult,
  SyncService,
  SyncState,
  SyncStatus,
  VaultNode,
  VaultService,
} from '../types';
import { VaultError } from '../types';

export const SYNC_CONFIG_PATH = '.vault/sync/config.json';
export const SYNC_STATE_PATH = '.vault/sync/state.json';
const GH_API = 'https://api.github.com';
const MAX_TREE_DEPTH = 12;
const TOKEN_KEY_PREFIX = 'vaultnote.sync.token.';

/** Text formats that survive a base64 round-trip; binary files are skipped. */
const TEXT_EXTENSIONS = new Set([
  'md', 'markdown', 'mdx', 'txt', 'text', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini',
  'csv', 'tsv', 'ics', 'html', 'htm', 'css', 'scss', 'js', 'mjs', 'cjs', 'ts', 'tsx',
  'jsx', 'canvas', 'svg', 'xml', 'sh', 'ps1', 'bat', 'py', 'rs', 'go', 'java', 'sql',
]);

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SyncServiceOptions {
  /** Injectable fetch (tests, or a bundled HTTP client). Defaults to globalThis.fetch. */
  fetch?: FetchLike;
  /** Bus for the `sync:status` event. Optional: createCore wires it. */
  events?: EventBus;
  /** Injectable clock, epoch ms. */
  now?: () => number;
}

export interface SyncServiceExt extends SyncService {
  /** Persisted config for a provider — never contains the PAT. */
  getConfig(providerId: string): Promise<SyncConfig | null>;
  /** True when a token for the provider is present in local storage. */
  hasToken(providerId: string): boolean;
  /** Subscribe to status transitions; returns unsubscribe. */
  onStatus(cb: (status: SyncStatus) => void): () => void;
}

// ───────────────────────────── tokens ─────────────────────────────────

interface TokenStore {
  get(providerId: string): string | null;
  set(providerId: string, token: string): void;
  clear(providerId: string): void;
}

/**
 * v1 keeps the PAT in localStorage (browser/Tauri webview). TECH DEBT: move to
 * OS keychain / Tauri stronghold / Capacitor secure storage before release.
 * The token is never written to the vault and never logged.
 */
function createTokenStore(): TokenStore {
  const memory = new Map<string, string>();
  const key = (id: string) => `${TOKEN_KEY_PREFIX}${id}`;
  const ls = (): Storage | null => {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch {
      // Access can throw in sandboxed webviews.
    }
    return null;
  };
  return {
    get(providerId) {
      const store = ls();
      if (!store) return memory.get(providerId) ?? null;
      try {
        return store.getItem(key(providerId));
      } catch {
        return memory.get(providerId) ?? null;
      }
    },
    set(providerId, token) {
      memory.set(providerId, token);
      const store = ls();
      if (!store) return;
      try {
        store.setItem(key(providerId), token);
      } catch {
        // Quota / private mode — memory copy is the fallback.
      }
    },
    clear(providerId) {
      memory.delete(providerId);
      const store = ls();
      if (!store) return;
      try {
        store.removeItem(key(providerId));
      } catch {
        // ignore
      }
    },
  };
}

// ───────────────────────────── storage ────────────────────────────────

type StoredConfig = Omit<SyncConfig, 'token'>;
type StoredConfigs = Record<string, StoredConfig>;

interface ProviderState {
  lastSync?: string;
  /** path → content hash at the last successful pull/push. Conflict baseline. */
  baseline?: Record<string, string>;
}

interface StoredState {
  version: 1;
  providers: Record<string, ProviderState>;
}

async function readJson<T>(storage: StorageAdapter, path: string): Promise<T | null> {
  const stat = await storage.stat(path);
  if (!stat) return null;
  const raw = await storage.readText(path);
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new VaultError('PARSE', `sync: ${path} is not valid JSON`, err);
  }
}

async function writeJson(storage: StorageAdapter, path: string, value: unknown): Promise<void> {
  const slash = path.lastIndexOf('/');
  if (slash > 0) {
    try {
      await storage.mkdir(path.slice(0, slash));
    } catch {
      // mkdir on an existing directory is adapter-specific; ignore.
    }
  }
  await storage.writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}

class ConfigStore {
  private cache: StoredConfigs | null = null;
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly storage: StorageAdapter) {}

  private async load(): Promise<StoredConfigs> {
    if (this.cache) return this.cache;
    const file = await readJson<{ version?: number; providers?: StoredConfigs }>(
      this.storage,
      SYNC_CONFIG_PATH,
    );
    this.cache = file?.providers && typeof file.providers === 'object' ? file.providers : {};
    return this.cache;
  }

  async get(id: string): Promise<StoredConfig | null> {
    const all = await this.load();
    const cfg = all[id];
    return cfg ? { ...cfg } : null;
  }

  async all(): Promise<StoredConfigs> {
    const loaded = await this.load();
    return { ...loaded };
  }

  async set(id: string, config: StoredConfig): Promise<void> {
    const all = await this.load();
    all[id] = { ...config };
    await this.flush(all);
  }

  async clear(id: string): Promise<void> {
    const all = await this.load();
    delete all[id];
    await this.flush(all);
  }

  private flush(all: StoredConfigs): Promise<void> {
    const payload: { version: 1; providers: StoredConfigs } = { version: 1, providers: { ...all } };
    this.chain = this.chain.then(() => writeJson(this.storage, SYNC_CONFIG_PATH, payload));
    return this.chain;
  }
}

class StateStore {
  private cache: StoredState | null = null;

  constructor(private readonly storage: StorageAdapter) {}

  private async load(): Promise<StoredState> {
    if (this.cache) return this.cache;
    const file = await readJson<StoredState>(this.storage, SYNC_STATE_PATH);
    this.cache =
      file && typeof file === 'object' && file.providers && typeof file.providers === 'object'
        ? { version: 1, providers: file.providers }
        : { version: 1, providers: {} };
    return this.cache;
  }

  async get(id: string): Promise<ProviderState> {
    const all = await this.load();
    return { ...(all.providers[id] ?? {}) };
  }

  async set(id: string, state: ProviderState): Promise<void> {
    const all = await this.load();
    all.providers[id] = { ...state };
    await writeJson(this.storage, SYNC_STATE_PATH, all);
  }

  async clear(id: string): Promise<void> {
    const all = await this.load();
    delete all.providers[id];
    await writeJson(this.storage, SYNC_STATE_PATH, all);
  }
}

// ───────────────────────────── helpers ────────────────────────────────

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function isOffline(err: unknown): boolean {
  if (typeof TypeError !== 'undefined' && err instanceof TypeError) return true;
  return /fetch failed|network|ENOTFOUND|ECONN|ETIMEDOUT|offline/i.test(messageOf(err));
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function decodeBase64(data: string): string {
  const clean = data.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** FNV-1a 32-bit — cheap baseline hash, not a security primitive. */
function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${hash.toString(16).padStart(8, '0')}:${text.length}`;
}

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function isTextPath(path: string): boolean {
  return TEXT_EXTENSIONS.has(extensionOf(path));
}

function isIgnoredPath(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.') || segment === 'node_modules');
}

/** `<name>.conflict-<ts>.<ext>` files are local merge artifacts and stay local. */
function isConflictCopy(path: string): boolean {
  return /\.conflict-[\w.-]+(?:\.\w+)?$/.test(path);
}

export function conflictPath(path: string, atMs: number): string {
  const stamp = new Date(atMs).toISOString().replace(/[:.]/g, '-');
  const slash = path.lastIndexOf('/');
  const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
  const name = slash >= 0 ? path.slice(slash + 1) : path;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  return `${dir}${base}.conflict-${stamp}${ext}`;
}

function normalizeRepoPath(input: string | undefined): string {
  if (!input) return '';
  return input.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function encodePath(path: string): string {
  return path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

async function readVaultFile(vault: VaultService, path: string): Promise<string | null> {
  try {
    return await vault.read(path);
  } catch {
    return null;
  }
}

async function writeVaultFile(vault: VaultService, path: string, content: string): Promise<void> {
  try {
    await vault.create(path, content);
  } catch (err) {
    if (err instanceof VaultError && err.code === 'ALREADY_EXISTS') {
      await vault.write(path, content);
      return;
    }
    try {
      await vault.write(path, content);
    } catch {
      throw err;
    }
  }
}

function collectVaultFiles(nodes: VaultNode[], out: string[]): void {
  for (const node of nodes) {
    if (node.isDir) {
      if (node.name.startsWith('.') || node.name === 'node_modules') continue;
      collectVaultFiles(node.children ?? [], out);
    } else if (!isIgnoredPath(node.path)) {
      out.push(node.path);
    }
  }
}

// ───────────────────────────── providers ──────────────────────────────

interface ProviderCtx {
  storage: StorageAdapter;
  vault: VaultService;
  index: IndexService;
  configs: ConfigStore;
  states: StateStore;
  tokens: TokenStore;
  fetch: FetchLike;
  now: () => number;
  onStatus: (status: SyncStatus) => void;
  onActive: (providerId: string) => void;
}

interface RemoteEntry {
  path: string;
  sha: string;
}

export class GitHubProvider implements SyncProvider {
  readonly id = 'github';
  readonly name = 'GitHub';

  private config: StoredConfig | null = null;
  private statusState: SyncStatus = { state: 'idle' };
  private baseline = new Map<string, string>();
  private loaded = false;

  constructor(private readonly ctx: ProviderCtx) {}

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const config = await this.ctx.configs.get(this.id);
    if (config) this.config = config;
    const state = await this.ctx.states.get(this.id);
    this.baseline = new Map(Object.entries(state.baseline ?? {}));
    if (state.lastSync) this.statusState = { state: 'idle', lastSync: state.lastSync };
    this.loaded = true;
  }

  private setStatus(next: SyncStatus): void {
    this.statusState = next;
    this.ctx.onStatus(next);
  }

  private fail(err: unknown): void {
    this.setStatus({
      state: isOffline(err) ? 'offline' : 'error',
      lastSync: this.statusState.lastSync,
      message: messageOf(err),
    });
  }

  private async persistState(lastSync: string): Promise<void> {
    await this.ctx.states.set(this.id, {
      lastSync,
      baseline: Object.fromEntries(this.baseline),
    });
  }

  private async requireConfig(): Promise<StoredConfig> {
    await this.ensureLoaded();
    if (!this.config || !this.config.repo) {
      throw new VaultError('IO', 'sync: github is not connected');
    }
    return this.config;
  }

  private requireToken(): string {
    const token = this.ctx.tokens.get(this.id);
    if (!token) throw new VaultError('IO', 'sync: github token is missing');
    return token;
  }

  private async gh(url: string, init: RequestInit = {}, allow404 = false): Promise<Response> {
    const token = this.requireToken();
    let res: Response;
    try {
      res = await this.ctx.fetch(url, {
        ...init,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers as Record<string, string> | undefined),
        },
      });
    } catch (err) {
      // Never echo the request headers: they carry the PAT.
      throw new VaultError('IO', `sync: github request failed (${messageOf(err)})`, err);
    }
    if (!res.ok && !(allow404 && res.status === 404)) {
      let detail = res.statusText || 'request failed';
      try {
        const body = (await res.json()) as { message?: string };
        if (body && typeof body.message === 'string') detail = body.message;
      } catch {
        // Non-JSON error body — keep statusText.
      }
      throw new VaultError('IO', `sync: github ${res.status} ${detail}`);
    }
    return res;
  }

  private contentsUrl(path: string, withRef: boolean): string {
    const cfg = this.config;
    if (!cfg || !cfg.repo) throw new VaultError('IO', 'sync: github is not connected');
    const suffix = path ? `/${encodePath(path)}` : '';
    const ref = withRef ? `?ref=${encodeURIComponent(cfg.branch ?? 'main')}` : '';
    return `${GH_API}/repos/${cfg.repo}/contents${suffix}${ref}`;
  }

  private async listRemoteFiles(): Promise<RemoteEntry[]> {
    const out: RemoteEntry[] = [];
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > MAX_TREE_DEPTH) return;
      const res = await this.gh(this.contentsUrl(dir, true), {}, true);
      if (res.status === 404) {
        if (depth === 0) {
          const cfg = this.config;
          throw new VaultError(
            'NOT_FOUND',
            `sync: repository or branch not found (${cfg?.repo ?? '?'}@${cfg?.branch ?? '?'})`,
          );
        }
        return;
      }
      const data = (await res.json()) as unknown;
      const entries = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
      for (const raw of entries) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as { type?: string; path?: unknown; sha?: unknown };
        if (typeof item.path !== 'string') continue;
        if (item.type === 'dir') await walk(item.path, depth + 1);
        else if (item.type === 'file') {
          out.push({ path: item.path, sha: typeof item.sha === 'string' ? item.sha : '' });
        }
      }
    };
    await walk('', 0);
    return out;
  }

  async status(): Promise<SyncStatus> {
    await this.ensureLoaded();
    return { ...this.statusState };
  }

  async connect(config: SyncConfig): Promise<void> {
    await this.ensureLoaded();
    const repo = (config.repo ?? '').trim();
    if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
      throw new VaultError('PARSE', 'sync: github repo must be "owner/repo"');
    }
    const branch = (config.branch ?? this.config?.branch ?? 'main').trim() || 'main';
    const next: StoredConfig = {
      repo,
      branch,
      path: normalizeRepoPath(config.path ?? this.config?.path ?? ''),
    };
    await this.ctx.configs.set(this.id, next);
    this.config = next;
    const token = config.token?.trim();
    if (token) this.ctx.tokens.set(this.id, token);
    this.setStatus({ state: 'idle', lastSync: this.statusState.lastSync });
    this.ctx.onActive(this.id);
  }

  async disconnect(): Promise<void> {
    await this.ensureLoaded();
    await this.ctx.configs.clear(this.id);
    await this.ctx.states.clear(this.id);
    this.ctx.tokens.clear(this.id);
    this.config = null;
    this.baseline.clear();
    this.setStatus({ state: 'idle' });
  }

  async pull(): Promise<SyncResult> {
    const cfg = await this.requireConfig();
    this.setStatus({ state: 'syncing', message: `pull ${cfg.repo}@${cfg.branch}`, lastSync: this.statusState.lastSync });
    try {
      const remote = await this.listRemoteFiles();
      const conflicts: string[] = [];
      let pulled = 0;

      for (const entry of remote) {
        if (isIgnoredPath(entry.path) || !isTextPath(entry.path)) continue;
        const res = await this.gh(this.contentsUrl(entry.path, true), {}, true);
        if (res.status === 404) continue;
        const meta = (await res.json()) as { content?: unknown; encoding?: unknown; size?: unknown };
        if (typeof meta.content !== 'string' || meta.encoding !== 'base64') continue;
        const content = decodeBase64(meta.content);
        const local = await readVaultFile(this.ctx.vault, entry.path);
        const base = this.baseline.get(entry.path);
        if (local !== null && local !== content) {
          const localHash = hashText(local);
          if (base === undefined || base !== localHash) {
            const copy = conflictPath(entry.path, this.ctx.now());
            await writeVaultFile(this.ctx.vault, copy, local);
            conflicts.push(copy);
          }
        }
        if (local !== content) {
          await writeVaultFile(this.ctx.vault, entry.path, content);
          pulled += 1;
          await this.reindex(entry.path);
        }
        this.baseline.set(entry.path, hashText(content));
      }

      const at = new Date(this.ctx.now()).toISOString();
      await this.persistState(at);
      this.setStatus({ state: 'idle', lastSync: at });
      return { pulled, pushed: 0, conflicts, at };
    } catch (err) {
      this.fail(err);
      throw err;
    }
  }

  async push(): Promise<SyncResult> {
    const cfg = await this.requireConfig();
    this.setStatus({ state: 'syncing', message: `push ${cfg.repo}@${cfg.branch}`, lastSync: this.statusState.lastSync });
    try {
      const tree = await this.ctx.vault.tree();
      const paths: string[] = [];
      collectVaultFiles(tree, paths);
      const conflicts: string[] = [];
      let pushed = 0;

      for (const path of paths) {
        if (!isTextPath(path) || isConflictCopy(path)) continue;
        const local = await readVaultFile(this.ctx.vault, path);
        if (local === null) continue;

        const res = await this.gh(this.contentsUrl(path, true), {}, true);
        let sha: string | undefined;
        let remoteContent: string | null = null;
        if (res.status !== 404) {
          const meta = (await res.json()) as { sha?: unknown; content?: unknown; encoding?: unknown };
          sha = typeof meta.sha === 'string' ? meta.sha : undefined;
          if (typeof meta.content === 'string' && meta.encoding === 'base64') {
            remoteContent = decodeBase64(meta.content);
          }
        }

        if (sha && remoteContent !== null && remoteContent !== local) {
          const base = this.baseline.get(path);
          const localChanged = base === undefined || hashText(local) !== base;
          const remoteChanged = base === undefined || hashText(remoteContent) !== base;
          if (localChanged && remoteChanged) {
            const copy = conflictPath(path, this.ctx.now());
            await writeVaultFile(this.ctx.vault, copy, local);
            conflicts.push(copy);
            // Next push compares against the remote revision the user must merge in.
            this.baseline.set(path, hashText(remoteContent));
            continue;
          }
        }
        if (sha && remoteContent === local) {
          this.baseline.set(path, hashText(local));
          continue;
        }

        const body: { message: string; content: string; branch: string; sha?: string } = {
          message: `vaultnote: sync ${path}`,
          content: encodeBase64(local),
          branch: cfg.branch ?? 'main',
        };
        if (sha) body.sha = sha;
        await this.gh(this.contentsUrl(path, false), { method: 'PUT', body: JSON.stringify(body) });
        this.baseline.set(path, hashText(local));
        pushed += 1;
      }

      const at = new Date(this.ctx.now()).toISOString();
      await this.persistState(at);
      this.setStatus({ state: 'idle', lastSync: at });
      return { pulled: 0, pushed, conflicts, at };
    } catch (err) {
      this.fail(err);
      throw err;
    }
  }

  /** Recent commits on the configured branch — used by the settings panel. */
  async commits(limit = 5): Promise<{ sha: string; message: string; date: string }[]> {
    const cfg = await this.requireConfig();
    const res = await this.gh(
      `${GH_API}/repos/${cfg.repo}/commits?sha=${encodeURIComponent(cfg.branch ?? 'main')}&per_page=${Math.max(1, Math.min(limit, 30))}`,
    );
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) return [];
    return data
      .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
      .map((c) => {
        const commit = (c.commit ?? {}) as { message?: unknown; author?: { date?: unknown } };
        return {
          sha: typeof c.sha === 'string' ? c.sha : '',
          message: typeof commit.message === 'string' ? commit.message : '',
          date: typeof commit.author?.date === 'string' ? commit.author.date : '',
        };
      });
  }

  private async reindex(path: string): Promise<void> {
    if (extensionOf(path) !== 'md') return;
    try {
      await this.ctx.index.updateFile(path);
    } catch {
      // Index rebuild is best effort; the file is already on disk.
    }
  }
}

export class StubProvider implements SyncProvider {
  private config: StoredConfig | null = null;
  private statusState: SyncStatus = { state: 'idle' };
  private loaded = false;

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly ctx: ProviderCtx,
  ) {}

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.config = await this.ctx.configs.get(this.id);
    const state = await this.ctx.states.get(this.id);
    if (state.lastSync) this.statusState = { state: 'idle', lastSync: state.lastSync };
    this.loaded = true;
  }

  async status(): Promise<SyncStatus> {
    await this.ensureLoaded();
    return { ...this.statusState };
  }

  async connect(config: SyncConfig): Promise<void> {
    await this.ensureLoaded();
    const next: StoredConfig = {
      repo: config.repo?.trim() || undefined,
      branch: config.branch?.trim() || undefined,
      endpoint: config.endpoint?.trim() || undefined,
      path: normalizeRepoPath(config.path) || undefined,
    };
    await this.ctx.configs.set(this.id, next);
    this.config = next;
    this.statusState = { state: 'idle', lastSync: this.statusState.lastSync };
    this.ctx.onActive(this.id);
  }

  async disconnect(): Promise<void> {
    await this.ensureLoaded();
    await this.ctx.configs.clear(this.id);
    await this.ctx.states.clear(this.id);
    this.ctx.tokens.clear(this.id);
    this.config = null;
    this.statusState = { state: 'idle' };
  }

  async pull(): Promise<SyncResult> {
    throw new VaultError('NOT_IMPLEMENTED', `sync: ${this.name} provider is not implemented in v1`);
  }

  async push(): Promise<SyncResult> {
    throw new VaultError('NOT_IMPLEMENTED', `sync: ${this.name} provider is not implemented in v1`);
  }
}

// ───────────────────────────── service ────────────────────────────────

export function createSyncService(
  platform: Platform,
  vault: VaultService,
  index: IndexService,
  options: SyncServiceOptions = {},
): SyncServiceExt {
  const storage = platform.storage;
  const configs = new ConfigStore(storage);
  const states = new StateStore(storage);
  const tokens = createTokenStore();
  const now = options.now ?? (() => Date.now());
  const fetchImpl: FetchLike =
    options.fetch ??
    ((input, init) => {
      const fn = typeof fetch === 'function' ? fetch : null;
      if (!fn) {
        return Promise.reject(new VaultError('IO', 'sync: fetch is not available in this runtime'));
      }
      return fn(input, init);
    });

  const listeners = new Set<(status: SyncStatus) => void>();
  let state: SyncState = { activeProvider: null, status: { state: 'idle' } };

  function publish(status: SyncStatus): void {
    state = { ...state, status };
    options.events?.emit('sync:status', status);
    for (const cb of listeners) {
      try {
        cb(status);
      } catch {
        // Listener errors never break a sync.
      }
    }
  }

  const ctx: ProviderCtx = {
    storage,
    vault,
    index,
    configs,
    states,
    tokens,
    fetch: fetchImpl,
    now,
    onStatus: publish,
    onActive: (providerId) => {
      state = { ...state, activeProvider: providerId };
    },
  };

  const list: SyncProvider[] = [
    new GitHubProvider(ctx),
    new StubProvider('own-server', 'Own server', ctx),
    new StubProvider('google-drive', 'Google Drive', ctx),
    new StubProvider('dropbox', 'Dropbox', ctx),
  ];

  return {
    providers() {
      return [...list];
    },

    register(provider) {
      const at = list.findIndex((p) => p.id === provider.id);
      if (at === -1) list.push(provider);
      else list[at] = provider;
    },

    async syncNow(providerId) {
      const provider = list.find((p) => p.id === providerId);
      if (!provider) throw new VaultError('NOT_FOUND', `sync: unknown provider "${providerId}"`);
      state = { ...state, activeProvider: providerId };
      publish({ state: 'syncing', message: `sync ${provider.name}` });
      try {
        const pulled = await provider.pull();
        const pushed = await provider.push();
        const result: SyncResult = {
          pulled: pulled.pulled,
          pushed: pushed.pushed,
          conflicts: [...new Set([...pulled.conflicts, ...pushed.conflicts])],
          at: new Date(now()).toISOString(),
        };
        const lastSync = result.at;
        state = { ...state, lastResult: result };
        publish({ state: 'idle', lastSync });
        return result;
      } catch (err) {
        publish({
          state: isOffline(err) ? 'offline' : 'error',
          lastSync: state.status.lastSync,
          message: messageOf(err),
        });
        throw err;
      }
    },

    getState() {
      return { ...state, status: { ...state.status } };
    },

    getConfig(providerId) {
      return configs.get(providerId);
    },

    hasToken(providerId) {
      return tokens.get(providerId) !== null;
    },

    onStatus(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}
