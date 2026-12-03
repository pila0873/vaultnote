import { MemoryStorageAdapter } from '../storage/memory';
import { createCore } from '../core';
import { IndexServiceImpl } from '../index-service';
import { GraphServiceImpl } from '../graph';
import { SearchServiceImpl } from '../search';
import { EventBusImpl } from '../events';
import type { CoreAPI, Platform } from '../types';

export function makePlatform(storage: MemoryStorageAdapter): Platform {
  return {
    kind: 'browser',
    storage,
    notifications: {
      requestPermission: async () => false,
      schedule: async () => undefined,
      cancel: async () => undefined,
      listScheduled: async () => [],
    },
    openExternal: async () => undefined,
    appDataDir: async () => '/appdata',
  };
}

export async function makeCore(files: Record<string, string>): Promise<{
  core: CoreAPI;
  storage: MemoryStorageAdapter;
}> {
  const storage = new MemoryStorageAdapter();
  storage.seed(files);
  const core = await createCore(makePlatform(storage));
  await core.vault.open('/vault');
  return { core, storage };
}

export async function makeIndex(files: Record<string, string>): Promise<{
  index: IndexServiceImpl;
  graph: GraphServiceImpl;
  search: SearchServiceImpl;
  storage: MemoryStorageAdapter;
}> {
  const storage = new MemoryStorageAdapter();
  storage.seed(files);
  await storage.init('/vault');
  const events = new EventBusImpl();
  const index = new IndexServiceImpl(storage, events);
  await index.rebuild();
  return {
    index,
    graph: new GraphServiceImpl(index),
    search: new SearchServiceImpl(index),
    storage,
  };
}

export function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
