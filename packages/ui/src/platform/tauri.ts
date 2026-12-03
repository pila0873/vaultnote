// Tauri 2 platform: every disk operation goes through the Rust shell commands in
// apps/desktop/src-tauri. Relative POSIX paths are the only paths crossing the bridge.

import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { VaultError } from '@vaultnote/core';
import type {
  FileStat,
  NotificationAdapter,
  Platform,
  StorageAdapter,
  StorageEvent,
  VaultErrorCode,
} from '@vaultnote/core';

const ERROR_CODES: VaultErrorCode[] = [
  'NOT_FOUND',
  'ALREADY_EXISTS',
  'IO',
  'PARSE',
  'UNSUPPORTED',
  'NOT_IMPLEMENTED',
  'SYNC_CONFLICT',
];

function toVaultError(error: unknown): VaultError {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : String(error);
  const match = /^(NOT_FOUND|ALREADY_EXISTS|IO|PARSE|UNSUPPORTED|NOT_IMPLEMENTED|SYNC_CONFLICT):\s*(.*)$/s.exec(
    message,
  );
  if (match) {
    const code = match[1] as VaultErrorCode;
    return new VaultError(ERROR_CODES.includes(code) ? code : 'IO', match[2] || message, error);
  }
  return new VaultError('IO', message, error);
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw toVaultError(error);
  }
}

export class TauriStorageAdapter implements StorageAdapter {
  readonly kind = 'tauri' as const;
  private rootPath = '';

  async init(root: string): Promise<void> {
    this.rootPath = await call<string>('vault_init', { root });
  }

  root(): string {
    return this.rootPath;
  }

  async readText(path: string): Promise<string> {
    return call<string>('fs_read', { path });
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const bytes = await call<number[]>('fs_read_binary', { path });
    return Uint8Array.from(bytes);
  }

  async writeText(path: string, data: string): Promise<void> {
    await call<void>('fs_write', { path, data });
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    await call<void>('fs_write_binary', { path, data: Array.from(data) });
  }

  async remove(path: string): Promise<void> {
    await call<void>('fs_remove', { path });
  }

  async rename(from: string, to: string): Promise<void> {
    await call<void>('fs_rename', { from, to });
  }

  async mkdir(path: string): Promise<void> {
    await call<void>('fs_mkdir', { path });
  }

  async list(dir: string): Promise<FileStat[]> {
    return call<FileStat[]>('fs_list', { dir });
  }

  async stat(path: string): Promise<FileStat | null> {
    return call<FileStat | null>('fs_stat', { path });
  }

  watch(cb: (evt: StorageEvent) => void): () => void {
    let closed = false;
    let unlisten: UnlistenFn | null = null;

    void listen<StorageEvent>('vault:fs', (event) => {
      cb(event.payload);
    })
      .then((stop) => {
        if (closed) stop();
        else unlisten = stop;
      })
      .catch((error: unknown) => {
        console.error('[vaultnote] failed to subscribe to vault:fs', error);
      });

    return () => {
      closed = true;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  }
}

interface ScheduledNotification {
  title: string;
  body: string;
  at: string;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * In-webview scheduler. Fires a Web Notification when the webview supports it;
 * OS-level scheduling on desktop is out of scope for M3 (Android uses Capacitor).
 */
export class TauriNotificationAdapter implements NotificationAdapter {
  private scheduled = new Map<string, ScheduledNotification>();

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
    this.cancelTimer(n.id);
    const delay = Math.max(0, Date.parse(n.at) - Date.now());
    const timer = setTimeout(() => {
      this.scheduled.delete(n.id);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(n.title, { body: n.body });
        } catch (error) {
          console.error('[vaultnote] notification failed', error);
        }
      }
    }, delay);
    this.scheduled.set(n.id, { ...n, timer });
  }

  async cancel(id: string): Promise<void> {
    this.cancelTimer(id);
  }

  async listScheduled(): Promise<string[]> {
    return [...this.scheduled.keys()];
  }

  private cancelTimer(id: string): void {
    const entry = this.scheduled.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.scheduled.delete(id);
  }
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function createTauriPlatform(): Platform {
  return {
    kind: 'tauri',
    storage: new TauriStorageAdapter(),
    notifications: new TauriNotificationAdapter(),
    async openExternal(target: string): Promise<void> {
      await call<void>('open_external', { target });
    },
    async pickVaultFolder(): Promise<string | null> {
      return call<string | null>('pick_vault_folder');
    },
    async appDataDir(): Promise<string> {
      return call<string>('app_data_dir');
    },
  };
}
