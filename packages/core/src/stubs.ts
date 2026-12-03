// Contract-shaped stubs for services owned by other agents (documents, calendar, sync).
// Every call fails loudly with NOT_IMPLEMENTED instead of returning an empty value.

import { VaultError } from './types';
import type { CalendarService, DocumentService, SyncService } from './types';

function notImplemented(what: string): never {
  throw new VaultError('NOT_IMPLEMENTED', `${what} is not implemented yet`);
}

export function createStubDocuments(): DocumentService {
  return {
    kindOf: () => notImplemented('documents.kindOf'),
    readPdf: async () => notImplemented('documents.readPdf'),
    readDocxHtml: async () => notImplemented('documents.readDocxHtml'),
    readXlsx: async () => notImplemented('documents.readXlsx'),
    annotations: async () => notImplemented('documents.annotations'),
    saveAnnotations: async () => notImplemented('documents.saveAnnotations'),
  };
}

export function createStubCalendar(): CalendarService {
  return {
    list: async () => notImplemented('calendar.list'),
    get: async () => notImplemented('calendar.get'),
    create: async () => notImplemented('calendar.create'),
    update: async () => notImplemented('calendar.update'),
    remove: async () => notImplemented('calendar.remove'),
    importIcs: async () => notImplemented('calendar.importIcs'),
    exportIcs: async () => notImplemented('calendar.exportIcs'),
    providers: () => notImplemented('calendar.providers'),
    connect: async () => notImplemented('calendar.connect'),
    disconnect: async () => notImplemented('calendar.disconnect'),
  };
}

export function createStubSync(): SyncService {
  return {
    providers: () => notImplemented('sync.providers'),
    register: () => notImplemented('sync.register'),
    syncNow: async () => notImplemented('sync.syncNow'),
    getState: () => notImplemented('sync.getState'),
  };
}
