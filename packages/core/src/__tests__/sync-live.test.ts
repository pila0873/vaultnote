import { describe, expect, it } from 'vitest';
import { createSyncService } from '../sync';
import {
  createMemoryIndex,
  createMemoryVault,
  createPlatformHarness,
} from './calendar-sync-testkit';

// Живой тест против реального приватного репозитория.
// Запускается только при наличии env:
//   LIVE_GITHUB_TOKEN=... LIVE_GITHUB_REPO=owner/private-vault
// По умолчанию скипается, чтобы CI не ходил в сеть.

const TOKEN = process.env.LIVE_GITHUB_TOKEN;
const REPO = process.env.LIVE_GITHUB_REPO;
const live = TOKEN && REPO ? describe : describe.skip;

live('GitHubProvider — live repo', () => {
  it(
    'pushes a note and pulls it back into a clean vault',
    async () => {
      const path = `notes/live-smoke-${Date.now()}.md`;
      const content = `# live smoke\n\n- at ${new Date().toISOString()}\n\n#sync\n`;

      const a = createPlatformHarness();
      const vaultA = createMemoryVault();
      const syncA = createSyncService(a.platform, vaultA, createMemoryIndex());
      const ghA = syncA.providers().find((p) => p.id === 'github');
      expect(ghA).toBeTruthy();

      await ghA!.connect({ repo: REPO!, branch: 'main', token: TOKEN! });
      await vaultA.write(path, content);
      const pushed = await ghA!.push();
      expect(pushed.pushed).toBeGreaterThan(0);
      expect(pushed.conflicts).toEqual([]);

      const b = createPlatformHarness();
      const vaultB = createMemoryVault();
      const syncB = createSyncService(b.platform, vaultB, createMemoryIndex());
      const ghB = syncB.providers().find((p) => p.id === 'github');
      expect(ghB).toBeTruthy();

      await ghB!.connect({ repo: REPO!, branch: 'main', token: TOKEN! });
      const pulled = await ghB!.pull();
      expect(pulled.pulled).toBeGreaterThan(0);
      await expect(vaultB.read(path)).resolves.toBe(content);

      // Чистим тестовый файл, чтобы не засорять vault.
      const api = `https://api.github.com/repos/${REPO}/contents/${path}`;
      const headers = {
        Authorization: `Bearer ${TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'vaultnote-live-test',
      };
      const meta = (await fetch(`${api}?ref=main`, { headers }).then((r) => r.json())) as {
        sha?: string;
      };
      if (meta.sha) {
        await fetch(api, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ message: 'vaultnote: live smoke cleanup', sha: meta.sha, branch: 'main' }),
        });
      }
    },
    60_000,
  );
});
