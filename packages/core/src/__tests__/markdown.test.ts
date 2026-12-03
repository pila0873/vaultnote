import { describe, expect, it } from 'vitest';
import { parseMarkdown, splitFrontmatter } from '../markdown';

describe('frontmatter', () => {
  it('parses key/value pairs, inline arrays and quoted strings', () => {
    const text = ['---', 'title: "Hello World"', 'tags: [alpha, beta/gamma]', 'draft: true', '---', '# Body'].join('\n');
    const { data, body, bodyStartLine } = splitFrontmatter(text);
    expect(data.title).toBe('Hello World');
    expect(data.tags).toEqual(['alpha', 'beta/gamma']);
    expect(data.draft).toBe(true);
    expect(body).toBe('# Body');
    expect(bodyStartLine).toBe(5);
  });

  it('supports block lists', () => {
    const text = ['---', 'aliases:', '  - First', '  - Second', '---', 'text'].join('\n');
    const { data } = splitFrontmatter(text);
    expect(data.aliases).toEqual(['First', 'Second']);
  });

  it('returns the original text when frontmatter is not closed', () => {
    const text = '---\ntitle: x\nbody';
    const { data, body, bodyStartLine } = splitFrontmatter(text);
    expect(data).toEqual({});
    expect(body).toBe(text);
    expect(bodyStartLine).toBe(0);
  });
});

describe('markdown parser', () => {
  const source = [
    '---',
    'title: Kitchen',
    'tags: [front]',
    'aliases: [Galley]',
    '---',
    '# Heading One',
    'Text with [[Beta]] and [[folder/Gamma|alias G]].',
    'Embed ![[image.png]] and md [site](https://example.com) and [local](notes/Delta.md).',
    'Inline `#notatag` and #real/tag here.',
    'A url https://example.com/page#fragment should not be a tag.',
    '```',
    '#fenced',
    '[[NotALink]]',
    '```',
    '## Heading Two',
  ].join('\n');

  const parsed = parseMarkdown(source, 'Kitchen.md');

  it('uses frontmatter title and aliases', () => {
    expect(parsed.title).toBe('Kitchen');
    expect(parsed.aliases).toEqual(['Galley']);
    expect(parsed.frontmatter.tags).toEqual(['front']);
  });

  it('finds headings with absolute 1-based line numbers', () => {
    expect(parsed.headings).toEqual([
      { level: 1, text: 'Heading One', line: 6 },
      { level: 2, text: 'Heading Two', line: 15 },
    ]);
  });

  it('finds wikilinks, embeds and markdown links', () => {
    const kinds = parsed.links.map((link) => ({ raw: link.raw, kind: link.kind, line: link.line }));
    expect(kinds).toEqual([
      { raw: 'Beta', kind: 'wikilink', line: 7 },
      { raw: 'folder/Gamma|alias G', kind: 'wikilink', line: 7 },
      { raw: 'image.png', kind: 'embed', line: 8 },
      { raw: 'https://example.com', kind: 'mdlink', line: 8 },
      { raw: 'notes/Delta.md', kind: 'mdlink', line: 8 },
    ]);
  });

  it('collects inline and frontmatter tags but skips headings, urls and code', () => {
    expect(parsed.tags).toEqual(['front', 'real/tag']);
  });

  it('ignores links and tags inside fenced code blocks', () => {
    expect(parsed.links.some((link) => link.raw === 'NotALink')).toBe(false);
  });

  it('falls back to the first h1 and then the filename for the title', () => {
    expect(parseMarkdown('# Actual\n', 'notes/File.md').title).toBe('Actual');
    expect(parseMarkdown('plain', 'notes/File.md').title).toBe('File');
  });

  it('keeps heading aliases out of tags', () => {
    const result = parseMarkdown('# Real Heading\nText', 'x.md');
    expect(result.tags).toEqual([]);
  });
});
