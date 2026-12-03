import { describe, expect, it } from 'vitest';
import {
  createSyncService,
  GitHubProvider,
  SYNC_CONFIG_PATH,
  type SyncServiceExt,
} from '../sync';
import type { SyncProvider, VaultService } from '../types';
import {
  createMemoryIndex,
  createMemoryVault,
  createPlatformHarness,
} from './calendar-sync-testkit';
import { createFakeEventBus, createGitHubServer, type GitHubServerOptions } from './sync-github-mock';

const TOKEN = 'ghp_secret_token_value';
const FIXED_NOW = Date.parse('2026-12-03T12:00:00.000Z');

interface Harness {
  storage: ReturnType<typeof createPlatformHarness>['storage'];
  vault: VaultService & { files: Map<string, string> };
  server: ReturnType<typeof createGitHubServer>;
  bus: ReturnType<typeof createFakeEventBus>;
  sync: SyncServiceExt;
  github: SyncProvider;
}

function setup(initial: Record<string, string> = {}, opts: GitHubServerOptions = {}): Harness {
  const { platform, storage } = createPlatformHarness();
  const vault = createMemoryVault();
  const index = createMemoryIndex();
  const server = createGitHubServer(initial, opts);
  const bus = createFakeEventBus();
  const sync = createSyncService(platform, vault, index, {
    fetch: server.fetchImpl,
    now: () => FIXED_NOW,
    events: bus,
  });
  const github = sync.providers().find((p) => p.id === 'github');
  if (!github) throw new Error('github provider missing');
  return { storage, vault, server, bus, sync, github };
}

describe('GitHubProvider — config', () => {
  it('validates owner/repo, persists config without the PAT', async () => {
    const { sync, github, storage } = setup();

    await expect(github.connect({ repo: 'not a repo', token: TOKEN })).rejects.toMatchObject({
      code: 'PARSE',
    });

    await github.connect({ repo: 'me/vault', branch: 'main', token: TOKEN });

    expect(await sync.getConfig('github')).toEqual({ repo: 'me/vault', branch: 'main', path: '' });
    expect(sync.hasToken('github')).toBe(true);

    const configFile = await storage.readText(SYNC_CONFIG_PATH);
    expect(configFile).not.toContain(TOKEN);
    expect(configFile).toContain('me/vault');

    // Blank token on reconnect keeps the stored one.
    await github.connect({ repo: 'me/vault', branch: 'dev' });
    expect(sync.hasToken('github')).toBe(true);
    expect((await sync.getConfig('github'))?.branch).toBe('dev');
  });

  it('lists recent commits on the configured branch', async () => {
    const { sync, github } = setup();
    await github.connect({ repo: 'me/vault', token: TOKEN });
    const commits = await (github as GitHubProvider).commits(3);
    expect(commits).toEqual([
      { sha: 'abc1234', message: 'seed commit', date: '2026-12-01T00:00:00.000Z' },
    ]);
  });
});

describe('GitHubProvider — pull', () => {
  it('walks the tree, writes text files, skips binaries and dotfolders', async () => {
    const { github, vault, server, sync } = setup({
      'notes/a.md': '# A',
      'notes/sub/b.md': '# B',
      'assets/logo.png': 'not really binary',
      '.vault/config.json': '{"hijack":true}',
    });

    await github.connect({ repo: 'me/vault', token: TOKEN });
    const result = await github.pull();

    expect(result.pulled).toBe(2);
    expect(result.pushed).toBe(0);
    expect(result.conflicts).toEqual([]);
    expect(vault.files.get('notes/a.md')).toBe('# A');
    expect(vault.files.get('notes/sub/b.md')).toBe('# B');
    expect(vault.files.has('assets/logo.png')).toBe(false);
    expect(vault.files.has('.vault/config.json')).toBe(false);

    expect(server.calls[0].authorization).toBe(`Bearer ${TOKEN}`);
    expect(server.calls[0].search).toContain('ref=main');

    const status = await github.status();
    expect(status.state).toBe('idle');
    expect(status.lastSync).toBe('2026-12-03T12:00:00.000Z');
    expect(sync.getState().status.state).toBe('idle');
  });

  it('maps a 401 to an error status without leaking the token', async () => {
    const { github } = setup({}, { rejectAuth: true });
    await github.connect({ repo: 'me/vault', token: TOKEN });

    await expect(github.pull()).rejects.toThrow(/401/);

    const status = await github.status();
    expect(status.state).toBe('error');
    expect(JSON.stringify(status)).not.toContain(TOKEN);
  });

  it('reports offline when fetch itself throws', async () => {
    const { platform } = createPlatformHarness();
    const sync = createSyncService(platform, createMemoryVault(), createMemoryIndex(), {
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
      now: () => FIXED_NOW,
    });
    const github = sync.providers()[0];
    await github.connect({ repo: 'me/vault', token: TOKEN });

    await expect(github.pull()).rejects.toThrow();

    const state = sync.getState();
    expect(state.status.state).toBe('offline');
    expect((await github.status()).state).toBe('offline');
  });
});

