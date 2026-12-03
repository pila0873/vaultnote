import { useAppStore } from '../../store/useAppStore';

/**
 * Перенос между папками. store.renamePath меняет только имя внутри текущей
 * папки, поэтому перемещение идёт через vault.rename и тот же rebase состояния,
 * что делает renamePath: вкладки, activePath, contents, bookmarks.
 */

function basename(path: string): string {
  return path.split('/').pop() ?? path;
}

function dirname(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join('/');
}

export function canMove(from: string, toDir: string): boolean {
  if (!from) return false;
  if (from === toDir) return false;
  if (dirname(from) === toDir) return false;
  // Папку нельзя положить внутрь себя или своего потомка.
  if (toDir === from || toDir.startsWith(`${from}/`)) return false;
  return true;
}

/**
 * Пароли сессии привязаны к пути внутри store (приватная Map), поэтому перенос
 * зашифрованной заметки оставил бы её открытой без ключа. Блокируем такой
 * перенос до тех пор, пока store не научится переносить ключ вместе с файлом.
 */
export function lockedWithin(path: string): string | null {
  const { locked } = useAppStore.getState();
  if (locked[path]) return path;
  const prefix = `${path}/`;
  for (const [key, value] of Object.entries(locked)) {
    if (value && key.startsWith(prefix)) return key;
  }
  return null;
}

function rebaseMap<T>(record: Record<string, T>, from: string, to: string): Record<string, T> {
  let changed = false;
  const next: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === from) {
      next[to] = value;
      changed = true;
    } else if (key.startsWith(`${from}/`)) {
      next[`${to}${key.slice(from.length)}`] = value;
      changed = true;
    } else {
      next[key] = value;
    }
  }
  return changed ? next : record;
}

export async function moveNode(from: string, toDir: string): Promise<string> {
  const state = useAppStore.getState();
  const core = state.core;
  if (!core) throw new Error('Ядро vault не готово');
  if (!canMove(from, toDir)) return from;

  // Незаписанные правки дебаунсятся по старому пути: сохраняем до переноса.
  await state.flushSave();

  const target = toDir ? `${toDir}/${basename(from)}` : basename(from);
  await core.vault.rename(from, target);

  const rebasePath = (path: string): string => {
    if (path === from) return target;
    if (path.startsWith(`${from}/`)) return `${target}${path.slice(from.length)}`;
    return path;
  };

  useAppStore.setState((current) => ({
    tabs: current.tabs.map(rebasePath),
    activePath: current.activePath ? rebasePath(current.activePath) : current.activePath,
    contents: rebaseMap(current.contents, from, target),
    dirty: rebaseMap(current.dirty, from, target),
    locked: rebaseMap(current.locked, from, target),
    bookmarks: current.bookmarks.map(rebasePath),
  }));

  const next = useAppStore.getState();
  await next.refreshTree();
  await next.refreshIndex();
  return target;
}
