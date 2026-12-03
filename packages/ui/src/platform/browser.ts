// Browser-платформа: StorageAdapter в памяти + уведомления-заглушки.
// Используется для dev и для mock-ядра. Ничего не пишет на диск.

import type {
  FileStat,
  NotificationAdapter,
  Platform,
  StorageAdapter,
  StorageEvent,
} from '@vaultnote/core';
import { DEMO_FOLDERS, DEMO_VAULT, DEMO_VAULT_ROOT } from '../mock/demoVault';

interface MemFile {
  data: string | Uint8Array;
  mtime: number;
}

export function normalizePath(input: string): string {
  return input
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part.length > 0 && part !== '.')
    .join('/');
}

function dirname(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

function parentChain(path: string): string[] {
  const parts = normalizePath(path).split('/').filter(Boolean);
  const out: string[] = [];
  for (let i = 1; i < parts.length; i += 1) out.push(parts.slice(0, i).join('/'));
  return out;
}

/** In-memory файловая система с демо-vault. Сбрасывается при перезагрузке. */
export class MemoryStorageAdapter implements StorageAdapter {
  readonly kind = 'browser' as const;

  private readonly files = new Map<string, MemFile>();
  private readonly folders = new Set<string>();
  private readonly watchers = new Set<(evt: StorageEvent) => void>();
  private rootPath = '';
  private seeded = false;

  async init(root: string): Promise<void> {
    this.rootPath = normalizePath(root) || DEMO_VAULT_ROOT;
    if (!this.seeded) {
      this.seeded = true;
      this.seed();
    }
  }

  root(): string {
    return this.rootPath;
  }

  async readText(path: string): Promise<string> {
    const file = this.files.get(normalizePath(path));
    if (!file) throw new Error(`readText: no such file "${path}"`);
    return typeof file.data === 'string' ? file.data : new TextDecoder().decode(file.data);
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const file = this.files.get(normalizePath(path));
    if (!file) throw new Error(`readBinary: no such file "${path}"`);
    return typeof file.data === 'string' ? new TextEncoder().encode(file.data) : file.data;
  }

  async writeText(path: string, data: string): Promise<void> {
    this.put(path, data);
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    this.put(path, data);
  }

  async remove(path: string): Promise<void> {
    const target = normalizePath(path);
    const removed: string[] = [];
    for (const key of this.files.keys()) {
      if (key === target || key.startsWith(`${target}/`)) {
        this.files.delete(key);
        removed.push(key);
      }
    }
    for (const folder of [...this.folders]) {
      if (folder === target || folder.startsWith(`${target}/`)) this.folders.delete(folder);
    }
    for (const key of removed) this.emit({ type: 'delete', path: key });
  }

  async rename(from: string, to: string): Promise<void> {
    const src = normalizePath(from);
    const dst = normalizePath(to);
    if (src === dst) return;

    const fileMoves: Array<[string, string]> = [];
    for (const key of [...this.files.keys()]) {
      if (key === src) fileMoves.push([key, dst]);
      else if (key.startsWith(`${src}/`)) fileMoves.push([key, `${dst}${key.slice(src.length)}`]);
    }
    for (const [from, to] of fileMoves) {
      const value = this.files.get(from);
      if (!value) continue;
      this.files.delete(from);
      this.files.set(to, value);
    }

    const folderMoves: Array<[string, string]> = [];
    for (const folder of [...this.folders]) {
      if (folder === src) folderMoves.push([folder, dst]);
      else if (folder.startsWith(`${src}/`)) {
        folderMoves.push([folder, `${dst}${folder.slice(src.length)}`]);
      }
    }
    for (const [from, to] of folderMoves) {
      this.folders.delete(from);
      this.folders.add(to);
    }

    this.ensureParents(dst);
    for (const [, next] of fileMoves) this.emit({ type: 'create', path: next });
  }

  async mkdir(path: string): Promise<void> {
    const target = normalizePath(path);
    if (!target) return;
    this.ensureParents(target);
    this.folders.add(target);
  }

  async list(dir: string): Promise<FileStat[]> {
    const target = normalizePath(dir);
    const out: FileStat[] = [];

    for (const [path, file] of this.files) {
      if (dirname(path) !== target) continue;
      out.push({ path, isDir: false, size: byteLength(file.data), mtime: file.mtime });
    }
    for (const folder of this.folders) {
      if (!folder || dirname(folder) !== target) continue;
      out.push({ path: folder, isDir: true, size: 0, mtime: 0 });
    }
    out.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.path.localeCompare(b.path, 'ru');
    });
    return out;
  }

  async stat(path: string): Promise<FileStat | null> {
    const target = normalizePath(path);
    const file = this.files.get(target);
    if (file) {
      return { path: target, isDir: false, size: byteLength(file.data), mtime: file.mtime };
    }
    if (this.folders.has(target) || target === '') {
      return { path: target, isDir: true, size: 0, mtime: 0 };
    }
    return null;
  }

  watch(cb: (evt: StorageEvent) => void): () => void {
    this.watchers.add(cb);
    return () => {
      this.watchers.delete(cb);
    };
  }

  // ── internals ────────────────────────────────────────────────────────────

  private put(path: string, data: string | Uint8Array): void {
    const target = normalizePath(path);
    if (!target) throw new Error('write: empty path');
    const existed = this.files.has(target);
    this.ensureParents(target);
    this.files.set(target, { data, mtime: Date.now() });
    this.emit({ type: existed ? 'update' : 'create', path: target });
  }

  private ensureParents(path: string): void {
    for (const folder of parentChain(path)) this.folders.add(folder);
  }

  private emit(evt: StorageEvent): void {
    for (const watcher of this.watchers) watcher(evt);
  }

  private seed(): void {
    for (const folder of DEMO_FOLDERS) {
      this.ensureParents(folder);
      this.folders.add(folder);
    }
    const base = Date.now() - DEMO_FOLDERS.length * 60_000;
    let i = 0;
    for (const [path, content] of Object.entries(DEMO_VAULT)) {
      this.files.set(normalizePath(path), { data: content, mtime: base + i * 1000 });
      i += 1;
    }
  }
}

function byteLength(data: string | Uint8Array): number {
  return typeof data === 'string' ? new TextEncoder().encode(data).length : data.byteLength;
}

class BrowserNotifications implements NotificationAdapter {
  private readonly scheduled = new Map<string, { title: string; body: string; at: string }>();

  async requestPermission(): Promise<boolean> {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    try {
      return (await Notification.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }

  async schedule(n: { id: string; title: string; body: string; at: string }): Promise<void> {
    this.scheduled.set(n.id, { title: n.title, body: n.body, at: n.at });
  }

  async cancel(id: string): Promise<void> {
    this.scheduled.delete(id);
  }

  async listScheduled(): Promise<string[]> {
    return [...this.scheduled.keys()];
  }
}

export function createBrowserPlatform(): Platform {
  return {
    kind: 'browser',
    storage: new MemoryStorageAdapter(),
    notifications: new BrowserNotifications(),
    async openExternal(target: string): Promise<void> {
      if (typeof window !== 'undefined') window.open(target, '_blank', 'noopener,noreferrer');
    },
    async pickVaultFolder(): Promise<string | null> {
      return null;
    },
    async appDataDir(): Promise<string> {
      return 'browser://appdata';
    },
  };
}

/** Демо-корень, который открывает UI на старте. */
export const BROWSER_VAULT_ROOT = DEMO_VAULT_ROOT;
