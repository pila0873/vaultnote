import { describe, expect, it, beforeEach } from 'vitest';
import ExcelJS from 'exceljs';

import {
  annotationFilePath,
  createDocumentService,
  kindOf,
  ANNOTATIONS_DIR,
} from '../documents';
import { sha1Hex } from '../documents/hash';
import type {
  FileStat,
  PdfAnnotation,
  Platform,
  StorageAdapter,
  StorageEvent,
  VaultService,
} from '../types';
import { VaultError } from '../types';

// ─────────────────────────────── in-memory storage ───────────────────────────────

class MemoryStorage implements StorageAdapter {
  readonly kind = 'browser' as const;
  private readonly files = new Map<string, Uint8Array>();
  private readonly dirs = new Set<string>(['']);
  private rootPath = '/memory-vault';

  constructor(seed: Record<string, Uint8Array | string> = {}) {
    for (const [path, data] of Object.entries(seed)) {
      this.files.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : data);
    }
  }

  /** Полный слепок для проверки sidecar-файлов в тестах. */
  entries(): string[] {
    return [...this.files.keys()].sort();
  }

  async init(root: string): Promise<void> {
    this.rootPath = root;
  }

  root(): string {
    return this.rootPath;
  }

  async readText(path: string): Promise<string> {
    return new TextDecoder().decode(await this.readBinary(path));
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const data = this.files.get(normalize(path));
    if (!data) throw new Error(`ENOENT: ${path}`);
    return data.slice();
  }

  async writeText(path: string, data: string): Promise<void> {
    await this.writeBinary(path, new TextEncoder().encode(data));
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    const key = normalize(path);
    const parent = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : '';
    if (parent && !this.dirs.has(parent)) throw new Error(`ENOENT: ${parent}`);
    this.files.set(key, data.slice());
  }

  async remove(path: string): Promise<void> {
    this.files.delete(normalize(path));
  }

  async rename(from: string, to: string): Promise<void> {
    const data = await this.readBinary(from);
    this.files.delete(normalize(from));
    await this.writeBinary(to, data);
  }

  async mkdir(path: string): Promise<void> {
    const key = normalize(path);
    if (this.dirs.has(key)) throw new Error(`EEXIST: ${path}`);
    const parts = key.split('/');
    for (let i = 1; i <= parts.length; i += 1) {
      this.dirs.add(parts.slice(0, i).join('/'));
    }
  }

  async list(dir: string): Promise<FileStat[]> {
    const prefix = normalize(dir) === '' ? '' : `${normalize(dir)}/`;
    return [...this.files.entries()]
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .map(([path, data]) => ({ path, isDir: false, size: data.byteLength, mtime: 0 }));
  }

  async stat(path: string): Promise<FileStat | null> {
    const key = normalize(path);
    const data = this.files.get(key);
    if (data) return { path: key, isDir: false, size: data.byteLength, mtime: 0 };
    if (this.dirs.has(key)) return { path: key, isDir: true, size: 0, mtime: 0 };
    return null;
  }

  watch(_cb: (evt: StorageEvent) => void): () => void {
    return () => undefined;
  }
}

function normalize(path: string): string {
  return path.replace(/^\/+/, '').replace(/\\/g, '/');
}

function createPlatform(storage: StorageAdapter): Platform {
  return {
    kind: 'browser',
    storage,
    notifications: {
      requestPermission: async () => true,
      schedule: async () => undefined,
      cancel: async () => undefined,
      listScheduled: async () => [],
    },
    openExternal: async () => undefined,
    appDataDir: async () => '/app-data',
  };
}

const vaultStub: VaultService = {
  open: async () => undefined,
  root: () => '/memory-vault',
  tree: async () => [],
  read: async () => '',
  write: async () => undefined,
  create: async () => undefined,
  rename: async () => undefined,
  trash: async () => undefined,
  on: () => () => undefined,
};

// ─────────────────────────────── fixtures ───────────────────────────────

