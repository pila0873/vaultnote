import { describe, expect, it } from 'vitest';
import { makeIndex } from './helpers';

const chain = {
  'A.md': 'Link to [[B]] #chain',
  'B.md': 'Link to [[C]]',
  'C.md': 'Link to [[D]]',
  'D.md': 'End.',
  'E.md': 'Alone.',
  'pic.png': 'x',
  'Images.md': '![[pic.png]]',
};

describe('graph service', () => {
  it('builds a full graph with unique edges', async () => {
    const { graph } = await makeIndex(chain);
    const data = graph.getGraph();
    const ids = data.nodes.map((node) => node.id);
    expect(ids).toEqual(['A.md', 'B.md', 'C.md', 'D.md', 'E.md', 'Images.md', 'pic.png']);
    expect(data.edges).toEqual([
      { source: 'A.md', target: 'B.md', kind: 'link' },
      { source: 'B.md', target: 'C.md', kind: 'link' },
      { source: 'C.md', target: 'D.md', kind: 'link' },
      { source: 'Images.md', target: 'pic.png', kind: 'embed' },
    ]);
    const pic = data.nodes.find((node) => node.id === 'pic.png');
    expect(pic).toMatchObject({ kind: 'attachment', degree: 1, folder: '' });
  });

  it('walks the local graph with BFS depth', async () => {
    const { graph } = await makeIndex(chain);
    expect(graph.getGraph({ center: 'A.md', depth: 1 }).nodes.map((n) => n.id)).toEqual([
      'A.md',
      'B.md',
    ]);
    expect(graph.getGraph({ center: 'A.md', depth: 2 }).nodes.map((n) => n.id)).toEqual([
      'A.md',
      'B.md',
      'C.md',
    ]);
    expect(graph.getGraph({ center: 'A', depth: 3 }).nodes.map((n) => n.id)).toEqual([
      'A.md',
      'B.md',
      'C.md',
      'D.md',
    ]);
  });

  it('honours the limit and always keeps the center', async () => {
    const { graph } = await makeIndex(chain);
    const data = graph.getGraph({ center: 'A.md', depth: 3, limit: 2 });
    expect(data.nodes.map((node) => node.id)).toEqual(['A.md', 'B.md']);
    expect(data.nodes.map((node) => node.id)).toContain('A.md');
  });

  it('adds tag nodes and tag edges when requested', async () => {
    const { graph } = await makeIndex(chain);
    const data = graph.getGraph({ includeTags: true });
    const tag = data.nodes.find((node) => node.id === '#tag:chain');
    expect(tag).toMatchObject({ label: '#chain', kind: 'tag', degree: 1 });
    expect(data.edges).toContainEqual({ source: 'A.md', target: '#tag:chain', kind: 'tag' });
  });

  it('returns an empty graph for an unknown center', async () => {
    const { graph } = await makeIndex(chain);
    expect(graph.getGraph({ center: 'Nope.md' })).toEqual({ nodes: [], edges: [] });
  });
});
