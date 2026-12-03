// DocxViewer: HTML от mammoth внутри sandbox-iframe.
//
// iframe нужен по двум причинам: стили документа не протекают в приложение,
// и sandbox (без allow-scripts) не даёт выполнить ничего из документа.
// allow-same-origin оставлен только для измерения высоты контента.

import { useEffect, useRef, useState } from 'react';

import type { DocumentService } from '@vaultnote/core';

interface DocxViewerProps {
  path: string;
  documents: DocumentService;
}

type LoadState = 'loading' | 'ready' | 'error';

const FRAME_STYLE = `
  :root { color-scheme: light; }
  html, body { margin: 0; padding: 0; background: transparent; }
  body {
    box-sizing: border-box;
    max-width: 860px;
    margin: 0 auto;
    padding: 32px 40px 48px;
    font: 15px/1.6 -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    color: #1f2328;
    overflow-wrap: break-word;
  }
  h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.4em 0 0.5em; }
  h1 { font-size: 1.9em; }
  h2 { font-size: 1.5em; }
  h3 { font-size: 1.25em; }
  p { margin: 0 0 0.85em; }
  a { color: #0b6bcb; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; margin: 1em 0; max-width: 100%; }
  td, th { border: 1px solid #d0d7de; padding: 6px 10px; vertical-align: top; }
  th { background: #f6f8fa; }
  ul, ol { padding-left: 1.6em; margin: 0 0 0.85em; }
  blockquote {
    margin: 0 0 0.85em;
    padding: 0 0 0 14px;
    border-left: 3px solid #d0d7de;
    color: #57606a;
  }
  pre { background: #f6f8fa; padding: 10px 12px; overflow: auto; }
  code { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; }
`;

export default function DocxViewer({ path, documents }: DocxViewerProps) {
  const [html, setHtml] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [frameHeight, setFrameHeight] = useState(600);
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let cancelled = false;

    setState('loading');
    setError(null);
    setHtml(null);

    documents
      .readDocxHtml(path)
      .then((value) => {
        if (cancelled) return;
        setHtml(value);
        setState('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [path, documents]);

  const measure = () => {
    const frame = frameRef.current;
    const body = frame?.contentDocument?.body;
    if (!body) return;
    // +32px: запас под margin/padding, чтобы не появлялся внутренний скролл.
    setFrameHeight(Math.max(320, Math.ceil(body.scrollHeight) + 32));
  };

  if (state === 'error') {
    return (
      <div className="vn-doc-message vn-doc-message-error">
        <strong>DOCX не открылся</strong>
        <span>{error}</span>
      </div>
    );
  }

  if (state === 'loading' || html === null) {
    return <div className="vn-doc-message">Загрузка DOCX…</div>;
  }

  return (
    <div className="vn-docx">
      <iframe
        ref={frameRef}
        className="vn-docx-frame"
        title={`DOCX: ${baseName(path)}`}
        sandbox="allow-same-origin"
        srcDoc={buildDocument(html)}
        style={{ height: `${frameHeight}px` }}
        onLoad={measure}
      />
    </div>
  );
}

function buildDocument(bodyHtml: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${FRAME_STYLE}</style></head><body>${bodyHtml}</body></html>`;
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}
