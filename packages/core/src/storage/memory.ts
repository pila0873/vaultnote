// In-memory StorageAdapter for tests, SSR and the browser mock shell.
// Directories are derived from file paths plus explicitly created empty dirs.

import { VaultError } from '../types';
import type { FileStat, StorageAdapter, StorageEvent } from '../types';
import { basename, dirname, joinPath, normalizeVaultPath } from '../utils';

interface MemoryFile {
  data: Uint8Array;
  mtime: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class MemoryStorageAdapter implements StorageAdapter {
  readonly kind = 'browser' as const;

  private files = new Map<string, MemoryFile>();
  private dirs = new Set<string>(['']);
  private listeners = new Set<(evt: StorageEvent) => void>();
  private rootPath = '';
  private lastMtime = 0;

  async init(root: string): Promise<void> {
    this.rootPath = root;
  }

  root(): string {
    return this.rootPath;
  }

  /** Test/demo helper: load many text files without going through writeText. */
  seed(entries: Record<string, string>): void {
    for (const [path, content] of Object.entries(entries)) {
      const normalized = normalizeVaultPath(path);
      this.ensureParents(normalized);
      this.files.set(normalized, { data: encoder.encode(content), mtime: this.nextMtime() });
    }
  }

  /** Drop all files, directories and listeners. */
  reset(): void {
    this.files.clear();
    this.dirs = new Set(['']);
    this.listeners.clear();
    this.rootPath = '';
    this.lastMtime = 0;
  }

  async readText(path: string): Promise<string> {
    const normalized = this.requireFile(path);
    return decoder.decode(this.files.get(normalized)!.data);
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const normalized = this.requireFile(path);
    return new Uint8Array(this.files.get(normalized)!.data);
  }

  async writeText(path: string, data: string): Promise<void> {
    this.writeBytes(path, encoder.encode(data));
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    this.writeBytes(path, new Uint8Array(data));
  }

  async remove(path: string): Promise<void> {
    const normalized = this.normalize(path);
    if (this.files.has(normalized)) {
      this.files.delete(normalized);
      this.emit({ type: 'delete', path: normalized });
      return;
    }
    if (this.isDirectory(normalized)) {
      const prefix = normalized === '' ? '' : `${normalized}/`;
      for (const filePath of [...this.files.keys()]) {
        if (filePath.startsWith(prefix)) this.files.delete(filePath);
      }
      for (const dir of [...this.dirs]) {
        if (dir === normalized || dir.startsWith(prefix)) this.dirs.delete(dir);
      }
      this.dirs.delete(normalized);
      this.emit({ type: 'delete', path: normalized });
      return;
    }
    throw new VaultError('NOT_FOUND', `Path not found: ${path}`);
  }

  async rename(from: string, to: string): Promise<void> {
    const source = this.normalize(from);
    const target = this.normalize(to);
    if (source === target) return;

    const file = this.files.get(source);
    if (file) {
      if (this.exists(target)) {
        throw new VaultError('ALREADY_EXISTS', `Path already exists: ${to}`);
      }
      this.files.delete(source);
      this.ensureParents(target);
      this.files.set(target, file);
      this.emit({ type: 'delete', path: source });
      this.emit({ type: 'create', path: target });
      return;
    }

    if (this.isDirectory(source)) {
      if (this.exists(target)) {
        throw new VaultError('ALREADY_EXISTS', `Path already exists: ${to}`);
      }
      const prefix = source === '' ? '' : `${source}/`;
      const newDirs = new Set<string>();
      for (const dir of [...this.dirs]) {
        if (dir === source) continue;
        if (dir.startsWith(prefix)) {
          this.dirs.delete(dir);
          newDirs.add(joinPath(target, dir.slice(prefix.length)));
        }
      }
      for (const [path, value] of [...this.files.entries()]) {
        if (path.startsWith(prefix)) {
          this.files.delete(path);
          const moved = joinPath(target, path.slice(prefix.length));
          this.files.set(moved, value);
          this.emit({ type: 'delete', path });
          this.emit({ type: 'create', path: moved });
        }
      }
      this.dirs.delete(source);
      this.ensureParents(target);
      this.dirs.add(target);
      for (const dir of newDirs) this.dirs.add(dir);
      this.emit({ type: 'delete', path: source });
      this.emit({ type: 'create', path: target });
      return;
    }

    throw new VaultError('NOT_FOUND', `Path not found: ${from}`);
  }

  async mkdir(path: string): Promise<void> {
    const normalized = this.normalize(path);
    if (this.files.has(normalized)) {
      throw new VaultError('ALREADY_EXISTS', `File already exists: ${path}`);
    }
    this.ensureParents(normalized);
    this.dirs.add(normalized);
  }

  async list(dir: string): Promise<FileStat[]> {
    const normalized = this.normalize(dir);
    if (!this.isDirectory(normalized)) {
      throw new VaultError('NOT_FOUND', `Directory not found: ${dir}`);
    }
    const prefix = normalized === '' ? '' : `${normalized}/`;
    const seen = new Map<string, FileStat>();

    for (const [path, file] of this.files) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash === -1) {
        seen.set(rest, {
          path,
          isDir: false,
          size: file.data.byteLength,
          mtime: file.mtime,
        });
      } else {
        const name = rest.slice(0, slash);
        const childPath = `${prefix}${name}`;
        if (!seen.has(name)) {
          seen.set(name, { path: childPath, isDir: true, size: 0, mtime: 0 });
        }
      }
    }

