import { describe, expect, it } from 'vitest';
import { bootCore } from './client';
import { createBrowserPlatform, BROWSER_VAULT_ROOT } from '../platform/browser';

describe('bootCore', () => {
  it('поднимает ядро на browser-адаптере с демо-vault', async () => {
    const platform = createBrowserPlatform();
    const { core, source } = await bootCore(platform, BROWSER_VAULT_ROOT);

    expect(source).toBe('core');

    const notes = core.index.getAllNotes();
    expect(notes.length).toBeGreaterThanOrEqual(7);

    const readme = core.index.getNote('README.md');
    expect(readme).not.toBeNull();
    expect(readme?.tags).toContain('start');

    const backlinks = core.index.getBacklinks('Projects/Vaultnote.md');
    expect(backlinks.length).toBeGreaterThan(0);

    const graph = core.graph.getGraph({ center: 'README.md', depth: 2 });
    expect(graph.nodes.length).toBeGreaterThan(1);

    const results = await core.search.query('граф');
    expect(results.length).toBeGreaterThan(0);

    const tree = await core.vault.tree();
    expect(tree.length).toBeGreaterThan(0);
  });

  it('отражает запись в индексе', async () => {
    const platform = createBrowserPlatform();
    const { core } = await bootCore(platform, BROWSER_VAULT_ROOT);

    await core.vault.write('Notes/Linking Notes.md', '# Связи\n\nСм. [[README]].\n\n#notes\n');
    // индекс обновляется через watcher асинхронно
    await new Promise((resolve) => setTimeout(resolve, 30));

    const note = core.index.getNote('Notes/Linking Notes.md');
    expect(note?.links.some((link) => link.target === 'README.md')).toBe(true);
  });
});