async function makeXlsx(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const data = workbook.addWorksheet('Данные');
  data.addRow(['Товар', 'Кол-во', 'Цена']);
  data.addRow(['Гвоздь', 12, 3.5]);
  data.addRow(['Шуруп', 7, { formula: 'B3*2', result: 14 }]);
  data.getCell('A4').value = true;
  data.getCell('D1').value = 'комментарий';

  const summary = workbook.addWorksheet('Итоги');
  summary.addRow(['Всего', { formula: 'SUM(Данные!B2:B3)', result: 19 }]);

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

// Минимальный валидный DOCX (OOXML zip), собранный офлайн: заголовок + два абзаца.
const DOCX_BASE64 =
  'UEsDBAoAAAAAAORJg10XmADXsgEAALIBAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbDw/eG1sIHZlcnNpb249IjEuMCIgZW5jb2Rpbmc9IlVURi04IiBzdGFuZGFsb25lPSJ5ZXMiPz4KPFR5cGVzIHhtbG5zPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvcGFja2FnZS8yMDA2L2NvbnRlbnQtdHlwZXMiPgo8RGVmYXVsdCBFeHRlbnNpb249InJlbHMiIENvbnRlbnRUeXBlPSJhcHBsaWNhdGlvbi92bmQub3BlbnhtbGZvcm1hdHMtcGFja2FnZS5yZWxhdGlvbnNoaXBzK3htbCIvPgo8RGVmYXVsdCBFeHRlbnNpb249InhtbCIgQ29udGVudFR5cGU9ImFwcGxpY2F0aW9uL3htbCIvPgo8T3ZlcnJpZGUgUGFydE5hbWU9Ii93b3JkL2RvY3VtZW50LnhtbCIgQ29udGVudFR5cGU9ImFwcGxpY2F0aW9uL3ZuZC5vcGVueG1sZm9ybWF0cy1vZmZpY2Vkb2N1bWVudC53b3JkcHJvY2Vzc2luZ21sLmRvY3VtZW50Lm1haW4reG1sIi8+CjwvVHlwZXM+UEsDBAoAAAAAAORJg10AAAAAAAAAAAAAAAAGAAAAX3JlbHMvUEsDBAoAAAAAAORJg10/rf76LAEAACwBAAALAAAAX3JlbHMvLnJlbHM8P3htbCB2ZXJzaW9uPSIxLjAiIGVuY29kaW5nPSJVVEYtOCIgc3RhbmRhbG9uZT0ieWVzIj8+CjxSZWxhdGlvbnNoaXBzIHhtbG5zPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvcGFja2FnZS8yMDA2L3JlbGF0aW9uc2hpcHMiPgo8UmVsYXRpb25zaGlwIElkPSJySWQxIiBUeXBlPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvb2ZmaWNlRG9jdW1lbnQvMjAwNi9yZWxhdGlvbnNoaXBzL29mZmljZURvY3VtZW50IiBUYXJnZXQ9IndvcmQvZG9jdW1lbnQueG1sIi8+CjwvUmVsYXRpb25zaGlwcz5QSwMECgAAAAAA5EmDXQAAAAAAAAAAAAAAAAUAAAB3b3JkL1BLAwQKAAAAAADkSYNdic10nJYBAACWAQAAEQAAAHdvcmQvZG9jdW1lbnQueG1sPD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiIHN0YW5kYWxvbmU9InllcyI/Pgo8dzpkb2N1bWVudCB4bWxuczp3PSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvd29yZHByb2Nlc3NpbmdtbC8yMDA2L21haW4iPjx3OmJvZHk+Cjx3OnA+PHc6cFByPjx3OnBTdHlsZSB3OnZhbD0iSGVhZGluZzEiLz48L3c6cFByPjx3OnI+PHc6dD7Ql9Cw0LPQvtC70L7QstC+0Lo8L3c6dD48L3c6cj48L3c6cD4KPHc6cD48dzpyPjx3OnQgeG1sOnNwYWNlPSJwcmVzZXJ2ZSI+0KLQtdC70L4g0LTQvtC60YPQvNC10L3RgtCwPC93OnQ+PC93OnI+PC93OnA+Cjx3OnA+PHc6cj48dzp0PtCS0YLQvtGA0LDRjyDRgdGC0YDQvtC60LA8L3c6dD48L3c6cj48L3c6cD4KPC93OmJvZHk+PC93OmRvY3VtZW50PlBLAQIUAAoAAAAAAORJg10XmADXsgEAALIBAAATAAAAAAAAAAAAAAAAAAAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQACgAAAAAA5EmDXQAAAAAAAAAAAAAAAAYAAAAAAAAAAAAQAAAA4wEAAF9yZWxzL1BLAQIUAAoAAAAAAORJg10/rf76LAEAACwBAAALAAAAAAAAAAAAAAAAAAcCAABfcmVscy8ucmVsc1BLAQIUAAoAAAAAAORJg10AAAAAAAAAAAAAAAAFAAAAAAAAAAAAEAAAAFwDAAB3b3JkL1BLAQIUAAoAAAAAAORJg12JzXSclgEAAJYBAAARAAAAAAAAAAAAAAAAAH8DAAB3b3JkL2RvY3VtZW50LnhtbFBLBQYAAAAABQAFACABAABEBQAAAAA=';

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const sampleAnnotation: PdfAnnotation = {
  id: 'a-1',
  page: 2,
  kind: 'highlight',
  rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
  color: '#ffd54f',
  text: 'важное место',
  createdAt: '2026-01-02T03:04:05.000Z',
};

// ─────────────────────────────── tests ───────────────────────────────

describe('kindOf', () => {
  it('maps known extensions case-insensitively', () => {
    expect(kindOf('notes/doc.PDF')).toBe('pdf');
    expect(kindOf('notes/doc.docx')).toBe('docx');
    expect(kindOf('notes/report.XLSX')).toBe('xlsx');
    expect(kindOf('notes/readme.md')).toBe('md');
    expect(kindOf('notes/readme.markdown')).toBe('md');
  });

  it('returns unknown for other files and non-extension paths', () => {
    expect(kindOf('assets/photo.png')).toBe('unknown');
    expect(kindOf('notes/README')).toBe('unknown');
    expect(kindOf('folder.with.dot/file')).toBe('unknown');
    expect(kindOf('.gitignore')).toBe('unknown');
    expect(kindOf('')).toBe('unknown');
  });
});

describe('readDocxHtml', () => {
  it('converts a DOCX into HTML', async () => {
    const storage = new MemoryStorage({ 'docs/письмо.docx': decodeBase64(DOCX_BASE64) });
    const documents = createDocumentService(createPlatform(storage), vaultStub);

    const html = await documents.readDocxHtml('docs/письмо.docx');

    expect(html).toContain('<h1>Заголовок</h1>');
    expect(html).toContain('<p>Тело документа</p>');
    expect(html).toContain('<p>Вторая строка</p>');
  });

  it('throws NOT_FOUND for a missing file and PARSE for garbage', async () => {
    const storage = new MemoryStorage({ 'docs/broken.docx': 'not a zip' });
    const documents = createDocumentService(createPlatform(storage), vaultStub);

    await expect(documents.readDocxHtml('docs/missing.docx')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(documents.readDocxHtml('docs/broken.docx')).rejects.toMatchObject({
      code: 'PARSE',
    });
  });
});

describe('readXlsx', () => {  let storage: MemoryStorage;
  let documents: ReturnType<typeof createDocumentService>;

  beforeEach(async () => {
    storage = new MemoryStorage({ 'sheets/report.xlsx': await makeXlsx() });
    documents = createDocumentService(createPlatform(storage), vaultStub);
  });

  it('reads sheets with values and formulas as strings', async () => {
    const workbook = await documents.readXlsx('sheets/report.xlsx');

    expect(workbook.sheets.map((sheet) => sheet.name)).toEqual(['Данные', 'Итоги']);
    const [data] = workbook.sheets;

    expect(data.rows).toBe(4);
    expect(data.cols).toBe(4);
    expect(data.data[0][0]).toEqual({ v: 'Товар' });
    expect(data.data[1][1]).toEqual({ v: 12 });
    expect(data.data[1][2]).toEqual({ v: 3.5 });
    expect(data.data[2][2]).toEqual({ v: 14, f: 'B3*2' });
    expect(data.data[3][0]).toEqual({ v: true });
    expect(data.data[0][3]).toEqual({ v: 'комментарий' });

    const [summary] = workbook.sheets.slice(1);
    expect(summary.data[0][1]).toEqual({ v: 19, f: 'SUM(Данные!B2:B3)' });
  });

  it('pads holes with null cells so the matrix is rectangular', async () => {
    const workbook = await documents.readXlsx('sheets/report.xlsx');
    const [data] = workbook.sheets;

    for (const row of data.data) expect(row).toHaveLength(data.cols);
    expect(data.data[2][3]).toEqual({ v: null });
    expect(data.data[3][1]).toEqual({ v: null });
  });

  it('throws NOT_FOUND for a missing workbook', async () => {
    await expect(documents.readXlsx('sheets/none.xlsx')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('throws PARSE for bytes that are not a workbook', async () => {
    const broken = new MemoryStorage({ 'sheets/broken.xlsx': 'not a zip' });
    const service = createDocumentService(createPlatform(broken), vaultStub);
    await expect(service.readXlsx('sheets/broken.xlsx')).rejects.toBeInstanceOf(VaultError);
    await expect(service.readXlsx('sheets/broken.xlsx')).rejects.toMatchObject({ code: 'PARSE' });
  });
});

describe('annotations', () => {
  let storage: MemoryStorage;
  let documents: ReturnType<typeof createDocumentService>;
  const path = 'papers/scanned.pdf';

  beforeEach(() => {
    storage = new MemoryStorage({ [path]: new Uint8Array([0x25, 0x50, 0x44, 0x46]) });
    documents = createDocumentService(createPlatform(storage), vaultStub);
  });

  it('returns an empty list when no sidecar exists', async () => {
    expect(await documents.annotations(path)).toEqual([]);
  });

  it('writes the sidecar under .vault/annotations/<sha1(path)>.json', async () => {
    await documents.saveAnnotations(path, [sampleAnnotation]);

    const expected = `${ANNOTATIONS_DIR}/${sha1Hex(path)}.json`;
    expect(annotationFilePath(path)).toBe(expected);
    expect(storage.entries()).toEqual([path, expected].sort());

    const raw = await storage.readText(expected);
    expect(JSON.parse(raw)).toEqual({ version: 1, path, annotations: [sampleAnnotation] });
  });

  it('round-trips annotations', async () => {
    const second: PdfAnnotation = {
      id: 'a-2',
      page: 5,
      kind: 'comment',
      text: 'проверить цифру',
      createdAt: '2026-01-03T00:00:00.000Z',
    };
    await documents.saveAnnotations(path, [sampleAnnotation, second]);

    expect(await documents.annotations(path)).toEqual([sampleAnnotation, second]);
    // разных путей — разные файлы
    expect(annotationFilePath('papers/other.pdf')).not.toBe(annotationFilePath(path));
  });

  it('accepts a bare array written by hand', async () => {
    await storage.mkdir(ANNOTATIONS_DIR);
    await storage.writeText(annotationFilePath(path), JSON.stringify([sampleAnnotation]));
    expect(await documents.annotations(path)).toEqual([sampleAnnotation]);
  });

  it('throws PARSE on broken JSON and on invalid entries', async () => {
    await storage.mkdir(ANNOTATIONS_DIR);
    await storage.writeText(annotationFilePath(path), '{oops');
    await expect(documents.annotations(path)).rejects.toMatchObject({ code: 'PARSE' });

    await storage.writeText(
      annotationFilePath(path),
      JSON.stringify({ version: 1, path, annotations: [{ id: 'x', page: 0, kind: 'highlight' }] }),
    );
    await expect(documents.annotations(path)).rejects.toMatchObject({ code: 'PARSE' });
  });

  it('rejects invalid annotations on save', async () => {
    await expect(
      documents.saveAnnotations(path, [{ ...sampleAnnotation, page: 0 }]),
    ).rejects.toMatchObject({ code: 'PARSE' });
  });

  it('keeps the annotation file scoped by path, not by basename', async () => {
    const twin = 'archive/scanned.pdf';
    await documents.saveAnnotations(path, [sampleAnnotation]);
    expect(await documents.annotations(twin)).toEqual([]);
  });
});
