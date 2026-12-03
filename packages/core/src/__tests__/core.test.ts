import { describe, expect, it } from 'vitest';
import { makeCore, tick } from './helpers';

describe('createCore wiring', () => {
  it('opens a vault and rebuilds the index', async () => {
    const { core } = await makeCore({
      'a.md': '# A',
      'dir/b.md': '# B',
    });
    expect(core.vault.root()).toBe('/vault');
    expect(core.index.getAllNotes().map((note) => note.path).sort()).toEqual(['a.md', 'dir/b.md']);

    const tree = await core.vault.tree();
    expect(tree.map((node) => node.name)).toEqual(['dir', 'a.md']);
    expect(tree[0].children?.map((node) => node.name)).toEqual(['b.md']);
  });

  it('keeps the index in sync with vault writes and emits events', async () => {
    const { core } = await makeCore({ 'a.md': '# A' });
    const vaultEvents: string[] = [];
    const indexEvents: string[] = [];
    core.events.on('vault:changed', (change: { type: string; path: string }) => {
      vaultEvents.push(`${change.type}:${change.path}`);
    });
    core.events.on('index:updated', (payload: { path: string }) => {
      indexEvents.push(payload.path);
    });

    await core.vault.create('new.md', '# New');
    await tick();
    await tick();

    expect(vaultEvents).toEqual(['create:new.md']);
    expect(indexEvents).toEqual(['new.md']);
    expect(core.index.getNote('new.md')?.title).toBe('New');
  });

  it('removes deleted files from the index', async () => {
    const { core } = await makeCore({ 'a.md': '# A', 'b.md': '[[a]]' });
    await core.vault.trash('a.md');
    await tick();
    await tick();
    expect(core.index.getNote('a.md')).toBeNull();
    expect(core.index.getNote('b.md')!.links[0].target).toBeNull();
  });

  it('rejects escaping paths', async () => {
    const { core } = await makeCore({ 'a.md': '# A' });
    await expect(core.vault.read('../secret')).rejects.toMatchObject({ code: 'IO' });
    await expect(core.vault.write('C:/Windows/x.md', 'x')).rejects.toMatchObject({ code: 'IO' });
  });

  it('wires the real documents, calendar and sync services', async () => {
    const { core } = await makeCore({ 'a.md': '# A' });
    expect(core.documents.kindOf('report.PDF')).toBe('pdf');
    expect(core.calendar.providers().map((provider) => provider.id)).toEqual([
      'local',
      'google',
      'caldav',
    ]);
    expect(
      await core.calendar.list({ start: '2026-01-01T00:00:00Z', end: '2026-12-31T00:00:00Z' }),
    ).toEqual([]);
    expect(core.sync.providers().map((provider) => provider.id)).toEqual([
      'github',
      'own-server',
      'google-drive',
      'dropbox',
    ]);
    expect(core.sync.getState().status.state).toBe('idle');
  });
});
