// VaultService: the only write path into a vault. Mutations are observed from the
// StorageAdapter watcher, so external and internal changes arrive through one door.

import { VaultError } from './types';
import type { StorageAdapter, VaultChange, VaultNode, VaultService } from './types';
import {
  basename,
  compareVaultEntries,
  dirname,
  isIgnoredPath,
  joinPath,
  normalizeVaultPath,
} from './utils';

export class VaultServiceImpl implements VaultService {
  private listeners = new Set<(event: VaultChange) => void>();
  private watching = false;

  constructor(
    private readonly storage: StorageAdapter,
    private readonly onOpened?: () => Promise<void> | void,
  ) {}

  async open(root: string): Promise<void> {
    await this.storage.init(root);
    if (!this.watching) {
      this.storage.watch((event) => {
        if (isIgnoredPath(event.path)) return;
        this.emit(event);
      });
      this.watching = true;
    }
    if (this.onOpened) await this.onOpened();
  }

  root(): string {
    return this.storage.root();
  }

  async tree(): Promise<VaultNode[]> {
    return this.readDir('');
  }

  async read(path: string): Promise<string> {
    const normalized = normalizeVaultPath(path);
    return this.storage.readText(normalized);
  }

  async write(path: string, content: string): Promise<void> {
    const normalized = normalizeVaultPath(path);
    if (normalized === '') throw new VaultError('IO', 'Cannot write to the vault root');
    const parent = dirname(normalized);
    if (parent) await this.storage.mkdir(parent);
    await this.storage.writeText(normalized, content);
  }

  async create(path: string, content = ''): Promise<void> {
    const normalized = normalizeVaultPath(path);
    if (normalized === '') throw new VaultError('IO', 'Cannot create the vault root');
    if (await this.exists(normalized)) {
      throw new VaultError('ALREADY_EXISTS', `Path already exists: ${path}`);
    }
    await this.write(normalized, content);
  }

  async rename(from: string, to: string): Promise<void> {
    const source = normalizeVaultPath(from);
    const target = normalizeVaultPath(to);
    if (!source || !target) throw new VaultError('IO', 'Cannot rename the vault root');
    if ((await this.storage.stat(source)) === null) {
      throw new VaultError('NOT_FOUND', `Path not found: ${from}`);
    }
    if (await this.exists(target)) {
      throw new VaultError('ALREADY_EXISTS', `Path already exists: ${to}`);
    }
    const parent = dirname(target);
    if (parent) await this.storage.mkdir(parent);
    await this.storage.rename(source, target);
  }

  async trash(path: string): Promise<void> {
    const normalized = normalizeVaultPath(path);
    if (!normalized) throw new VaultError('IO', 'Cannot trash the vault root');
    const stat = await this.storage.stat(normalized);
    if (!stat) throw new VaultError('NOT_FOUND', `Path not found: ${path}`);

    await this.storage.mkdir('.trash');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let target = joinPath('.trash', `${stamp}-${basename(normalized)}`);
    let suffix = 1;
    while (await this.exists(target)) {
      target = joinPath('.trash', `${stamp}-${suffix}-${basename(normalized)}`);
      suffix += 1;
    }
    await this.storage.rename(normalized, target);
  }

  on(event: 'change', cb: (e: VaultChange) => void): () => void {
    if (event !== 'change') return () => undefined;
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  // ───────────────────────────── internals ─────────────────────────────

  /**
   * Проверка существования через листинг родителя, а не stat().
   * На Android нативный stat() логирует NOT_FOUND в консоль даже когда
   * отсутствие файла — нормальный ответ. Листинг такой шум не даёт.
   */
  private async exists(path: string): Promise<boolean> {
    const parent = dirname(path);
    try {
      const entries = await this.storage.list(parent);
      return entries.some((entry) => entry.path === path);
    } catch (error) {
      if (error instanceof VaultError && error.code === 'NOT_FOUND') return false;
      throw error;
    }
  }

  private async readDir(dir: string): Promise<VaultNode[]> {
    let entries;
    try {
      entries = await this.storage.list(dir);
    } catch (error) {
      if (error instanceof VaultError && error.code === 'NOT_FOUND') return [];
      throw error;
    }
    const visible = entries.filter((entry) => !isIgnoredPath(entry.path));
    visible.sort((a, b) => compareVaultEntries({ name: basename(a.path), isDir: a.isDir }, { name: basename(b.path), isDir: b.isDir }));
    const nodes: VaultNode[] = [];
    for (const entry of visible) {
      const node: VaultNode = {
        path: entry.path,
        name: basename(entry.path),
        isDir: entry.isDir,
      };
      if (entry.isDir) node.children = await this.readDir(entry.path);
      nodes.push(node);
    }
    return nodes;
  }

  private emit(event: VaultChange): void {
    for (const cb of [...this.listeners]) {
      try {
        cb(event);
      } catch (error) {
        console.error('[vaultnote] vault listener failed', error);
      }
    }
  }
}
