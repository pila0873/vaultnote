import type { VaultNode } from '@vaultnote/core';
import type { SortState } from '../../store/useAppStore';

/** Высота строки в покое; CSS переопределяет её на мобильном, рантайм читает переменную. */
export const DEFAULT_ROW_HEIGHT = 26;

export interface CreateDraft {
  kind: 'note' | 'folder';
  /** Пустая строка - корень vault. */
  parent: string;
}

export interface TreeRow {
  key: string;
  node: VaultNode | null;
  depth: number;
  draft?: CreateDraft;
}

export interface FilterQuery {
  text: string[];
  tags: string[];
  active: boolean;
}

/** Ручной порядок: путь родителя -> список путей детей в нужном порядке. */
export type ManualOrder = Record<string, string[]>;

export interface BuildRowsInput {
  nodes: VaultNode[];
  sort: SortState;
  mtime: Map<string, number>;
  collapsed: string[];
  query: string;
  tagsByPath: Map<string, Set<string>>;
  draft: CreateDraft | null;
  order?: ManualOrder;
}

function orderIndex(order: ManualOrder | undefined): Map<string, number> {
  const index = new Map<string, number>();
  if (!order) return index;
  for (const list of Object.values(order)) {
    list.forEach((path, position) => {
      if (!index.has(path)) index.set(path, position);
    });
  }
  return index;
}

/** Русские склонения: 1 заметка, 2 заметки, 5 заметок; 1 тег, 2 тега, 5 тегов. */
export function plural(count: number, forms: [one: string, few: string, many: string]): string {
  const abs = Math.abs(count) % 100;
  if (abs >= 11 && abs <= 14) return forms[2];
  const tail = abs % 10;
  if (tail === 1) return forms[0];
  if (tail >= 2 && tail <= 4) return forms[1];
  return forms[2];
}

export function noteDisplayName(path: string): string {
  const name = path.split('/').pop() ?? path;
  return name.replace(/\.md$/i, '');
}

export function parentDir(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join('/');
}

export function parseFilter(raw: string): FilterQuery {
  const parts = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tags: string[] = [];
  const text: string[] = [];
  for (const part of parts) {
    if (part.startsWith('#') && part.length > 1) tags.push(part.slice(1));
    else if (!part.startsWith('#')) text.push(part);
  }
  return { text, tags, active: text.length > 0 || tags.length > 0 };
}

export function sortNodes(
  nodes: VaultNode[],
  sort: SortState,
  mtime: Map<string, number>,
  index: Map<string, number> = new Map(),
): VaultNode[] {
  const next = [...nodes].sort((a, b) => {
    if (sort.by === 'manual') {
      // Ручной порядок не группирует папки сверху: папку можно поставить
      // ниже заметки, если так удобнее.
      const ai = index.get(a.path);
      const bi = index.get(b.path);
      if (ai !== undefined || bi !== undefined) {
        const left = ai ?? Number.MAX_SAFE_INTEGER;
        const right = bi ?? Number.MAX_SAFE_INTEGER;
        if (left !== right) return left - right;
      }
      return a.name.localeCompare(b.name, 'ru', { numeric: true, sensitivity: 'base' });
    }
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (sort.by === 'name') {
      const byName = a.name.localeCompare(b.name, 'ru', {
        numeric: true,
        sensitivity: 'base',
      });
      return sort.dir === 'asc' ? byName : -byName;
    }
    const aTime = mtime.get(a.path) ?? 0;
    const bTime = mtime.get(b.path) ?? 0;
    const byTime = aTime - bTime || a.name.localeCompare(b.name, 'ru', { numeric: true });
    return sort.dir === 'asc' ? byTime : -byTime;
  });
  return next.map((node) =>
    node.children ? { ...node, children: sortNodes(node.children, sort, mtime, index) } : node,
  );
}

function nameHits(node: VaultNode, text: string[]): boolean {
  if (text.length === 0) return true;
  const haystack = `${noteDisplayName(node.path)} ${node.path}`.toLowerCase();
  return text.every((token) => haystack.includes(token));
}

