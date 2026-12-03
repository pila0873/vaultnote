import { describe, expect, it } from 'vitest';
import { createSyncService } from '../sync';
import type { SyncProvider } from '../types';
import {
  createMemoryIndex,
  createMemoryVault,
  createPlatformHarness,
} from './calendar-sync-testkit';
import { createGitHubServer } from './sync-github-mock';

const TOKEN = 'ghp_conflict_token';
const FIXED_NOW = Date.parse('2026-12-03T12:00:00.000Z');

function setup(repoFiles: Record<string, string>, vaultFiles: Record<string, string> = {}) {
  const { platform } = createPlatformHarness();
  const vault = createMemoryVault(vaultFiles);
  const server = createGitHubServer(repoFiles);
  const sync = createSyncService(platform, vault, createMemoryIndex(), {
    fetch: server.fetchImpl,
    now: () => FIXED_NOW,
  });
  const github = sync.providers().find((p) => p.id === 'github') as SyncProvider;
  return { vault, server, sync, github };
}

describe('sync conflicts — file level, no CRDT', () => {
  it('pull keeps the diverged local file as <name>.conflict-<ts> and takes remote', async () => {
    const { vault, server, github } = setup({ 'notes/a.md': 'v1' });
    await github.connect({ repo: 'me/vault', token: TOKEN });

    // Baseline: local == remote == v1.
    await github.pull();
    expect(vault.files.get('notes/a.md')).toBe('v1');

    // Both sides move after the baseline.
    await vault.write('notes/a.md', 'local edit');
    server.repo.set('notes/a.md', 'remote edit');

    const result = await github.pull();

    expect(result.conflicts).toHaveLength(1);
    const conflict = result.conflicts[0];
    expect(conflict).toMatch(/^notes\/a\.conflict-[\w.-]+\.md$/);
    expect(vault.files.get(conflict)).toBe('local edit');
    expect(vault.files.get('notes/a.md')).toBe('remote edit');
    expect(result.pulled).toBe(1);
  });

  it('treats an unsynced local file that differs from remote as a conflict', async () => {
    const { vault, github } = setup({ 'notes/x.md': 'remote' }, { 'notes/x.md': 'local' });
    await github.connect({ repo: 'me/vault', token: TOKEN });

    const result = await github.pull();

    expect(result.conflicts).toHaveLength(1);
    expect(vault.files.get(result.conflicts[0])).toBe('local');
    expect(vault.files.get('notes/x.md')).toBe('remote');
  });

  it('push saves the local side as a conflict and leaves the remote branch alone', async () => {
    const { vault, server, github } = setup({ 'notes/a.md': 'v1' });
    await github.connect({ repo: 'me/vault', token: TOKEN });
    await github.pull();

    await vault.write('notes/a.md', 'local v2');
    server.repo.set('notes/a.md', 'remote v2');
    const putsBefore = server.calls.filter((c) => c.method === 'PUT').length;

    const result = await github.push();

    expect(result.pushed).toBe(0);
    expect(result.conflicts).toHaveLength(1);
    const conflict = result.conflicts[0];
    expect(vault.files.get(conflict)).toBe('local v2');
    expect(server.repo.get('notes/a.md')).toBe('remote v2');
    expect(server.calls.filter((c) => c.method === 'PUT').length).toBe(putsBefore);
  });

  it('resolves cleanly after the conflict copy is merged back', async () => {
    const { vault, server, github } = setup({ 'notes/a.md': 'v1' });
    await github.connect({ repo: 'me/vault', token: TOKEN });
    await github.pull();

    await vault.write('notes/a.md', 'local v2');
    server.repo.set('notes/a.md', 'remote v2');
    const first = await github.push();
    expect(first.conflicts).toHaveLength(1);

    // User merges remote + local conflict copy.
    await vault.write('notes/a.md', 'merged v3');
    const second = await github.push();

    expect(second.conflicts).toEqual([]);
    expect(second.pushed).toBe(1);
    expect(server.repo.get('notes/a.md')).toBe('merged v3');
  });
});
