// vaultnote crypto — WebCrypto AES-GCM + PBKDF2-SHA256.
//
// No dependencies. Works in any runtime that exposes `globalThis.crypto` with
// `subtle`: desktop browsers, Tauri WebView2, Android WebView and Node >= 20
// (used by vitest).
//
// On-disk format is a versioned envelope. A file is encrypted whole (markdown
// frontmatter marker + JSON envelope); an inline fragment becomes a token.
// The passphrase is never stored, cached across calls, or logged.

import { VaultError } from '../types';

// ─────────────────────────────── constants ───────────────────────────────

/** PBKDF2 rounds used by every encrypt* call unless the caller overrides. */
export const DEFAULT_ITERATIONS = 210_000;

/** Envelope `v: 1` is the only format this module writes or reads. */
export const ENVELOPE_VERSION = 1;

export const ENCRYPTED_FRONTMATTER_KEY = 'vaultnote-encrypted';
export const ENCRYPTED_MARKER = '<!-- vaultnote:encrypted -->';
export const FRAGMENT_OPEN = '%%vnenc:';
export const FRAGMENT_CLOSE = '%%';

const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BITS = 128;

/** Reject absurd iteration counts coming from a tampered envelope (DoS guard). */
const MIN_ENVELOPE_ITERATIONS = 1_000;
const MAX_ITERATIONS = 5_000_000;

const FRAGMENT_RE = /%%vnenc:([A-Za-z0-9+/=]+)%%/g;
const FRAGMENT_TEST_RE = /%%vnenc:[A-Za-z0-9+/=]+%%/;
const FRONTMATTER_KEY_RE = new RegExp(`^\\s*${ENCRYPTED_FRONTMATTER_KEY}\\s*:`);
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

// ─────────────────────────────── envelope ────────────────────────────────

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  /** base64, 16 random bytes */
  salt: string;
  /** base64, 12 random bytes */
  iv: string;
  /** base64, AES-GCM ciphertext with the 128-bit tag appended */
  data: string;
}

export interface EncryptOptions {
  /** PBKDF2 rounds. Defaults to {@link DEFAULT_ITERATIONS}. */
  iterations?: number;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const env = value as Record<string, unknown>;
  return (
    env.v === ENVELOPE_VERSION &&
    env.alg === 'AES-GCM' &&
    env.kdf === 'PBKDF2-SHA256' &&
    typeof env.iterations === 'number' &&
    Number.isInteger(env.iterations) &&
    env.iterations >= MIN_ENVELOPE_ITERATIONS &&
    env.iterations <= MAX_ITERATIONS &&
    isBase64Field(env.salt) &&
    isBase64Field(env.iv) &&
    isBase64Field(env.data)
  );
}

export function serializeEnvelope(env: EncryptedEnvelope): string {
  return JSON.stringify(env);
}

/** Parse JSON into a validated envelope. Returns null instead of throwing. */
export function parseEnvelope(text: string): EncryptedEnvelope | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  return isEncryptedEnvelope(parsed) ? parsed : null;
}

function isBase64Field(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && BASE64_RE.test(value);
}

function assertEnvelope(value: unknown): asserts value is EncryptedEnvelope {
  if (!isEncryptedEnvelope(value)) {
    throw new VaultError(
      'PARSE',
      'Invalid encrypted envelope: expected v1 AES-GCM/PBKDF2-SHA256 with base64 salt, iv and data',
    );
  }
}

// ─────────────────────────────── codecs ──────────────────────────────────

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const BASE64_LOOKUP = (() => {
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

export function toBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let parts: string[] = [];
  const len = bytes.length;
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    parts.push(
      BASE64_ALPHABET[(n >>> 18) & 63],
      BASE64_ALPHABET[(n >>> 12) & 63],
      BASE64_ALPHABET[(n >>> 6) & 63],
      BASE64_ALPHABET[n & 63],
    );
    if (parts.length >= 4096) {
      chunks.push(parts.join(''));
      parts = [];
    }
  }
  if (i < len) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const n = (b0 << 16) | (b1 << 8);
    parts.push(
      BASE64_ALPHABET[(n >>> 18) & 63],
      BASE64_ALPHABET[(n >>> 12) & 63],
      i + 1 < len ? BASE64_ALPHABET[(n >>> 6) & 63] : '=',
      '=',
    );
  }
  if (parts.length > 0) chunks.push(parts.join(''));
  return chunks.join('');
}

