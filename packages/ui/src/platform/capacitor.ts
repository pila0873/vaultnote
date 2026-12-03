/**
 * Capacitor (Android) platform adapter.
 *
 * Реализует `Platform` из `@vaultnote/core`:
 *   - StorageAdapter   → @capacitor/filesystem, Directory.Data (app-private vault)
 *   - NotificationAdapter → @capacitor/local-notifications (exact alarm, Android 13 permission)
 *   - openExternal     → @capacitor-community/file-opener, fallback @capacitor/share
 *   - pickVaultFolder  → SAF через file-picker, если плагин есть в сборке, иначе `null`
 *   - appDataDir       → абсолютный путь Directory.Data
 *
 * Инварианты адаптера:
 *   1. Все пути снаружи — относительные, POSIX, без ведущего слеша и без `..`.
 *      Абсолютные пути и схемы (`content://`, `file://`) в `init()` отвергаются:
 *      vault на Android живёт только в app-private, иначе StorageAdapter не может
 *      его читать штатным Filesystem API.
 *   2. Любая ошибка плагина транслируется в `VaultError` с кодом из контракта.
 *   3. Ошибки не глотаются: `null` возвращает только `stat()` (по контракту) и
 *      `pickVaultFolder()`, когда SAF-плагина нет.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { FileInfo } from '@capacitor/filesystem';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { FileOpener } from '@capacitor-community/file-opener';

import type {
  FileStat,
  NotificationAdapter,
  Platform,
  StorageAdapter,
  StorageEvent,
} from '@vaultnote/core';
import { VaultError } from '@vaultnote/core';

// ─────────────────────────────── константы ────────────────────────────

/** Значение по умолчанию: `<app files>/vaultnote/vault`. */
export const DEFAULT_VAULT_DIR = 'vaultnote/vault';

/** Канал уведомлений напоминаний календаря. */
export const DEFAULT_CHANNEL_ID = 'vaultnote-reminders';

/** Коды ошибок плагина filesystem (формат `OS-PLUG-FILE-XXXX`). */
const FILE_CODE_NOT_FOUND = 'OS-PLUG-FILE-0008';
const FILE_CODE_ALREADY_EXISTS = 'OS-PLUG-FILE-0009';

/** Верхняя граница обхода для watch(): защита от гигантских/зацикленных деревьев. */
const WATCH_MAX_DEPTH = 16;
const WATCH_MAX_ENTRIES = 20_000;

const MIME_BY_EXT: Record<string, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
};

// ─────────────────────────────── ошибки ───────────────────────────────

interface PluginFailure {
  code?: string;
  message?: string;
}

function asFailure(err: unknown): PluginFailure {
  if (typeof err === 'object' && err !== null) {
    const rec = err as Record<string, unknown>;
    return {
      code: typeof rec.code === 'string' ? rec.code : undefined,
      message: typeof rec.message === 'string' ? rec.message : undefined,
    };
  }
  if (typeof err === 'string') return { message: err };
  return {};
}

function isNotFound(err: unknown): boolean {
  const { code, message } = asFailure(err);
  if (code === FILE_CODE_NOT_FOUND) return true;
  const m = (message ?? '').toLowerCase();
  return m.includes('does not exist') || m.includes('not found') || m.includes('no such file');
}

function isAlreadyExists(err: unknown): boolean {
  const { code, message } = asFailure(err);
  if (code === FILE_CODE_ALREADY_EXISTS) return true;
  return (message ?? '').toLowerCase().includes('already exists');
}

function toVaultError(
  err: unknown,
  context: string,
  fallback: 'IO' | 'NOT_FOUND' | 'PARSE' | 'UNSUPPORTED' = 'IO',
): VaultError {
  if (err instanceof VaultError) return err;
  const { message } = asFailure(err);
  const code = isNotFound(err) ? 'NOT_FOUND' : fallback;
  const text = message ? `${context}: ${message}` : context;
  return new VaultError(code, text, err);
}

// ─────────────────────────────── пути ─────────────────────────────────

/**
 * Нормализует относительный POSIX-путь. Пустая строка / `.` → `''` (корень vault).
 * Бросает `VaultError('IO')` на абсолютные пути, схемы и выход за корень.
 */
