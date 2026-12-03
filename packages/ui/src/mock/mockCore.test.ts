import { describe, expect, it } from 'vitest';
import { createBrowserPlatform } from '../platform/browser';
import { createMockCore } from './mockCore';

async function boot() {
  const platform = createBrowserPlatform();
  const core = await createMockCore(platform);
  return { platform, core };
}

describe('mock core на демо-vault', () => {
  it('индексирует заметки, ссылки и теги', async () => {
    const { core } = await boot();
    const notes = core.index.getAllNotes();

    expect(notes.length).toBeGreaterThanOrEqual(7);

    const readme = core.index.getNote('README.md');
    expect(readme?.title).toBe('Vaultnote');
    expect(readme?.tags).toContain('start');

    const resolved = readme?.links.filter((link) => link.target) ?? [];
    expect(resolved.length).toBeGreaterThanOrEqual(3);

    expect(core.index.getBrokenLinks()).toHaveLength(0);
  });

  it('строит backlinks с контекстом', async () => {
    const { core } = await boot();
    const backlinks = core.index.getBacklinks('Projects/Vaultnote.md');

    expect(backlinks.length).toBeGreaterThan(0);
    expect(backlinks.every((ref) => ref.context.length <= 200)).toBe(true);
    expect(backlinks.some((ref) => ref.source === 'README.md')).toBe(true);
  });

  it('отдаёт локальный граф вокруг заметки', async () => {
    const { core } = await boot();
    const graph = core.graph.getGraph({ center: 'README.md', depth: 2 });

    expect(graph.nodes.some((node) => node.id === 'README.md')).toBe(true);
    expect(graph.edges.length).toBeGreaterThan(0);

    const tagGraph = core.graph.getGraph({ center: 'README.md', depth: 2, includeTags: true });
    expect(tagGraph.nodes.some((node) => node.kind === 'tag')).toBe(true);
  });

  it('ищет по тексту', async () => {
    const { core } = await boot();
    const results = await core.search.query('граф');

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].matches.length).toBeGreaterThan(0);
  });

  it('сохраняет правку и пересобирает ссылки', async () => {
    const { core } = await boot();
    await core.vault.write(
      'Notes/Zettelkasten.md',
      '# Zettelkasten\n\nСм. [[README]].\n\n#notes #methodology\n',
    );

    const note = core.index.getNote('Notes/Zettelkasten.md');
    expect(note?.links[0].target).toBe('README.md');

    const backlinks = core.index.getBacklinks('README.md');
    expect(backlinks.some((ref) => ref.source === 'Notes/Zettelkasten.md')).toBe(true);
  });

  it('создаёт и удаляет заметки', async () => {
    const { core } = await boot();
    await core.vault.create('Inbox/New note.md', '# Новая\n\n#inbox\n');

    expect(core.index.getNote('Inbox/New note.md')).not.toBeNull();
    expect(core.index.getTags().some((tag) => tag.name === 'inbox')).toBe(true);

    await core.vault.trash('Inbox/New note.md');
    expect(core.index.getNote('Inbox/New note.md')).toBeNull();
  });
});