export function fromBase64(input: string): Uint8Array {
  if (typeof input !== 'string') {
    throw new VaultError('PARSE', 'Base64 input must be a string');
  }
  const clean = input.replace(/\s+/g, '');
  if (clean.length === 0) return new Uint8Array(0);
  if (clean.length % 4 !== 0) {
    throw new VaultError('PARSE', 'Invalid base64: length is not a multiple of 4');
  }
  const body = clean.replace(/=+$/, '');
  if (body.length % 4 === 1) {
    throw new VaultError('PARSE', 'Invalid base64 padding');
  }
  const out = new Uint8Array(Math.floor((body.length * 6) / 8));
  let buffer = 0;
  let bits = 0;
  let offset = 0;
  for (let i = 0; i < body.length; i += 1) {
    const value = BASE64_LOOKUP[body.charCodeAt(i)];
    if (value < 0) {
      throw new VaultError('PARSE', 'Invalid base64 character');
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[offset] = (buffer >>> bits) & 0xff;
      offset += 1;
      buffer &= (1 << bits) - 1;
    }
  }
  return out;
}

export function utf8Encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function randomBytes(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0) {
    throw new VaultError('PARSE', `randomBytes: invalid length ${String(n)}`);
  }
  const out = new Uint8Array(n);
  const cryptoApi = getCrypto();
  // getRandomValues caps a single call at 65536 bytes.
  for (let offset = 0; offset < n; offset += 65536) {
    cryptoApi.getRandomValues(out.subarray(offset, Math.min(n, offset + 65536)));
  }
  return out;
}

// ─────────────────────────────── key derivation ──────────────────────────

function getCrypto(): Crypto {
  const api = globalThis.crypto;
  if (!api || !api.subtle || typeof api.getRandomValues !== 'function') {
    throw new VaultError('UNSUPPORTED', 'WebCrypto is not available in this runtime');
  }
  return api;
}

function bufferSource(bytes: Uint8Array): BufferSource {
  return bytes as unknown as BufferSource;
}

function resolveIterations(value: number | undefined): number {
  if (value === undefined) return DEFAULT_ITERATIONS;
  if (!Number.isInteger(value) || value < 1 || value > MAX_ITERATIONS) {
    throw new VaultError(
      'PARSE',
      `Invalid PBKDF2 iteration count: expected an integer in 1..${MAX_ITERATIONS}`,
    );
  }
  return value;
}

function assertPassphrase(passphrase: string): void {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new VaultError('PARSE', 'Passphrase must be a non-empty string');
  }
}