function normalizeRel(input: string): string {
  const raw = input.replace(/\\/g, '/').trim();
  if (raw === '' || raw === '.' || raw === './') return '';

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    throw new VaultError('UNSUPPORTED', `absolute URI is not supported inside vault: ${input}`);
  }
  if (raw.startsWith('/')) {
    throw new VaultError('UNSUPPORTED', `absolute path is not supported inside vault: ${input}`);
  }

  const parts: string[] = [];
  for (const seg of raw.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      throw new VaultError('IO', `path escapes vault root: ${input}`);
    }
    parts.push(seg);
  }
  return parts.join('/');
}

function joinRel(base: string, child: string): string {
  if (base === '') return child;
  if (child === '') return base;
  return `${base}/${child}`;
}

function dirnameRel(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx < 0 ? '' : path.slice(0, idx);
}

// ─────────────────────────────── base64 ───────────────────────────────

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  // Плагин отдаёт чистый base64; data-URL префикс встречается в web-реализации.
  const clean = b64.includes(',') ? b64.slice(b64.indexOf(',') + 1) : b64;
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function mimeFor(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

// ─────────────────────────────── StorageAdapter ───────────────────────

export interface CapacitorStorageOptions {
  /** Каталог vault внутри `Directory.Data`. По умолчанию `vaultnote/vault`. */
  vaultDir?: string;
  /** Интервал опроса для `watch()`, мс. `0` — слежение выключено. */
  watchPollMs?: number;
}

/**
 * Файловый адаптер поверх @capacitor/filesystem.
 * Все операции идут в `Directory.Data` — каталог приложения, недоступный другим
 * приложениям и удаляемый при удалении приложения. Это платформенное ограничение.
 */
export class CapacitorStorageAdapter implements StorageAdapter {
  readonly kind = 'capacitor' as const;

  private vaultPath: string | null = null;
  private readonly defaultDir: string;
  private readonly watchPollMs: number;

  constructor(options: CapacitorStorageOptions = {}) {
    this.defaultDir = options.vaultDir ?? DEFAULT_VAULT_DIR;
    this.watchPollMs = options.watchPollMs ?? 0;
  }

  async init(root: string): Promise<void> {
    const requested = root.trim() === '' ? this.defaultDir : root;
    const rel = normalizeRel(requested === '/' ? this.defaultDir : requested);
    if (rel === '') {
      throw new VaultError('IO', 'vault root must not be the data directory itself');
    }
    this.vaultPath = rel;
    try {
      await Filesystem.mkdir({ path: rel, directory: Directory.Data, recursive: true });
    } catch (err) {
      if (!isAlreadyExists(err)) throw toVaultError(err, `mkdir ${rel}`);
    }
  }

  root(): string {
    return this.vaultPath ?? '';
  }

  // ── чтение ──

  async readText(path: string): Promise<string> {
    const abs = this.abs(path);
    try {
      const res = await Filesystem.readFile({ path: abs, directory: Directory.Data, encoding: Encoding.UTF8 });
      if (typeof res.data === 'string') return res.data;
      return await res.data.text();
    } catch (err) {
      throw toVaultError(err, `read ${path}`, 'NOT_FOUND');
    }
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const abs = this.abs(path);
    try {
      const res = await Filesystem.readFile({ path: abs, directory: Directory.Data });
      if (typeof res.data === 'string') return base64ToBytes(res.data);
      return new Uint8Array(await res.data.arrayBuffer());
    } catch (err) {
      throw toVaultError(err, `read binary ${path}`, 'NOT_FOUND');
    }
  }

  // ── запись ──

  async writeText(path: string, data: string): Promise<void> {
    const rel = this.validate(path);
    const abs = this.abs(rel);
    await this.ensureParent(rel);
    try {
      await Filesystem.writeFile({
        path: abs,
        data,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    } catch (err) {
      throw toVaultError(err, `write ${path}`, 'IO');
    }
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    const rel = this.validate(path);
    const abs = this.abs(rel);
    await this.ensureParent(rel);
    try {
      await Filesystem.writeFile({
        path: abs,
        data: bytesToBase64(data),
        directory: Directory.Data,
        recursive: true,
      });
    } catch (err) {
      throw toVaultError(err, `write binary ${path}`, 'IO');
    }
  }

  // ── операции с деревом ──

  async remove(path: string): Promise<void> {
    const rel = this.validate(path);
    if (rel === '') throw new VaultError('IO', 'refusing to remove vault root');

    const info = await this.stat(rel);
    if (!info) throw new VaultError('NOT_FOUND', `remove ${path}: not found`);

    try {
      if (info.isDir) {
        await Filesystem.rmdir({ path: this.abs(rel), directory: Directory.Data, recursive: true });
      } else {
        await Filesystem.deleteFile({ path: this.abs(rel), directory: Directory.Data });
      }
    } catch (err) {
      throw toVaultError(err, `remove ${path}`, 'IO');
    }
  }

  async rename(from: string, to: string): Promise<void> {
    const src = this.validate(from);
    const dst = this.validate(to);
    if (src === '') throw new VaultError('IO', 'refusing to rename vault root');

    const info = await this.stat(src);
    if (!info) throw new VaultError('NOT_FOUND', `rename ${from}: not found`);
    if (await this.stat(dst)) throw new VaultError('ALREADY_EXISTS', `rename ${from} → ${to}: target exists`);

    await this.ensureParent(dst);
    try {
      await Filesystem.rename({
        from: this.abs(src),
        to: this.abs(dst),
        directory: Directory.Data,
        toDirectory: Directory.Data,
      });
    } catch (err) {
      throw toVaultError(err, `rename ${from} → ${to}`, 'IO');
    }
  }

  async mkdir(path: string): Promise<void> {
    const rel = normalizeRel(path);
    if (rel === '') return;
    try {
      await Filesystem.mkdir({ path: this.abs(rel), directory: Directory.Data, recursive: true });
    } catch (err) {
      if (isAlreadyExists(err)) return;
      // Некоторые сборки плагина кидают на существующий каталог без кода.
      const existing = await this.stat(rel);
      if (existing?.isDir) return;
      throw toVaultError(err, `mkdir ${path}`, 'IO');
    }
  }

  // ── листинг ──

  async list(dir: string): Promise<FileStat[]> {
    const rel = this.validate(dir);
    let files: FileInfo[];
    try {
      const res = await Filesystem.readdir({ path: this.abs(rel), directory: Directory.Data });
      files = res.files;
    } catch (err) {
      throw toVaultError(err, `list ${dir}`, 'NOT_FOUND');
    }

    return files
      .map((f) => this.toStat(joinRel(rel, f.name), f))
      .sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.path.localeCompare(b.path);
      });
  }

  async stat(path: string): Promise<FileStat | null> {
    const rel = normalizeRel(path);
    if (rel === '') return { path: '', isDir: true, size: 0, mtime: 0 };
    try {
      const info = await Filesystem.stat({ path: this.abs(rel), directory: Directory.Data });
      return this.toStat(rel, info);
    } catch (err) {
      if (isNotFound(err)) return null;
      throw toVaultError(err, `stat ${path}`, 'IO');
    }
  }

  // ── слежение ──

  /**
   * @capacitor/filesystem не даёт нативного watcher. При `watchPollMs > 0`
   * адаптер опрашивает дерево и сравнивает `mtime`+`size`; при `0` возвращает
   * no-op unsubscribe (UI обновляется по событиям ядра, не с диска).
   */
  watch(cb: (evt: StorageEvent) => void): () => void {
    if (this.watchPollMs <= 0 || this.vaultPath === null) return () => undefined;

    let snapshot = new Map<string, string>();
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const scan = async (): Promise<void> => {
      const next = new Map<string, string>();
      await this.walk('', 0, next);
      if (stopped) return;

      for (const [path, sig] of next) {
        const prev = snapshot.get(path);
        if (prev === undefined) cb({ type: 'create', path });
        else if (prev !== sig) cb({ type: 'update', path });
      }
      for (const path of snapshot.keys()) {
        if (!next.has(path)) cb({ type: 'delete', path });
      }
      snapshot = next;
    };

    void scan().catch(() => undefined);
    timer = setInterval(() => {
      void scan().catch(() => undefined);
    }, this.watchPollMs);

    return () => {
      stopped = true;
      if (timer !== null) clearInterval(timer);
      timer = null;
      snapshot.clear();
    };
  }

  // ── внутреннее ──

  /** Абсолютный путь внутри Directory.Data: `<vault>/<rel>`. */
  abs(rel: string): string {
    if (this.vaultPath === null) {
      throw new VaultError('IO', 'storage adapter is not initialised: call init(root) first');
    }
    return joinRel(this.vaultPath, rel);
  }

  /** Возвращает нормализованный путь или кидает типизированную ошибку. */
  validate(path: string): string {
    if (this.vaultPath === null) {
      throw new VaultError('IO', 'storage adapter is not initialised: call init(root) first');
    }
    return normalizeRel(path);
  }

  private async ensureParent(rel: string): Promise<void> {
    const parent = dirnameRel(rel);
    if (parent === '') return;
    try {
      await Filesystem.mkdir({ path: this.abs(parent), directory: Directory.Data, recursive: true });
    } catch (err) {
      const existing = await this.stat(parent);
      if (!existing?.isDir) throw toVaultError(err, `mkdir ${parent}`, 'IO');
    }
  }

  private toStat(rel: string, info: FileInfo): FileStat {
    const isDir = info.type === 'directory';
    return {
      path: rel,
      isDir,
      size: typeof info.size === 'number' && info.size >= 0 ? info.size : 0,
      mtime: typeof info.mtime === 'number' ? info.mtime : 0,
    };
  }

  private async walk(dir: string, depth: number, acc: Map<string, string>): Promise<void> {
    if (depth > WATCH_MAX_DEPTH || acc.size >= WATCH_MAX_ENTRIES) return;
    let entries: FileInfo[];
    try {
      const res = await Filesystem.readdir({ path: this.abs(dir), directory: Directory.Data });
      entries = res.files;
    } catch {
      return;
    }
    for (const f of entries) {
      if (acc.size >= WATCH_MAX_ENTRIES) return;
      const rel = joinRel(dir, f.name);
      if (f.type === 'directory') {
        await this.walk(rel, depth + 1, acc);
      } else {
        acc.set(rel, `${f.mtime}:${f.size}`);
      }
    }
  }
}

// ─────────────────────────────── NotificationAdapter ──────────────────

export interface CapacitorNotificationOptions {
  channelId?: string;
  /**
   * `prefer` — при запрете exact alarm уведомление уходит неточным (событие
   * доедет с задержкой Doze); `require` — `VaultError('UNSUPPORTED')`.
   */
  exactAlarm?: 'prefer' | 'require';
  /** Колбэк на деградацию до неточного будильника: QA и настройки показывают это в UI. */
  onExactAlarmFallback?: (warning: { code: string; message: string }) => void;
}

/**
 * Напоминания через @capacitor/local-notifications.
 *
 * Идентификаторы в контракте — строки, у плагина — 32-битный int. Соответствие
 * хранится в `extra.vaultnoteId`, поэтому `cancel()` и `listScheduled()`
 * переживают перезапуск приложения без локального кэша.
 */
export class CapacitorNotificationAdapter implements NotificationAdapter {
  private readonly channelId: string;
  private readonly exactAlarm: 'prefer' | 'require';
  private readonly onFallback?: (warning: { code: string; message: string }) => void;
  private channelReady = false;

  constructor(options: CapacitorNotificationOptions = {}) {
    this.channelId = options.channelId ?? DEFAULT_CHANNEL_ID;
    this.exactAlarm = options.exactAlarm ?? 'prefer';
    this.onFallback = options.onExactAlarmFallback;
  }

  async requestPermission(): Promise<boolean> {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') {
        await this.ensureChannel();
        return true;
      }
      const next = await LocalNotifications.requestPermissions();
      if (next.display !== 'granted') return false;
      await this.ensureChannel();
      return true;
    } catch (err) {
      throw toVaultError(err, 'notifications: requestPermission', 'UNSUPPORTED');
    }
  }

  async schedule(n: { id: string; title: string; body: string; at: string }): Promise<void> {
    if (n.id.trim() === '') throw new VaultError('PARSE', 'notification id must not be empty');

    const when = new Date(n.at);
    if (Number.isNaN(when.getTime())) {
      throw new VaultError('PARSE', `notification ${n.id}: invalid ISO date "${n.at}"`);
    }
    if (when.getTime() <= Date.now()) {
      throw new VaultError('PARSE', `notification ${n.id}: scheduled time is in the past (${n.at})`);
    }

    const exact = await this.resolveExactness();
    await this.ensureChannel();

    try {
      const result = await LocalNotifications.schedule({
        notifications: [
          {
            id: numericId(n.id),
            title: n.title,
            body: n.body,
            schedule: { at: when, allowWhileIdle: true },
            channelId: Capacitor.getPlatform() === 'android' ? this.channelId : undefined,
            autoCancel: true,
            extra: { vaultnoteId: n.id },
            isExactNotification: exact,
            isExactMandatory: exact && this.exactAlarm === 'require',
          },
        ],
      });
      if (result.warning) this.onFallback?.(result.warning);
    } catch (err) {
      throw toVaultError(err, `notifications: schedule ${n.id}`, 'IO');
    }
  }

  async cancel(id: string): Promise<void> {
    const numeric = await this.resolveNumericId(id);
    try {
      await LocalNotifications.cancel({ notifications: [{ id: numeric }] });
    } catch (err) {
      throw toVaultError(err, `notifications: cancel ${id}`, 'IO');
    }
  }

  async listScheduled(): Promise<string[]> {
    try {
      const pending = await LocalNotifications.getPending();
      const ids: string[] = [];
      for (const n of pending.notifications) {
        const tagged = (n.extra as { vaultnoteId?: unknown } | undefined)?.vaultnoteId;
        ids.push(typeof tagged === 'string' ? tagged : String(n.id));
      }
      return ids.sort();
    } catch (err) {
      throw toVaultError(err, 'notifications: listScheduled', 'UNSUPPORTED');
    }
  }

  // ── внутреннее ──

  private async ensureChannel(): Promise<void> {
    if (this.channelReady || Capacitor.getPlatform() !== 'android') {
      this.channelReady = true;
      return;
    }
    try {
      await LocalNotifications.createChannel({
        id: this.channelId,
        name: 'Напоминания',
        description: 'Напоминания календаря vaultnote',
        importance: 4,
        visibility: 0,
        vibration: true,
      });
      this.channelReady = true;
    } catch (err) {
      // Канал мог быть создан предыдущим запуском или заблокирован политикой.
      const { message } = asFailure(err);
      if (!(message ?? '').toLowerCase().includes('exist')) {
        throw toVaultError(err, 'notifications: createChannel', 'UNSUPPORTED');
      }
      this.channelReady = true;
    }
  }

  /**
   * Можно ли планировать точный будильник. `require` без разрешения — ошибка;
   * `prefer` — деградация до неточного с колбэком (без системного перехода в
   * настройки, который плагин делает при `isExactNotification: true`).
   */
  private async resolveExactness(): Promise<boolean> {
    if (Capacitor.getPlatform() !== 'android') return true;

    let granted: boolean;
    try {
      const setting = await LocalNotifications.checkExactNotificationSetting();
      granted = setting.exact_alarm === 'granted';
    } catch {
      // API < 31: метод недоступен, точные алармы разрешены системой.
      return true;
    }
    if (granted) return true;

    if (this.exactAlarm === 'require') {
      throw new VaultError(
        'UNSUPPORTED',
        'exact alarms are not allowed: grant "Alarms & reminders" for the app',
      );
    }
    this.onFallback?.({
      code: 'EXACT_ALARM_DENIED',
      message: 'exact alarms are not allowed; notification scheduled as inexact',
    });
    return false;
  }

  /** Если уведомление уже запланировано — берём его числовой id, иначе хеш. */
  private async resolveNumericId(id: string): Promise<number> {
    try {
      const pending = await LocalNotifications.getPending();
      for (const n of pending.notifications) {
        const tagged = (n.extra as { vaultnoteId?: unknown } | undefined)?.vaultnoteId;
        if (tagged === id) return n.id;
      }
    } catch {
      // Падение getPending не должно мешать отмене по детерминированному id.
    }
    return numericId(id);
  }
}

