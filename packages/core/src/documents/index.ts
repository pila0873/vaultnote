// DocumentService — MVP: чтение PDF/DOCX/XLSX и sidecar-аннотации PDF.
//
// Инварианты (docs/CONTRACTS.md §1, §11):
//   * доступ к файлам — только через Platform.storage (ядро не знает про fs/tauri);
//   * все пути относительные, POSIX-разделители, без ведущего слеша;
//   * ошибки ввода — VaultError с кодом.
//
// Sidecar аннотаций: `.vault/annotations/<sha1(path)>.json`. Формат файла —
// { version: 1, path, annotations: [...] }; читатель принимает и голый массив
// (на случай ручной правки/старых сборок).

import mammoth from 'mammoth';
import ExcelJS from 'exceljs';

import type {
  DocKind,
  DocumentService,
  PdfAnnotation,
  Platform,
  SheetCell,
  StorageAdapter,
  VaultService,
  WorkbookData,
  WorkbookSheet,
} from '../types';
import { VaultError } from '../types';
import { sha1Hex } from './hash';

export const ANNOTATIONS_DIR = '.vault/annotations';

/** Границы на размер листа: защита от битого/огромного xlsx (readXlsx не должен вешать UI). */
const MAX_SHEET_ROWS = 5000;
const MAX_SHEET_COLS = 256;

const KIND_BY_EXTENSION: Record<string, DocKind> = {
  pdf: 'pdf',
  docx: 'docx',
  xlsx: 'xlsx',
  md: 'md',
  markdown: 'md',
  canvas: 'canvas',
};

/** Классификация по расширению. Не бросает: неизвестное — 'unknown'. */
export function kindOf(path: string): DocKind {
  const basename = path.slice(path.lastIndexOf('/') + 1);
  const dot = basename.lastIndexOf('.');
  if (dot <= 0) return 'unknown';
  return KIND_BY_EXTENSION[basename.slice(dot + 1).toLowerCase()] ?? 'unknown';
}

export function createDocumentService(platform: Platform, vault: VaultService): DocumentService {
  // vault держим в сигнатуре по контракту (createDocumentService(platform, vault)):
  // все чтения идут через platform.storage, чтобы работать на browser/tauri/capacitor,
  // но корень vault нужен вызывающему коду для escape hatch и внешних путей.
  void vault;

  const storage: StorageAdapter = platform.storage;

  async function requireFile(path: string): Promise<void> {
    let stat: { isDir: boolean } | null;
    try {
      stat = await storage.stat(path);
    } catch (error) {
      throw new VaultError('IO', `не удалось получить stat: ${path}`, error);
    }
    if (!stat || stat.isDir) {
      throw new VaultError('NOT_FOUND', `документ не найден: ${path}`);
    }
  }

  async function readBinary(path: string): Promise<Uint8Array> {
    await requireFile(path);
    try {
      return await storage.readBinary(path);
    } catch (error) {
      if (error instanceof VaultError) throw error;
      throw new VaultError('IO', `не удалось прочитать файл: ${path}`, error);
    }
  }

  return {
    kindOf,

    async readPdf(path: string): Promise<Uint8Array> {
      return readBinary(path);
    },

    async readDocxHtml(path: string): Promise<string> {
      const bytes = await readBinary(path);
      let result: { value: string };
      try {
        result = await mammoth.convertToHtml(mammothInput(bytes), {
          // Картинки в DOCX отдаём как data URI: UI рендерит HTML в sandbox-iframe
          // без доступа к сети и к диску.
          convertImage: mammoth.images.dataUri,
        });
      } catch (error) {
        throw new VaultError('PARSE', `не удалось разобрать DOCX: ${path}`, error);
      }
      if (typeof result.value !== 'string') {
        throw new VaultError('PARSE', `mammoth вернул не HTML: ${path}`);
      }
      return result.value;
    },

    async readXlsx(path: string): Promise<WorkbookData> {
      const bytes = await readBinary(path);
      const workbook = new ExcelJS.Workbook();
      try {
        await workbook.xlsx.load(toArrayBuffer(bytes));
      } catch (error) {
        throw new VaultError('PARSE', `не удалось разобрать XLSX: ${path}`, error);
      }
      return { sheets: workbook.worksheets.map(sheetToData) };
    },

    async annotations(path: string): Promise<PdfAnnotation[]> {
      const file = annotationFilePath(path);
      const stat = await storage.stat(file);
      if (!stat || stat.isDir) return [];

      let raw: string;
      try {
        raw = await storage.readText(file);
      } catch (error) {
        throw new VaultError('IO', `не удалось прочитать аннотации: ${file}`, error);
      }
      if (raw.trim() === '') return [];

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        throw new VaultError('PARSE', `битый JSON аннотаций: ${file}`, error);
      }

      const list = Array.isArray(parsed)
        ? parsed
        : isRecord(parsed) && Array.isArray(parsed.annotations)
          ? parsed.annotations
          : null;
      if (!list) {
        throw new VaultError('PARSE', `ожидался массив аннотаций: ${file}`);
      }
      if (!list.every(isPdfAnnotation)) {
        throw new VaultError('PARSE', `некорректная аннотация в файле: ${file}`);
      }
      return list;
    },

    async saveAnnotations(path: string, list: PdfAnnotation[]): Promise<void> {
      if (!Array.isArray(list)) {
        throw new VaultError('PARSE', 'annotations должен быть массивом');
      }
      const invalidIndex = list.findIndex((item) => !isPdfAnnotation(item));
      if (invalidIndex !== -1) {
        throw new VaultError('PARSE', `некорректная аннотация с индексом ${invalidIndex}`);
      }

      try {
        // mkdir на существующем каталоге может бросать — это ожидаемо и не ошибка.
        await storage.mkdir(ANNOTATIONS_DIR).catch(() => undefined);
        await storage.writeText(annotationFilePath(path), serializeSidecar(path, list));
      } catch (error) {
        if (error instanceof VaultError) throw error;
        throw new VaultError('IO', `не удалось сохранить аннотации: ${path}`, error);
      }
    },
  };
}

