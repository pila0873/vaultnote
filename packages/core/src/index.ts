// Public barrel for the vaultnote core. UI imports only from here.

export * from './types';
export * from './utils';

export { EventBusImpl } from './events';
export { MemoryStorageAdapter } from './storage/memory';
export { VaultServiceImpl } from './vault';
export { IndexServiceImpl, fileKindOf } from './index-service';
export { GraphServiceImpl } from './graph';
export { SearchServiceImpl } from './search';
export { parseMarkdown, splitFrontmatter } from './markdown';
export type { ParsedMarkdown } from './markdown';
export { createStubCalendar, createStubDocuments, createStubSync } from './stubs';
export * from './crypto';
// documents/calendar/sync намеренно не реэкспортируются из барреля:
// их статический импорт затягивает exceljs/mammoth/pdfjs в стартовый чанк.
// createCore подгружает их динамически. Фабрики доступны по прямым путям.
export { createCore } from './core';