/** FNV-1a, 31 бит: стабильный int32 для плагина уведомлений. */
export function numericId(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash & 0x7fffffff;
}

// ─────────────────────────────── SAF ──────────────────────────────────

interface SafFolderResult {
  path?: string;
  uri?: string;
}

interface SafFolderPicker {
  pickDirectory(options?: { multiple?: boolean }): Promise<SafFolderResult>;
}

type SafPickerName = 'FilePicker' | 'VaultFolderPicker';

let safPicker: SafFolderPicker | null = null;
let safPickerResolved = false;

function getSafPicker(): SafFolderPicker | null {
  if (safPickerResolved) return safPicker;
  safPickerResolved = true;
  for (const name of ['FilePicker', 'VaultFolderPicker'] as SafPickerName[]) {
    if (Capacitor.isPluginAvailable(name)) {
      safPicker = registerPlugin<SafFolderPicker>(name);
      return safPicker;
    }
  }
  safPicker = null;
  return null;
}

/**
 * Выбор папки vault через SAF. Плагина file-picker в зависимостях нет, поэтому
 * функция существует всегда, но возвращает `null`, когда плагин не зарегистрирован.
 * SAF-URI нельзя передать в `init()`: Android не даёт постоянный доступ к
 * произвольному дереву без persistable permission, а Filesystem умеет только
 * app-private/MediaStore. Возвращённый путь — сигнал UI «импорт/экспорт через SAF»,
 * а не рабочий корень vault.
 */
