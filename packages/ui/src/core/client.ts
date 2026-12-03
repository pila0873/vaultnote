// Единственное место, где UI получает ядро.
// Сначала пробуем настоящее createCore из @vaultnote/core; если оно ещё не
// реализовано (или падает на старте) — поднимаем mock на том же Platform.

import { createCore } from '@vaultnote/core';
import type { CoreAPI, Platform } from '@vaultnote/core';
import { createMockCore } from '../mock/mockCore';

export type CoreSource = 'core' | 'mock';

export interface CoreBootResult {
  core: CoreAPI;
  source: CoreSource;
  error?: unknown;
}

function needsRebuild(core: CoreAPI): boolean {
  try {
    return core.index.getAllNotes().length === 0;
  } catch {
    return true;
  }
}

export async function bootCore(platform: Platform, root: string): Promise<CoreBootResult> {
  try {
    const core = await createCore(platform);
    await core.vault.open(root);
    if (needsRebuild(core)) await core.index.rebuild();
    return { core, source: 'core' };
  } catch (error) {
    const core = await createMockCore(platform);
    return { core, source: 'mock', error };
  }
}
