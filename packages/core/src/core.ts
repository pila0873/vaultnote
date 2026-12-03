// createCore: wires storage, vault, index, graph, search and the event bus.
// documents/calendar/sync грузятся динамически: exceljs/mammoth/pdfjs/ical.js
// не должны попадать в стартовый бандл (см. vite build).

import { EventBusImpl } from './events';
import { GraphServiceImpl } from './graph';
import { IndexServiceImpl } from './index-service';
import { SearchServiceImpl } from './search';
import type { CoreAPI, Platform, VaultChange } from './types';
import { VaultServiceImpl } from './vault';

export async function createCore(platform: Platform): Promise<CoreAPI> {
  const events = new EventBusImpl();
  const index = new IndexServiceImpl(platform.storage, events);
  const vault = new VaultServiceImpl(platform.storage, async () => {
    await index.rebuild();
  });

  const [{ createDocumentService }, { createCalendarService }, { createSyncService }] =
    await Promise.all([import('./documents'), import('./calendar'), import('./sync')]);

  let updates: Promise<void> = Promise.resolve();
  vault.on('change', (change: VaultChange) => {
    events.emit('vault:changed', change);
    updates = updates
      .then(async () => {
        if (change.type === 'delete') await index.removeFile(change.path);
        else await index.updateFile(change.path);
      })
      .catch((error) => {
        console.error('[vaultnote] index update failed', error);
      });
  });

  return {
    vault,
    index,
    graph: new GraphServiceImpl(index),
    search: new SearchServiceImpl(index),
    documents: createDocumentService(platform, vault),
    calendar: createCalendarService(platform, vault, events),
    sync: createSyncService(platform, vault, index, { events }),
    events,
  };
}
