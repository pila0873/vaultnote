// DocumentRouter: точка интеграции с оболочкой UI.
//
//   <DocumentRouter path={path} platform={platform} documents={core.documents} />
//
// Выбирает viewer по расширению и даёт escape hatch «открыть во внешнем приложении».

import { useMemo, useState } from 'react';

import type { DocKind, DocumentService, Platform } from '@vaultnote/core';

import DocxViewer from './DocxViewer';
import PdfViewer from './PdfViewer';
import XlsxViewer from './XlsxViewer';
import './documents.css';

export interface DocumentRouterProps {
  /** Путь внутри vault, POSIX-разделители. */
  path: string;
  platform: Platform;
  documents: DocumentService;
}

export function DocumentRouter({ path, platform, documents }: DocumentRouterProps) {
  const kind = useMemo<DocKind>(() => documents.kindOf(path), [documents, path]);
  const [externalState, setExternalState] = useState<'idle' | 'opening' | 'error'>('idle');
  const [externalError, setExternalError] = useState<string | null>(null);

  const openExternal = async () => {
    setExternalState('opening');
    setExternalError(null);
    try {
      await platform.openExternal(externalTarget(platform, path));
      setExternalState('idle');
    } catch (error) {
      setExternalState('error');
      setExternalError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="vn-doc-root">
      <h1 className="sr-only">Документ: {baseName(path)}</h1>
      <header className="vn-doc-header">
        <div className="vn-doc-heading">
          <span className="vn-doc-name" title={path}>
            {baseName(path)}
          </span>
          <span className={`vn-doc-badge vn-doc-badge-${kind}`}>{kindLabel(kind)}</span>
        </div>
        <div className="vn-doc-header-actions">
          {externalState === 'error' && externalError !== null && (
            <span className="vn-doc-hint vn-doc-hint-error" title={externalError}>
              внешнее приложение: ошибка
            </span>
          )}
          <button
            type="button"
            className="vn-doc-button"
            onClick={() => void openExternal()}
            disabled={externalState === 'opening'}
          >
            {externalState === 'opening' ? 'Открываю…' : 'Открыть во внешнем приложении'}
          </button>
        </div>
      </header>

      <div className="vn-doc-body">
        {kind === 'pdf' && <PdfViewer path={path} documents={documents} />}
        {kind === 'docx' && <DocxViewer path={path} documents={documents} />}
        {kind === 'xlsx' && <XlsxViewer path={path} documents={documents} />}
        {kind === 'md' && (
          <div className="vn-doc-message">
            Markdown открывается в редакторе заметок, а не в просмотрщике документов.
          </div>
        )}
        {kind === 'unknown' && (
          <div className="vn-doc-message">
            Формат не поддерживается встроенным просмотрщиком. Используйте внешнее приложение.
          </div>
        )}
      </div>
    </div>
  );
}

export default DocumentRouter;

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function kindLabel(kind: DocKind): string {
  switch (kind) {
    case 'pdf':
      return 'PDF';
    case 'docx':
      return 'DOCX';
    case 'xlsx':
      return 'XLSX';
    case 'md':
      return 'Markdown';
    default:
      return 'файл';
  }
}

/**
 * Platform.openExternal ждёт абсолютный путь (Tauri opener / Android FileOpener).
 * Корень берём из адаптера; если он пуст (browser mock), отдаём относительный путь.
 */
function externalTarget(platform: Platform, path: string): string {
  let root = '';
  try {
    root = platform.storage.root();
  } catch {
    root = '';
  }
  if (root === '') return path;
  const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  return `${root.replace(/[\\/]+$/, '')}${separator}${path}`;
}