export async function pickVaultFolderViaSaf(): Promise<string | null> {
  const picker = getSafPicker();
  if (!picker) return null;
  try {
    const res = await picker.pickDirectory();
    const value = res?.path ?? res?.uri ?? null;
    return value && value.length > 0 ? value : null;
  } catch {
    // Пользователь отменил выбор или SAF недоступен на устройстве.
    return null;
  }
}

// ─────────────────────────────── Platform ─────────────────────────────

export interface CapacitorPlatformOptions extends CapacitorStorageOptions, CapacitorNotificationOptions {
  /** Стартовый каталог vault. Вызывается из `createCapacitorPlatform`, если задан. */
  root?: string;
}

export interface CapacitorPlatform extends Platform {
  readonly kind: 'capacitor';
  readonly storage: CapacitorStorageAdapter;
  readonly notifications: CapacitorNotificationAdapter;
}

/**
 * Собирает `Platform` для Android. Vault по умолчанию — `vaultnote/vault` в
 * `Directory.Data`; `init()` вызывается ядром через `VaultService.open()`.
 */
export function createCapacitorPlatform(options: CapacitorPlatformOptions = {}): CapacitorPlatform {
  if (!Capacitor.isNativePlatform()) {
    throw new VaultError('UNSUPPORTED', 'capacitor platform requested outside a native shell');
  }

  const storage = new CapacitorStorageAdapter(options);
  const notifications = new CapacitorNotificationAdapter(options);

  const platform: CapacitorPlatform = {
    kind: 'capacitor',
    storage,
    notifications,

    async openExternal(target: string): Promise<void> {
      if (target.trim() === '') throw new VaultError('PARSE', 'openExternal: empty target');

      if (/^https?:\/\//i.test(target)) {
        await Share.share({ url: target, dialogTitle: 'Открыть ссылку' });
        return;
      }

      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target) && !target.startsWith('file://')) {
        throw new VaultError('UNSUPPORTED', `openExternal: unsupported scheme in ${target}`);
      }

      const rel = target.startsWith('file://') ? null : storage.validate(target);
      let uri: string;
      try {
        if (rel === null) {
          uri = target;
        } else {
          const info = await storage.stat(rel);
          if (!info) throw new VaultError('NOT_FOUND', `openExternal: ${target} not found`);
          const got = await Filesystem.getUri({ path: storage.abs(rel), directory: Directory.Data });
          uri = got.uri;
        }
      } catch (err) {
        throw toVaultError(err, `openExternal ${target}`, 'NOT_FOUND');
      }

      try {
        await FileOpener.open({
          filePath: uri,
          contentType: rel === null ? undefined : mimeFor(rel),
          openWithDefault: true,
        });
      } catch (err) {
        // Нет приложения под MIME — отдаём файл через системный share sheet.
        try {
          await Share.share({ files: [uri], dialogTitle: 'Открыть в…' });
        } catch {
          throw toVaultError(err, `openExternal ${target}`, 'UNSUPPORTED');
        }
      }
    },

    pickVaultFolder: pickVaultFolderViaSaf,

    async appDataDir(): Promise<string> {
      const probe = '.vaultnote-appdir-probe';
      try {
        const { uri } = await Filesystem.getUri({ path: probe, directory: Directory.Data });
        return stripFileScheme(uri).replace(/\/[^/]+$/, '');
      } catch (err) {
        throw toVaultError(err, 'appDataDir', 'IO');
      }
    },
  };

  return platform;
}

function stripFileScheme(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

/** Отдаёт файл vault наружу через системный share sheet (экспорт на Android). */
export async function shareVaultFile(storage: CapacitorStorageAdapter, path: string): Promise<void> {
  const rel = storage.validate(path);
  const info = await storage.stat(rel);
  if (!info) throw new VaultError('NOT_FOUND', `share: ${path} not found`);

  const { uri } = await Filesystem.getUri({ path: storage.abs(rel), directory: Directory.Data });
  try {
    await Share.share({ files: [uri], title: rel, dialogTitle: 'Экспорт из vaultnote' });
  } catch (err) {
    throw toVaultError(err, `share ${path}`, 'UNSUPPORTED');
  }
}
