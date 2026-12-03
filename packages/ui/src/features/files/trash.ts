import type { Platform } from '@vaultnote/core';
import { useAppStore } from '../../store/useAppStore';
import { topLevelPaths } from './tree';

/**
 * Корзина - это папка `.trash` в vault. Ядро кладёт туда запись с меткой
 * времени в имени, исходный путь не сохраняется. Пока приложение живо, мы
 * помним исходные пути в памяти; после перезапуска запись восстанавливается
 * по имени в корень vault. Это ограничение формата ядра, не потеря данных.
 */

export const TRASH_DIR = '.trash';

const STAMP_RE =
  /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z-(.+)$/;

export interface TrashEntry {
  trashPath: string;
  /** Имя до удаления (best effort: суффикс ядра `-2-` может остаться в имени). */
  name: string;
  mtime: number;
  isDir: boolean;
}

export interface DeleteRecord {
  trashPath: string;
  originalPath: string;
  name: string;
}

const originalPaths = new Map<string, string>();

function basename(path: string): string {
  return path.split('/').pop() ?? path;
}

function dirname(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join('/');
}

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join('/').replace(/\/{2,}/g, '/');
}

function parseTrashName(raw: string): { name: string; mtime: number | null } {
  const match = STAMP_RE.exec(raw);
  if (!match) return { name: raw, mtime: null };
  const iso = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`;
  const parsed = Date.parse(iso);
  return { name: match[6], mtime: Number.isNaN(parsed) ? null : parsed };
}

function requirePlatform(): Platform {
  const platform = useAppStore.getState().platform;
  if (!platform) throw new Error('Хранилище vault не готово');
  return platform;
}

/** Список `.trash`, свежие сверху. Отсутствие папки - не ошибка, а пустая корзина. */
export async function listTrash(): Promise<TrashEntry[]> {
  const platform = useAppStore.getState().platform;
  if (!platform) return [];

  let entries;
  try {
    entries = await platform.storage.list(TRASH_DIR);
  } catch {
    return [];
  }

  const out: TrashEntry[] = [];
  for (const stat of entries) {
    const raw = basename(stat.path);
    const parsed = parseTrashName(raw);
    out.push({
      trashPath: stat.path,
      name: parsed.name || raw,
      mtime: parsed.mtime ?? stat.mtime ?? 0,
      isDir: stat.isDir,
    });
  }

  out.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name, 'ru'));
  return out;
}

/**
 * Удаляет пути и возвращает записи, по которым можно отменить действие.
 * Исходные пути фиксируются сопоставлением имён до/после удаления.
 */
export async function deleteWithUndo(paths: string[]): Promise<DeleteRecord[]> {
  const platform = requirePlatform();
  const targets = topLevelPaths(paths).filter(Boolean);
  if (targets.length === 0) return [];

  const before = new Set((await listTrash()).map((entry) => entry.trashPath));
  const deletePath = useAppStore.getState().deletePath;
  const failures: string[] = [];

  // Не даём дебаунс-таймеру воссоздать удалённый путь старой записью.
  await useAppStore.getState().flushSave();

  for (const path of targets) {
    try {
      await deletePath(path);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }

  const created = (await listTrash()).filter((entry) => !before.has(entry.trashPath));
  const used = new Set<string>();
  const records: DeleteRecord[] = [];

  for (const path of targets) {
    const name = basename(path);
    const entry =
      created.find(
        (candidate) => !used.has(candidate.trashPath) && candidate.name === name,
      ) ??
      created.find(
        (candidate) => !used.has(candidate.trashPath) && candidate.name.endsWith(`-${name}`),
      );

    if (!entry) continue;
    used.add(entry.trashPath);
    originalPaths.set(entry.trashPath, path);
    records.push({ trashPath: entry.trashPath, originalPath: path, name });
  }

  if (records.length === 0 && failures.length > 0) {
    throw new Error(failures[0]);
  }

  return records;
}

async function freeTarget(platform: Platform, target: string): Promise<string> {
  const clean = target.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!(await platform.storage.stat(clean))) return clean;

  const name = basename(clean);
  const dir = dirname(clean);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';

  for (let index = 2; index <= 100; index += 1) {
    const next = joinPath(dir, `${stem} ${index}${ext}`);
    if (!(await platform.storage.stat(next))) return next;
  }
  throw new Error(`Не удалось подобрать свободное имя для «${target}»`);
}

export async function restoreRecord(record: DeleteRecord): Promise<string> {
  const platform = requirePlatform();
  const preferred =
    originalPaths.get(record.trashPath) || record.originalPath || record.name;

  try {
    const target = await freeTarget(platform, preferred);
    await platform.storage.rename(record.trashPath, target);
    originalPaths.delete(record.trashPath);
    return target;
  } catch (error) {
    // Папка-родитель могла исчезнуть: возвращаем в корень, но не теряем файл.
    if (dirname(preferred)) {
      const target = await freeTarget(platform, record.name);
      await platform.storage.rename(record.trashPath, target);
      originalPaths.delete(record.trashPath);
      return target;
    }
    throw error;
  }
}

export interface RestoreResult {
  restored: string[];
  failed: Array<{ name: string; message: string }>;
}

export async function restoreRecords(records: DeleteRecord[]): Promise<RestoreResult> {
  const restored: string[] = [];
  const failed: Array<{ name: string; message: string }> = [];

  for (const record of records) {
    try {
      restored.push(await restoreRecord(record));
    } catch (error) {
      failed.push({
        name: record.name,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const store = useAppStore.getState();
  await store.refreshTree();
  await store.refreshIndex();
  return { restored, failed };
}

/** Восстановление записи из корзины по записи списка (диалог). */
export async function restoreTrashEntry(entry: TrashEntry): Promise<string> {
  const record: DeleteRecord = {
    trashPath: entry.trashPath,
    originalPath: originalPaths.get(entry.trashPath) ?? entry.name,
    name: entry.name,
  };
  const target = await restoreRecord(record);
  const store = useAppStore.getState();
  await store.refreshTree();
  await store.refreshIndex();
  return target;
}
