// XlsxViewer: таблица листов из WorkbookData (значения + формулы строкой).
// Рендер ограничен, чтобы огромный лист не вешал DOM; границы видны в подписи.

import { useEffect, useMemo, useState } from 'react';

import type { DocumentService, SheetCell, WorkbookData, WorkbookSheet } from '@vaultnote/core';

interface XlsxViewerProps {
  path: string;
  documents: DocumentService;
}

type LoadState = 'loading' | 'ready' | 'error';

const MAX_RENDER_ROWS = 2000;
const MAX_RENDER_COLS = 100;

export default function XlsxViewer({ path, documents }: XlsxViewerProps) {
  const [workbook, setWorkbook] = useState<WorkbookData | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [activeSheet, setActiveSheet] = useState(0);

  useEffect(() => {
    let cancelled = false;

    setState('loading');
    setError(null);
    setWorkbook(null);
    setActiveSheet(0);

    documents
      .readXlsx(path)
      .then((value) => {
        if (cancelled) return;
        setWorkbook(value);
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

  if (state === 'error') {
    return (
      <div className="vn-doc-message vn-doc-message-error">
        <strong>XLSX не открылся</strong>
        <span>{error}</span>
      </div>
    );
  }

  if (state === 'loading' || workbook === null) {
    return <div className="vn-doc-message">Загрузка XLSX…</div>;
  }

  if (workbook.sheets.length === 0) {
    return <div className="vn-doc-message">В книге нет листов.</div>;
  }

  const sheet = workbook.sheets[Math.min(activeSheet, workbook.sheets.length - 1)];

  return (
    <div className="vn-xlsx">
      <div className="vn-xlsx-tabs" role="tablist" aria-label="Листы">
        {workbook.sheets.map((item, index) => (
          <button
            key={`${item.name}:${index}`}
            type="button"
            role="tab"
            aria-selected={index === activeSheet}
            className={`vn-xlsx-tab${index === activeSheet ? ' is-active' : ''}`}
            onClick={() => setActiveSheet(index)}
          >
            {item.name}
          </button>
        ))}
      </div>

      <div className="vn-xlsx-body">
        <SheetTable sheet={sheet} />
      </div>

      <div className="vn-xlsx-status">
        {sheet.name}: {sheet.rows} × {sheet.cols}
        {sheet.rows > MAX_RENDER_ROWS || sheet.cols > MAX_RENDER_COLS
          ? ` · показаны первые ${Math.min(sheet.rows, MAX_RENDER_ROWS)} × ${Math.min(sheet.cols, MAX_RENDER_COLS)}`
          : ''}
      </div>
    </div>
  );
}

function SheetTable({ sheet }: { sheet: WorkbookSheet }) {
  const rows = Math.min(sheet.rows, MAX_RENDER_ROWS);
  const cols = Math.min(sheet.cols, MAX_RENDER_COLS);

  const columnLetters = useMemo(
    () => Array.from({ length: cols }, (_, index) => columnLetter(index + 1)),
    [cols],
  );

  if (rows === 0 || cols === 0) {
    return <div className="vn-doc-message">Лист пуст.</div>;
  }

  return (
    <table className="vn-xlsx-table">
      <thead>
        <tr>
          <th className="vn-xlsx-corner" scope="col" aria-label="Строка" />
          {columnLetters.map((letter) => (
            <th key={letter} scope="col" className="vn-xlsx-col-head">
              {letter}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, rowIndex) => (
          <tr key={rowIndex}>
            <th scope="row" className="vn-xlsx-row-head">
              {rowIndex + 1}
            </th>
            {Array.from({ length: cols }, (_, colIndex) => {
              const cell = sheet.data[rowIndex]?.[colIndex];
              return (
                <td key={colIndex} className={cellClass(cell)}>
                  {cell ? <CellContent cell={cell} /> : null}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CellContent({ cell }: { cell: SheetCell }) {
  const value = formatValue(cell.v);
  if (cell.f) {
    return (
      <span className="vn-xlsx-formula" title={`=${cell.f}${value ? ` → ${value}` : ''}`}>
        {value || '·'}
        <span className="vn-xlsx-formula-badge" aria-hidden="true">
          ƒ
        </span>
      </span>
    );
  }
  return <>{value}</>;
}

function cellClass(cell: SheetCell | undefined): string {
  if (!cell) return '';
  if (typeof cell.v === 'number') return 'is-number';
  if (typeof cell.v === 'boolean') return 'is-boolean';
  return '';
}

function formatValue(value: SheetCell['v']): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return value;
}

/** 1 → A, 26 → Z, 27 → AA (как в Excel). */
function columnLetter(index: number): string {
  let value = index;
  let out = '';
  while (value > 0) {
    const rem = (value - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    value = Math.floor((value - 1) / 26);
  }
  return out || 'A';
}
