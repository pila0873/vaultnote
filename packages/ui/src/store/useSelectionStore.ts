import { create } from 'zustand';

/**
 * Выделение строк дерева живёт отдельно от useAppStore: открытая заметка и
 * выделение - разные вещи. Anchor нужен для Shift+click по видимому диапазону,
 * поэтому порядок строк приходит из дерева, а не хранится здесь.
 */
interface SelectionState {
  selected: string[];
  anchor: string | null;
  selectOnly(path: string): void;
  toggle(path: string): void;
  selectRange(path: string, order: string[]): void;
  setSelected(paths: string[]): void;
  clear(): void;
  prune(existing: Iterable<string>): void;
}

function normalize(paths: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const path of paths) {
    if (!path || seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  return out;
}

export const useSelectionStore = create<SelectionState>()((set, get) => ({
  selected: [],
  anchor: null,

  selectOnly(path: string): void {
    if (!path) return;
    const { selected, anchor } = get();
    if (selected.length === 1 && selected[0] === path && anchor === path) return;
    set({ selected: [path], anchor: path });
  },

  toggle(path: string): void {
    if (!path) return;
    const { selected } = get();
    const next = selected.includes(path)
      ? selected.filter((item) => item !== path)
      : [...selected, path];
    set({ selected: next, anchor: path });
  },

  selectRange(path: string, order: string[]): void {
    if (!path || order.length === 0) return;
    const { anchor } = get();
    const to = order.indexOf(path);
    if (to === -1) return;
    const from = anchor ? order.indexOf(anchor) : -1;
    if (from === -1) {
      set({ selected: [path], anchor: path });
      return;
    }
    const start = Math.min(from, to);
    const end = Math.max(from, to);
    set({ selected: normalize(order.slice(start, end + 1)) });
  },

  setSelected(paths: string[]): void {
    const next = normalize(paths);
    set({ selected: next, anchor: next[next.length - 1] ?? null });
  },

  clear(): void {
    const { selected, anchor } = get();
    if (selected.length === 0 && anchor === null) return;
    set({ selected: [], anchor: null });
  },

  prune(existing: Iterable<string>): void {
    const { selected, anchor } = get();
    if (selected.length === 0) return;
    const alive = new Set(existing);
    const next = selected.filter((path) => alive.has(path));
    if (next.length === selected.length) return;
    set({
      selected: next,
      anchor: anchor && alive.has(anchor) ? anchor : (next[next.length - 1] ?? null),
    });
  },
}));
