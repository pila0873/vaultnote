// Точка входа фичи «Документы» для UI-оболочки.
//
// Интеграция:
//   import { DocumentRouter } from '@vaultnote/ui/features/documents';
//   <DocumentRouter path={activePath} platform={platform} documents={core.documents} />

export { DocumentRouter } from './DocumentRouter';
export type { DocumentRouterProps } from './DocumentRouter';
export { default as PdfViewer } from './PdfViewer';
export { default as DocxViewer } from './DocxViewer';
export { default as XlsxViewer } from './XlsxViewer';
