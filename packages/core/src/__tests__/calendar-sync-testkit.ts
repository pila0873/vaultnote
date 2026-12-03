// In-memory Platform / Vault / Index doubles for calendar + sync tests.
// Not a production adapter: no timestamps, no watchers, no persistence.

import type {
  FileStat,
  IndexService,
  NotificationAdapter,
  Platform,
  StorageAdapter,
  StorageEvent,
  VaultChange,
  VaultNode,
  VaultService,
} from '../types';
import { VaultError } from '../types';

// ───────────────────────────── storage ────────────────────────────────

export interface MemoryStorage extends StorageAdapter {
  files: Map<string, string>;
  dirs: Set<string>;
}

function parentOf(path: string): string {
  const at = path.lastIndexOf('/');
  return at === -1 ? '' : path.slice(0, at);
}

export function createMemoryStorage(): MemoryStorage {
  const files = new Map<string, string>();
  const dirs = new Set<string>(['']);
  const listeners = new Set<(evt: StorageEvent) => void>();

  const mkdirp = (path: string): void => {
    let current = '';
    for (const part of path.split('/').filter(Boolean)) {
      current = current ? `${current}/${part}` : part;
      dirs.add(current);
    }
  };

  const storage: MemoryStorage = {
    kind: 'browser',
    files,
    dirs,
    async init() {},
    root() {
      return '/memory-vault';
    },
    async readText(path) {
      const value = files.get(path);
      if (value === undefined) throw new VaultError('NOT_FOUND', `storage: ${path} not found`);
      return value;
    },
    async readBinary(path) {
      return new TextEncoder().encode(await storage.readText(path));
    },
    async writeText(path, data) {
      mkdirp(parentOf(path));
      files.set(path, data);
      for (const cb of listeners) cb({ type: 'update', path });
    },
    async writeBinary(path, data) {
      await storage.writeText(path, new TextDecoder().decode(data));
    },
    async remove(path) {
      files.delete(path);
      for (const cb of listeners) cb({ type: 'delete', path });
    },
    async rename(from, to) {
      const value = files.get(from);
      if (value === undefined) throw new VaultError('NOT_FOUND', `storage: ${from} not found`);
      files.delete(from);
      mkdirp(parentOf(to));
      files.set(to, value);
    },
    async mkdir(path) {
      mkdirp(path);
    },
    async list(dir) {
      const prefix = dir ? `${dir.replace(/\/+$/, '')}/` : '';
      const out: FileStat[] = [];
      const seen = new Set<string>();
      for (const path of files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf('/');
        const child = slash === -1 ? path : `${prefix}${rest.slice(0, slash)}`;
        if (seen.has(child)) continue;
        seen.add(child);
        const isDir = slash !== -1;
        out.push({
          path: child,
          isDir,
          size: isDir ? 0 : new TextEncoder().encode(files.get(child) ?? '').length,
          mtime: 0,
        });
      }
      return out;
    },
    async stat(path) {
      const value = files.get(path);
      if (value !== undefined) {
        return { path, isDir: false, size: new TextEncoder().encode(value).length, mtime: 0 };
      }
      return dirs.has(path) ? { path, isDir: true, size: 0, mtime: 0 } : null;
    },
    watch(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
  return storage;
}

// ───────────────────────────── vault ──────────────────────────────────

type MutableVault = VaultService & { files: Map<string, string> };

function buildTree(paths: string[]): VaultNode[] {
  const roots: VaultNode[] = [];
  for (const path of [...paths].sort()) {
    const parts = path.split('/');
    let level = roots;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const isFile = i === parts.length - 1;
      let node = level.find((n) => n.name === part);
      if (!node) {
        node = {
          path: parts.slice(0, i + 1).join('/'),
          name: part,
          isDir: !isFile,
          children: isFile ? undefined : [],
        };
        level.push(node);
      }
      if (!isFile) level = node.children ?? (node.children = []);
    }
  }
  return roots;
}

export function createMemoryVault(initial: Record<string, string> = {}): MutableVault {
  const files = new Map<string, string>(Object.entries(initial));
  const listeners = new Set<(evt: VaultChange) => void>();
  const emit = (type: VaultChange['type'], path: string): void => {
    for (const cb of listeners) cb({ type, path });
  };

  const vault: MutableVault = {
    files,
    async open() {},
    root() {
      return '/memory-vault';
    },
    async tree() {
      return buildTree([...files.keys()]);
    },
    async read(path) {
      const value = files.get(path);
      if (value === undefined) throw new VaultError('NOT_FOUND', `vault: ${path} not found`);
      return value;
    },
    async write(path, content) {
      files.set(path, content);
      emit('update', path);
    },
    async create(path, content = '') {
      if (files.has(path)) throw new VaultError('ALREADY_EXISTS', `vault: ${path} already exists`);
      files.set(path, content);
      emit('create', path);
    },
    async rename(from, to) {
      const value = files.get(from);
      if (value === undefined) throw new VaultError('NOT_FOUND', `vault: ${from} not found`);
      files.delete(from);
      files.set(to, value);
      emit('delete', from);
      emit('create', to);
    },
    async trash(path) {
      if (!files.delete(path)) throw new VaultError('NOT_FOUND', `vault: ${path} not found`);
      emit('delete', path);
    },
    on(_event, cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
  return vault;
}

// ───────────────────────────── index ──────────────────────────────────

export function createMemoryIndex(onUpdate?: (path: string) => void): IndexService {
  return {
    async rebuild() {},
    async updateFile(path) {
      onUpdate?.(path);
    },
    async removeFile() {},
    getNote() {
      return null;
    },
    getAllNotes() {
      return [];
    },
    getBacklinks() {
      return [];
    },
    getUnlinkedMentions() {
      return [];
    },
    getTags() {
      return [];
    },
    getNotesByTag() {
      return [];
    },
    getBrokenLinks() {
      return [];
    },
  };
}

// ───────────────────────────── platform ───────────────────────────────

export interface ScheduledNotification {
  id: string;
  title: string;
  body: string;
  at: string;
}

export interface NotificationMock {
  adapter: NotificationAdapter;
  scheduled: Map<string, ScheduledNotification>;
  permission: { granted: boolean };
}

export function createMemoryNotifications(): NotificationMock {
  const scheduled = new Map<string, ScheduledNotification>();
  const permission = { granted: true };
  const adapter: NotificationAdapter = {
    async requestPermission() {
      return permission.granted;
    },
    async schedule(n) {
      scheduled.set(n.id, { ...n });
    },
    async cancel(id) {
      scheduled.delete(id);
    },
    async listScheduled() {
      return [...scheduled.keys()];
    },
  };
  return { adapter, scheduled, permission };
}

export interface PlatformHarness {
  platform: Platform;
  storage: MemoryStorage;
  notifications: NotificationMock;
}

export function createPlatformHarness(): PlatformHarness {
  const storage = createMemoryStorage();
  const notifications = createMemoryNotifications();
  const platform: Platform = {
    kind: 'browser',
    storage,
    notifications: notifications.adapter,
    async openExternal() {},
    async appDataDir() {
      return '/app-data';
    },
  };
  return { platform, storage, notifications };
}
