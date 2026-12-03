import { describe, expect, it } from 'vitest';
import { makeIndex } from './helpers';

const files = {
  'Alpha.md': [
    '---',
    'title: Alpha',
    'tags: [work]',
    '---',
    '# Alpha',
    'Links to [[Beta]], [[folder/Gamma]], [[G|alias link]], [[Missing]] and [[#Alpha]].',
    'Mentions Delta in plain text.',
    '![pic](assets/pic.png)',
  ].join('\n'),
  'Beta.md': ['# Beta', 'Back to [[alpha]] and nothing else.'].join('\n'),
  'folder/Gamma.md': ['---', 'aliases: [G]', '---', '# Gamma', 'Gamma body #nested/tag'].join('\n'),
  'Delta.md': ['# Delta', 'No links out.'].join('\n'),
  'assets/pic.png': 'binary-ish',
};

describe('index service', () => {
  it('resolves by name, path, alias and case in the second pass', async () => {
    const { index } = await makeIndex(files);
    const alpha = index.getNote('Alpha.md');
    expect(alpha).not.toBeNull();
    const targets = alpha!.links.map((link) => link.target);
    expect(targets).toEqual([
      'Beta.md',
      'folder/Gamma.md',
      'folder/Gamma.md',
      null,
      'Alpha.md',
      'assets/pic.png',
    ]);
  });

  it('reports backlinks with context and line numbers', async () => {
    const { index } = await makeIndex(files);
    const backlinks = index.getBacklinks('Alpha.md');
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0].source).toBe('Beta.md');
    expect(backlinks[0].line).toBe(2);
    expect(backlinks[0].context).toContain('[[alpha]]');
    expect(backlinks[0].context.length).toBeLessThanOrEqual(200);
  });

  it('finds unlinked mentions but not linked ones', async () => {
    const { index } = await makeIndex(files);
    const mentions = index.getUnlinkedMentions('Delta.md');
    expect(mentions).toHaveLength(1);
    expect(mentions[0].source).toBe('Alpha.md');
    expect(mentions[0].line).toBe(7);
    expect(mentions[0].context).toContain('Mentions Delta');
  });

  it('lists broken links', async () => {
    const { index } = await makeIndex(files);
    const broken = index.getBrokenLinks();
    expect(broken.map((link) => link.raw)).toContain('Missing');
    expect(broken.every((link) => link.target === null)).toBe(true);
  });

  it('aggregates tags and filters notes by nested tag prefix', async () => {
    const { index } = await makeIndex(files);
    const tags = index.getTags();
    expect(tags).toEqual(
      expect.arrayContaining([
        { name: 'work', count: 1 },
        { name: 'nested/tag', count: 1 },
      ]),
    );
    expect(index.getNotesByTag('#work')).toEqual(['Alpha.md']);
    expect(index.getNotesByTag('nested')).toEqual(['folder/Gamma.md']);
  });

  it('re-resolves links when a previously missing note appears', async () => {
    const { index, storage } = await makeIndex({
      'A.md': 'See [[Later]].',
    });
    expect(index.getNote('A.md')!.links[0].target).toBeNull();
    await storage.writeText('Later.md', '# Later');
    await index.updateFile('Later.md');
    expect(index.getNote('A.md')!.links[0].target).toBe('Later.md');
    expect(index.getBrokenLinks()).toHaveLength(0);
  });

  it('drops backlinks after a note is removed', async () => {
    const { index } = await makeIndex(files);
    expect(index.getBacklinks('Alpha.md')).toHaveLength(1);
    await index.removeFile('Beta.md');
    expect(index.getBacklinks('Alpha.md')).toHaveLength(0);
    expect(index.getNote('Beta.md')).toBeNull();
  });

  it('ignores hidden folders and node_modules', async () => {
    const { index } = await makeIndex({
      'A.md': '# A',
      '.trash/old.md': '# Old',
      'node_modules/pkg/readme.md': '# Pkg',
    });
    expect(index.getAllNotes().map((note) => note.path)).toEqual(['A.md']);
  });
});