function tagsHit(path: string, tags: string[], tagsByPath: Map<string, Set<string>>): boolean {
  if (tags.length === 0) return true;
  const owned = tagsByPath.get(path);
  if (!owned) return false;
  return tags.every((tag) => owned.has(tag));
}

export function nodeMatches(
  node: VaultNode,
  query: FilterQuery,
  tagsByPath: Map<string, Set<string>>,
): boolean {
  return nameHits(node, query.text) && tagsHit(node.path, query.tags, tagsByPath);
}

interface Collected {
  rows: TreeRow[];
  matched: boolean;
}

function collect(
  nodes: VaultNode[],
  depth: number,
  forced: boolean,
  query: FilterQuery,
  input: BuildRowsInput,
  collapsed: Set<string>,
  index: Map<string, number>,
): Collected {
  const rows: TreeRow[] = [];
  let matched = false;

  for (const node of sortNodes(nodes, input.sort, input.mtime, index)) {
    if (node.isDir) {
      const selfHit =
        !query.active ||
        (query.tags.length === 0 && nameHits(node, query.text));
      const hasChildren = (node.children?.length ?? 0) > 0;
      const needChildren =
        hasChildren && (query.active || forced || !collapsed.has(node.path));
      const child = needChildren
        ? collect(
            node.children ?? [],
            depth + 1,
            forced || selfHit,
            query,
            input,
            collapsed,
            index,
          )
        : { rows: [], matched: false };
      const include = forced || !query.active || selfHit || child.matched;
      if (!include) continue;

      // В режиме фильтра дерево раскрыто: иначе совпадение осталось бы за кадром.
      const open = query.active || forced || !collapsed.has(node.path);
      rows.push({ key: node.path, node, depth });
      matched = true;
      if (open) rows.push(...child.rows);
      continue;
    }

    const include = forced || !query.active || nodeMatches(node, query, input.tagsByPath);
    if (!include) continue;
    rows.push({ key: node.path, node, depth });
    matched = true;
  }

  return { rows, matched };
}

/**
 * Плоский список видимых строк. Свёрнутые папки не разворачиваются, фильтр
 * игнорирует свёрнутость и оставляет только совпавшие ветки с их предками.
 */
export function buildRows(input: BuildRowsInput): TreeRow[] {
  const query = parseFilter(input.query);
  const collapsed = new Set(input.collapsed);
  const positions = orderIndex(input.order);
  const { rows } = collect(input.nodes, 0, false, query, input, collapsed, positions);

  if (!input.draft) return rows;

  const draft = input.draft;
  const draftRow: TreeRow = {
    key: `draft:${draft.kind}:${draft.parent}`,
    node: null,
    depth: 0,
    draft,
  };

  if (!draft.parent) {
    return [draftRow, ...rows];
  }

  const index = rows.findIndex(
    (row) => row.node && row.node.isDir && row.node.path === draft.parent,
  );
  if (index === -1) return [draftRow, ...rows];

  const parentRow = rows[index];
  draftRow.depth = parentRow.depth + 1;
  const next = [...rows];
  next.splice(index + 1, 0, draftRow);
  return next;
}

export function rowPaths(rows: TreeRow[]): string[] {
  const out: string[] = [];
  for (const row of rows) if (row.node) out.push(row.node.path);
  return out;
}

/** Только верхний уровень: удаление папки уже забирает вложенные пути. */
export function topLevelPaths(paths: string[]): string[] {
  const set = new Set(paths);
  return paths.filter((path) => {
    let parent = parentDir(path);
    while (parent) {
      if (set.has(parent)) return false;
      parent = parentDir(parent);
    }
    return true;
  });
}

export interface FolderOption {
  path: string;
  label: string;
}

export function listFolders(nodes: VaultNode[]): FolderOption[] {
  const out: FolderOption[] = [];
  const walk = (list: VaultNode[], depth: number): void => {
    for (const node of list) {
      if (!node.isDir) continue;
      out.push({ path: node.path, label: `${'\u00A0\u00A0'.repeat(depth)}${node.name}` });
      if (node.children) walk(node.children, depth + 1);
    }
  };
  walk(nodes, 0);
  return out;
}