    for (const child of this.childDirs(normalized)) {
      const name = basename(child);
      if (!seen.has(name)) {
        seen.set(name, { path: child, isDir: true, size: 0, mtime: 0 });
      }
    }

    return [...seen.values()];
  }

  async stat(path: string): Promise<FileStat | null> {
    const normalized = this.normalize(path);
    const file = this.files.get(normalized);
    if (file) {
      return { path: normalized, isDir: false, size: file.data.byteLength, mtime: file.mtime };
    }
    if (this.isDirectory(normalized)) {
      return { path: normalized, isDir: true, size: 0, mtime: 0 };
    }
    return null;
  }

  watch(cb: (evt: StorageEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  // ───────────────────────────── internals ─────────────────────────────

  private writeBytes(path: string, data: Uint8Array): void {
    const normalized = this.normalize(path);
    if (normalized === '') throw new VaultError('IO', 'Cannot write to the vault root');
    if (this.isDirectory(normalized)) {
      throw new VaultError('ALREADY_EXISTS', `Directory already exists: ${path}`);
    }
    const existed = this.files.has(normalized);
    this.ensureParents(normalized);
    this.files.set(normalized, { data, mtime: this.nextMtime() });
    this.emit({ type: existed ? 'update' : 'create', path: normalized });
  }

  private requireFile(path: string): string {
    const normalized = this.normalize(path);
    if (!this.files.has(normalized)) {
      throw new VaultError('NOT_FOUND', `File not found: ${path}`);
    }
    return normalized;
  }

  private exists(path: string): boolean {
    return this.files.has(path) || this.isDirectory(path);
  }

  private isDirectory(path: string): boolean {
    if (path === '' || this.dirs.has(path)) return true;
    const prefix = `${path}/`;
    for (const filePath of this.files.keys()) {
      if (filePath.startsWith(prefix)) return true;
    }
    for (const dir of this.dirs) {
      if (dir.startsWith(prefix)) return true;
    }
    return false;
  }

  private childDirs(parent: string): string[] {
    const prefix = parent === '' ? '' : `${parent}/`;
    const result = new Set<string>();
    const consider = (path: string) => {
      if (path === parent || !path.startsWith(prefix)) return;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      const name = slash === -1 ? rest : rest.slice(0, slash);
      if (name) result.add(`${prefix}${name}`);
    };
    for (const dir of this.dirs) consider(dir);
    for (const filePath of this.files.keys()) consider(filePath);
    result.delete(parent);
    return [...result];
  }

  private ensureParents(path: string): void {
    const dir = dirname(path);
    if (!dir) return;
    const parts = dir.split('/');
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (this.files.has(current)) {
        throw new VaultError('ALREADY_EXISTS', `File blocks directory: ${current}`);
      }
      this.dirs.add(current);
    }
  }

  private normalize(path: string): string {
    return normalizeVaultPath(path);
  }

  private nextMtime(): number {
    const now = Date.now();
    this.lastMtime = now > this.lastMtime ? now : this.lastMtime + 1;
    return this.lastMtime;
  }

  private emit(event: StorageEvent): void {
    for (const cb of [...this.listeners]) {
      try {
        cb(event);
      } catch (error) {
        console.error('[vaultnote] storage watcher failed', error);
      }
    }
  }
}
