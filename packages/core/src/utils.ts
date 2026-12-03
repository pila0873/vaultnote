// Path and text helpers shared by core services.
// All vault paths are relative to the vault root with POSIX separators.

import { VaultError } from './types';

/** Normalise a vault-relative path. Rejects absolute paths and `..` escapes. */
export function normalizeVaultPath(input: string): string {
  const raw = String(input).replace(/\\/g, '/').trim();
  if (raw === '' || raw === '.') return '';
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.startsWith('//')) {
    throw new VaultError('IO', `Absolute paths are not allowed: ${input}`);
  }
  const parts: string[] = [];
  for (const segment of raw.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      throw new VaultError('IO', `Path escapes the vault root: ${input}`);
    }
    parts.push(segment);
  }
  return parts.join('/');
}

/** Join path segments without normalising away `..` (caller decides). */
export function joinPath(...segments: string[]): string {
  return segments
    .filter((s) => s !== '')
    .join('/')
    .replace(/\/{2,}/g, '/');
}

export function dirname(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

export function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? path : path.slice(idx + 1);
}

export function extname(path: string): string {
  const name = basename(path);
  const idx = name.lastIndexOf('.');
  return idx <= 0 ? '' : name.slice(idx).toLowerCase();
}

export function stripExtension(path: string): string {
  const ext = extname(path);
  return ext ? path.slice(0, -ext.length) : path;
}

export function depthOf(path: string): number {
  if (!path) return 0;
  return path.split('/').length;
}

/** Hidden files/dirs and dependency folders never enter the index or the tree. */
export function isIgnoredPath(path: string): boolean {
  return path
    .split('/')
    .some((segment) => segment === 'node_modules' || segment.startsWith('.'));
}

/** Deterministic comparison: directories first, then natural-ish case-insensitive name. */
export function compareVaultEntries(
  a: { name: string; isDir: boolean },
  b: { name: string; isDir: boolean },
): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

/** Trim a context window around `focus` to at most 200 characters. */
export function makeContext(line: string, focus: number, radius = 90): string {
  const clean = line.replace(/\r$/, '');
  let start = Math.max(0, focus - radius);
  let end = Math.min(clean.length, focus + radius);
  let slice = clean.slice(start, end).trim();
  if (start > 0) slice = `…${slice}`;
  if (end < clean.length) slice = `${slice}…`;
  return slice.length > 200 ? slice.slice(0, 200) : slice;
}

export function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}