describe('GitHubProvider — push', () => {
  it('updates existing files with sha and creates new files without sha', async () => {
    const { github, vault, server } = setup({ 'notes/a.md': 'v1' });
    await github.connect({ repo: 'me/vault', token: TOKEN });

    // Baseline comes from a pull, so the local edit below is a real change.
    await github.pull();
    expect(vault.files.get('notes/a.md')).toBe('v1');

    await vault.write('notes/a.md', 'v2');
    await vault.create('notes/b.md', 'brand new');

    const result = await github.push();
    expect(result.pushed).toBe(2);
    expect(result.pulled).toBe(0);
    expect(result.conflicts).toEqual([]);
    expect(server.repo.get('notes/a.md')).toBe('v2');
    expect(server.repo.get('notes/b.md')).toBe('brand new');

    const puts = server.calls.filter((c) => c.method === 'PUT');
    const update = puts.find((c) => c.path.endsWith('/contents/notes/a.md'));
    const create = puts.find((c) => c.path.endsWith('/contents/notes/b.md'));
    expect(typeof update?.body?.sha).toBe('string');
    expect(create?.body?.sha).toBeUndefined();
    expect(create?.body?.branch).toBe('main');
  });

  it('is a no-op when local and remote already match', async () => {
    const { github, server } = setup({ 'notes/a.md': 'same' });
    await github.connect({ repo: 'me/vault', token: TOKEN });
    await github.pull();

    const result = await github.push();
    expect(result.pushed).toBe(0);
    expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });
});

describe('SyncService — service surface', () => {
  it('exposes four providers and honest NOT_IMPLEMENTED stubs', async () => {
    const { sync } = setup();

    expect(sync.providers().map((p) => p.id)).toEqual([
      'github',
      'own-server',
      'google-drive',
      'dropbox',
    ]);

    for (const id of ['own-server', 'google-drive', 'dropbox']) {
      const provider = sync.providers().find((p) => p.id === id);
      if (!provider) throw new Error(`missing ${id}`);

      await provider.connect({ endpoint: 'https://sync.example.com', path: 'vault', token: TOKEN });
      expect(await sync.getConfig(id)).toMatchObject({ path: 'vault' });
      await expect(provider.pull()).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
      await expect(provider.push()).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
      await provider.disconnect();
      expect(await sync.getConfig(id)).toBeNull();
    }
  });

  it('syncNow pulls, pushes and emits sync:status on the bus', async () => {
    const { sync, bus, server } = setup({ 'notes/a.md': 'remote' });
    const github = sync.providers()[0];
    await github.connect({ repo: 'me/vault', token: TOKEN });
    bus.emitted.length = 0;

    const result = await sync.syncNow('github');
    expect(result.pulled).toBe(1);
    expect(result.at).toBe('2026-12-03T12:00:00.000Z');

    const states = bus.emitted.filter((e) => e.event === 'sync:status').map((e) => (e.payload as { state: string }).state);
    expect(states[0]).toBe('syncing');
    expect(states[states.length - 1]).toBe('idle');
    expect(sync.getState().lastResult?.pulled).toBe(1);
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);

    await expect(sync.syncNow('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
