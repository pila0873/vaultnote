import { describe, expect, it } from 'vitest';
import { makeIndex } from './helpers';

const files = {
  'work/Notes.md': [
    '---',
    'title: Meeting Notes',
    'tags: [work, project/alpha]',
    '---',
    '# Agenda',
    'The needle is in this line, twice: needle.',
    'Another line without it.',
  ].join('\n'),
  'work/Other.md': ['---', 'tags: [work]', '---', 'No match here, just filler.'].join('\n'),
  'personal/Ideas.md': ['---', 'tags: [personal]', '---', 'A stray needle in the haystack.'].join('\n'),
};

describe('search service', () => {
  it('finds case-insensitive substring matches with snippets and line numbers', async () => {
    const { search } = await makeIndex(files);
    const results = await search.query('NEEDLE');
    expect(results.map((result) => result.path)).toEqual([
      'work/Notes.md',
      'personal/Ideas.md',
    ]);
    expect(results[0].score).toBeGreaterThan(results[1].score);
    expect(results[0].matches).toEqual([
      { line: 6, text: 'The needle is in this line, twice: needle.' },
    ]);
    expect(results[0].snippet.length).toBeLessThanOrEqual(200);
  });

  it('boosts title matches', async () => {
    const { search } = await makeIndex(files);
    const results = await search.query('meeting');
    expect(results[0].path).toBe('work/Notes.md');
    expect(results[0].score).toBeGreaterThanOrEqual(30);
  });

  it('filters by tags, including nested prefixes', async () => {
    const { search } = await makeIndex(files);
    const results = await search.query('needle', { tags: ['work'] });
    expect(results.map((result) => result.path)).toEqual(['work/Notes.md']);
    const nested = await search.query('needle', { tags: ['project/alpha'] });
    expect(nested.map((result) => result.path)).toEqual(['work/Notes.md']);
  });

  it('returns tag-filtered results for an empty query', async () => {
    const { search } = await makeIndex(files);
    const results = await search.query('', { tags: ['personal'] });
    expect(results.map((result) => result.path)).toEqual(['personal/Ideas.md']);
  });

  it('returns nothing for an empty query without tags', async () => {
    const { search } = await makeIndex(files);
    expect(await search.query('')).toEqual([]);
  });

  it('respects the limit', async () => {
    const { search } = await makeIndex(files);
    const results = await search.query('needle', { limit: 1 });
    expect(results).toHaveLength(1);
  });
});