/** PBKDF2-SHA256 → AES-GCM 256. The derived key is non-extractable. */
export async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = DEFAULT_ITERATIONS,
): Promise<CryptoKey> {
  assertPassphrase(passphrase);
  if (!(salt instanceof Uint8Array) || salt.length < 8) {
    throw new VaultError('PARSE', 'Salt must be at least 8 bytes');
  }
  const rounds = resolveIterations(iterations);
  const api = getCrypto();
  const keyMaterial = await api.subtle.importKey(
    'raw',
    bufferSource(utf8Encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return api.subtle.deriveKey(
    { name: 'PBKDF2', salt: bufferSource(salt), iterations: rounds, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// ─────────────────────────────── string / bytes ──────────────────────────

export async function encryptBytes(
  data: Uint8Array,
  passphrase: string,
  opts: EncryptOptions = {},
): Promise<EncryptedEnvelope> {
  if (!(data instanceof Uint8Array)) {
    throw new VaultError('PARSE', 'encryptBytes: expected a Uint8Array');
  }
  assertPassphrase(passphrase);
  const iterations = resolveIterations(opts.iterations);
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveKey(passphrase, salt, iterations);
  const api = getCrypto();
  const cipher = await api.subtle.encrypt(
    { name: 'AES-GCM', iv: bufferSource(iv), tagLength: TAG_BITS },
    key,
    bufferSource(data),
  );
  return {
    v: ENVELOPE_VERSION,
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(cipher)),
  };
}

export async function decryptBytes(
  env: EncryptedEnvelope,
  passphrase: string,
): Promise<Uint8Array> {
  assertEnvelope(env);
  assertPassphrase(passphrase);
  const salt = fromBase64(env.salt);
  const iv = fromBase64(env.iv);
  const data = fromBase64(env.data);
  if (iv.length !== IV_BYTES) {
    throw new VaultError('PARSE', 'Invalid encrypted envelope: IV must be 12 bytes');
  }
  if (salt.length < 8) {
    throw new VaultError('PARSE', 'Invalid encrypted envelope: salt is too short');
  }
  const key = await deriveKey(passphrase, salt, env.iterations);
  const api = getCrypto();
  try {
    const plain = await api.subtle.decrypt(
      { name: 'AES-GCM', iv: bufferSource(iv), tagLength: TAG_BITS },
      key,
      bufferSource(data),
    );
    return new Uint8Array(plain);
  } catch (cause) {
    // Indistinguishable on purpose: wrong passphrase and tampered ciphertext
    // must not be distinguishable by the caller.
    throw new VaultError('PARSE', 'Decryption failed: wrong passphrase or corrupted payload', cause);
  }
}

export async function encryptString(
  plain: string,
  passphrase: string,
  opts: EncryptOptions = {},
): Promise<EncryptedEnvelope> {
  if (typeof plain !== 'string') {
    throw new VaultError('PARSE', 'encryptString: expected a string');
  }
  return encryptBytes(utf8Encode(plain), passphrase, opts);
}

export async function decryptString(
  env: EncryptedEnvelope,
  passphrase: string,
): Promise<string> {
  const bytes = await decryptBytes(env, passphrase);
  try {
    return utf8Decode(bytes);
  } catch (cause) {
    throw new VaultError('PARSE', 'Decrypted payload is not valid UTF-8', cause);
  }
}

// ─────────────────────────────── markdown ────────────────────────────────

interface FrontmatterSplit {
  /** Raw lines between the delimiters, including the trailing newline. */
  inner: string;
  /** Everything after the closing delimiter line (and its newline). */
  body: string;
  /** Newline sequence used by the opening delimiter. */
  newline: string;
}

function splitFrontmatterRaw(text: string): FrontmatterSplit | null {
  const source = text.replace(/^\uFEFF/, '');
  const open = /^---[ \t]*(\r?\n)/.exec(source);
  if (!open) return null;
  const rest = source.slice(open[0].length);
  const close = /^---[ \t]*(?:\r?\n|$)/m.exec(rest);
  if (!close) return null;
  return {
    inner: rest.slice(0, close.index),
    body: rest.slice(close.index + close[0].length),
    newline: open[1],
  };
}

function frontmatterLines(inner: string): string[] {
  const lines = inner.split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export async function encryptMarkdown(
  markdown: string,
  passphrase: string,
  opts: EncryptOptions = {},
): Promise<string> {
  if (typeof markdown !== 'string') {
    throw new VaultError('PARSE', 'encryptMarkdown: expected a string');
  }
  const split = splitFrontmatterRaw(markdown);
  const newline = split ? split.newline : '\n';
  const body = split ? split.body : markdown;
  const lines = frontmatterLines(split ? split.inner : '').filter(
    (line) => !FRONTMATTER_KEY_RE.test(line),
  );
  lines.push(`${ENCRYPTED_FRONTMATTER_KEY}: 1`);
  const envelope = await encryptString(body, passphrase, opts);
  return ['---', ...lines, '---', ENCRYPTED_MARKER, serializeEnvelope(envelope)].join(newline);
}

export async function decryptMarkdown(text: string, passphrase: string): Promise<string> {
  if (typeof text !== 'string') {
    throw new VaultError('PARSE', 'decryptMarkdown: expected a string');
  }
  const split = splitFrontmatterRaw(text);
  if (!split || !frontmatterLines(split.inner).some((line) => FRONTMATTER_KEY_RE.test(line))) {
    throw new VaultError('PARSE', `Document is not ${ENCRYPTED_FRONTMATTER_KEY}`);
  }
  const markerIndex = split.body.indexOf(ENCRYPTED_MARKER);
  if (markerIndex === -1) {
    throw new VaultError('PARSE', 'Encrypted markdown is missing its marker');
  }
  const payload = split.body.slice(markerIndex + ENCRYPTED_MARKER.length).trim();
  const envelope = parseEnvelope(payload);
  if (!envelope) {
    throw new VaultError('PARSE', 'Encrypted markdown payload is missing or malformed');
  }
  const body = await decryptString(envelope, passphrase);
  const lines = frontmatterLines(split.inner).filter((line) => !FRONTMATTER_KEY_RE.test(line));
  if (lines.length === 0) return body;
  return ['---', ...lines, '---', body].join(split.newline);
}

export function isEncryptedMarkdown(text: string): boolean {
  if (typeof text !== 'string') return false;
  const split = splitFrontmatterRaw(text);
  if (!split) return false;
  return (
    split.body.includes(ENCRYPTED_MARKER) &&
    frontmatterLines(split.inner).some((line) => FRONTMATTER_KEY_RE.test(line))
  );
}

// ─────────────────────────────── fragments ───────────────────────────────

export async function encryptFragment(
  text: string,
  passphrase: string,
  opts: EncryptOptions = {},
): Promise<string> {
  const envelope = await encryptString(text, passphrase, opts);
  const token = toBase64(utf8Encode(serializeEnvelope(envelope)));
  return `${FRAGMENT_OPEN}${token}${FRAGMENT_CLOSE}`;
}

export function hasEncryptedFragments(text: string): boolean {
  return typeof text === 'string' && FRAGMENT_TEST_RE.test(text);
}

export async function decryptFragments(text: string, passphrase: string): Promise<string> {
  if (typeof text !== 'string') {
    throw new VaultError('PARSE', 'decryptFragments: expected a string');
  }
  if (!hasEncryptedFragments(text)) return text;
  const matches = [...text.matchAll(FRAGMENT_RE)];
  const keyCache = new Map<string, CryptoKey>();
  let out = '';
  let cursor = 0;
  for (const match of matches) {
    const start = match.index ?? 0;
    out += text.slice(cursor, start);
    const envelope = parseEnvelope(utf8Decode(fromBase64(match[1])));
    if (!envelope) {
      throw new VaultError('PARSE', 'Encrypted fragment token is malformed');
    }
    out += await decryptWithCache(envelope, passphrase, keyCache);
    cursor = start + match[0].length;
  }
  out += text.slice(cursor);
  return out;
}

async function decryptWithCache(
  env: EncryptedEnvelope,
  passphrase: string,
  cache: Map<string, CryptoKey>,
): Promise<string> {
  const salt = fromBase64(env.salt);
  const iv = fromBase64(env.iv);
  const data = fromBase64(env.data);
  if (iv.length !== IV_BYTES || salt.length < 8) {
    throw new VaultError('PARSE', 'Invalid encrypted fragment envelope');
  }
  const cacheKey = `${env.iterations}:${env.salt}`;
  let key = cache.get(cacheKey);
  if (!key) {
    key = await deriveKey(passphrase, salt, env.iterations);
    cache.set(cacheKey, key);
  }
  const api = getCrypto();
  try {
    const plain = await api.subtle.decrypt(
      { name: 'AES-GCM', iv: bufferSource(iv), tagLength: TAG_BITS },
      key,
      bufferSource(data),
    );
    return utf8Decode(new Uint8Array(plain));
  } catch (cause) {
    throw new VaultError('PARSE', 'Decryption failed: wrong passphrase or corrupted fragment', cause);
  }
}