/** Путь sidecar-файла внутри vault (POSIX). Экспортируется для тестов и отладки. */
export function annotationFilePath(path: string): string {
  return `${ANNOTATIONS_DIR}/${sha1Hex(path)}.json`;
}

function serializeSidecar(path: string, annotations: PdfAnnotation[]): string {
  return `${JSON.stringify({ version: 1, path, annotations }, null, 2)}\n`;
}

// ─────────────────────────────── xlsx ───────────────────────────────

function sheetToData(sheet: ExcelJS.Worksheet): WorkbookSheet {
  const sparse: SheetCell[][] = [];
  let maxCol = 0;

  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber > MAX_SHEET_ROWS) return;
    const cells: SheetCell[] = [];
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      if (colNumber > MAX_SHEET_COLS) return;
      const converted = cellToSheetCell(cell);
      if (converted === null) return;
      cells[colNumber - 1] = converted;
      if (colNumber > maxCol) maxCol = colNumber;
    });
    if (cells.length > 0) sparse[rowNumber - 1] = cells;
  });

  const rows = sparse.length;
  const cols = Math.min(maxCol, MAX_SHEET_COLS);
  const data: SheetCell[][] = new Array(rows);
  for (let r = 0; r < rows; r += 1) {
    const source = sparse[r];
    const line: SheetCell[] = new Array(cols);
    for (let c = 0; c < cols; c += 1) {
      line[c] = source?.[c] ?? { v: null };
    }
    data[r] = line;
  }

  return { name: sheet.name, rows, cols, data };
}

function cellToSheetCell(cell: ExcelJS.Cell): SheetCell | null {
  const raw: unknown = cell.value;

  if (raw === null || raw === undefined) {
    const formula = typeof cell.formula === 'string' ? cell.formula : undefined;
    return formula ? { v: null, f: formula } : null;
  }
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return { v: raw };
  }
  if (raw instanceof Date) {
    return { v: raw.toISOString() };
  }
  if (typeof raw !== 'object') {
    return { v: String(raw) };
  }

  const record = raw as Record<string, unknown>;
  const formula = firstString(record.formula, record.sharedFormula);
  if (formula) {
    return { v: primitiveValue(record.result) ?? null, f: formula };
  }

  if (Array.isArray(record.richText)) {
    const text = record.richText
      .map((run) => (isRecord(run) && typeof run.text === 'string' ? run.text : ''))
      .join('');
    return { v: text };
  }

  if (typeof record.text === 'string') {
    // Гиперссылка: ExcelJS отдаёт { text, hyperlink }.
    return { v: record.text };
  }
  if (typeof record.error === 'string') {
    return { v: record.error };
  }

  return null;
}

function primitiveValue(value: unknown): SheetCell['v'] | undefined {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  return undefined;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

// ─────────────────────────────── helpers ───────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPdfAnnotation(value: unknown): value is PdfAnnotation {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || value.id.length === 0) return false;
  if (typeof value.page !== 'number' || !Number.isInteger(value.page) || value.page < 1) return false;
  if (value.kind !== 'highlight' && value.kind !== 'comment' && value.kind !== 'ink') return false;
  if (typeof value.createdAt !== 'string' || Number.isNaN(Date.parse(value.createdAt))) return false;
  if (value.text !== undefined && typeof value.text !== 'string') return false;
  if (value.color !== undefined && typeof value.color !== 'string') return false;
  if (value.rects !== undefined) {
    if (!Array.isArray(value.rects)) return false;
    const validRects = value.rects.every(
      (rect) =>
        isRecord(rect) &&
        typeof rect.x === 'number' &&
        typeof rect.y === 'number' &&
        typeof rect.w === 'number' &&
        typeof rect.h === 'number' &&
        [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite),
    );
    if (!validRects) return false;
  }
  return true;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

type MammothInput = Parameters<typeof mammoth.convertToHtml>[0];

function mammothInput(bytes: Uint8Array): MammothInput {
  // В браузере mammoth собирается с browser/unzip.js и читает ArrayBuffer.
  // В Node (vitest) он читает Buffer — держим обе ветки, чтобы сервис не зависел от рантайма.
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    return { buffer: Buffer.from(bytes) } as MammothInput;
  }
  return { arrayBuffer: toArrayBuffer(bytes) } as MammothInput;
}
