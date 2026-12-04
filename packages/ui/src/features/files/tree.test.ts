import { describe, expect, it } from 'vitest';
import type { VaultNode } from '@vaultnote/core';
import { buildRows, sortNodes } from './tree';

function node(path: string, isDir: boolean, children?: VaultNode[]): VaultNode {
  return {
    path,
    name: path.split('/').pop() ?? path,
    isDir,
    size: 0,
    mtime: 0,
    children,
  } as VaultNode;
}

const alpha = node('alpha', true, []);
const zeta = node('zeta', true, []);
const note = node('b-note.md', false);

const empty = new Map<string, number>();

describe('sortNodes', () => {
  it('ставит папки первыми при сортировке по имени', () => {
    const sorted = sortNodes([note, zeta, alpha], { by: 'name', dir: 'asc' }, empty);
    expect(sorted.map((item) => item.name)).toEqual(['alpha', 'zeta', 'b-note.md']);
  });

  it('в ручном порядке слушается сохранённой очереди и не группирует папки', () => {
    const positions = new Map([
      ['b-note.md', 0],
      ['alpha', 1],
      ['zeta', 2],
    ]);
    const sorted = sortNodes([alpha, zeta, note], { by: 'manual', dir: 'asc' }, empty, positions);
    expect(sorted.map((item) => item.name)).toEqual(['b-note.md', 'alpha', 'zeta']);
  });

  it('в ручном порядке не теряет записи без позиции', () => {
    const extra = node('delta', true, []);
    const positions = new Map([['zeta', 0]]);
    const sorted = sortNodes([alpha, zeta, extra], { by: 'manual', dir: 'asc' }, empty, positions);
    expect(sorted[0].name).toBe('zeta');
    expect(sorted).toHaveLength(3);
  });
});

describe('buildRows', () => {
  it('применяет ручной порядок из order', () => {
    const rows = buildRows({
      nodes: [alpha, zeta, note],
      sort: { by: 'manual', dir: 'asc' },
      mtime: empty,
      collapsed: [],
      query: '',
      tagsByPath: new Map(),
      draft: null,
      order: { '': ['zeta', 'alpha', 'b-note.md'] },
    });
    expect(rows.map((row) => row.node?.name)).toEqual(['zeta', 'alpha', 'b-note.md']);
  });
});
