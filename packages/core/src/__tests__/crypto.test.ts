import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ITERATIONS,
  decryptBytes,
  decryptFragments,
  decryptMarkdown,
  decryptString,
  encryptBytes,
  encryptFragment,
  encryptMarkdown,
  encryptString,
  fromBase64,
  hasEncryptedFragments,
  isEncryptedEnvelope,
  isEncryptedMarkdown,
  parseEnvelope,
  randomBytes,
  serializeEnvelope,
  toBase64,
  utf8Decode,
  utf8Encode,
} from '../crypto';
import { VaultError } from '../types';

const PASSPHRASE = 'correct horse battery staple — кириллица';
const CYRILLIC = 'Привет, мир! Шифрование заметок. Ёжик 🦔 и «кавычки» — тире.';

describe('crypto codecs', () => {
  it('generates random bytes of the requested length', () => {
    const a = randomBytes(32);
    const b = randomBytes(32);
    expect(a).toHaveLength(32);
    expect(b).toHaveLength(32);
    expect(toBase64(a)).not.toBe(toBase64(b));
  });

  it('round-trips arbitrary bytes through base64', () => {
    const bytes = new Uint8Array(1024);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 37 + 11) & 0xff;
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    expect(fromBase64(toBase64(new Uint8Array(0)))).toEqual(new Uint8Array(0));
    expect(fromBase64('AAEC')).toEqual(new Uint8Array([0, 1, 2]));
  });

  it('round-trips UTF-8 with Cyrillic', () => {
    expect(utf8Decode(utf8Encode(CYRILLIC))).toBe(CYRILLIC);
  });

  it('rejects malformed base64', () => {
    expect(() => fromBase64('abc')).toThrow(VaultError);
    expect(() => fromBase64('!!!!')).toThrow(VaultError);
  });
});

describe('encryptString / decryptString', () => {
  it('produces a valid v1 envelope and round-trips text', async () => {
    const env = await encryptString(CYRILLIC, PASSPHRASE);

    expect(env.v).toBe(1);
    expect(env.alg).toBe('AES-GCM');
    expect(env.kdf).toBe('PBKDF2-SHA256');
    expect(env.iterations).toBe(DEFAULT_ITERATIONS);
    expect(DEFAULT_ITERATIONS).toBe(210_000);
    expect(fromBase64(env.salt)).toHaveLength(16);
    expect(fromBase64(env.iv)).toHaveLength(12);
    expect(fromBase64(env.data).length).toBeGreaterThan(0);
    expect(isEncryptedEnvelope(env)).toBe(true);

    await expect(decryptString(env, PASSPHRASE)).resolves.toBe(CYRILLIC);
  });

  it('uses a fresh salt and IV for every envelope', async () => {
    const a = await encryptString('same text', PASSPHRASE);
    const b = await encryptString('same text', PASSPHRASE);
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
  });

  it('rejects a wrong passphrase', async () => {
    const env = await encryptString(CYRILLIC, PASSPHRASE);
    await expect(decryptString(env, 'wrong passphrase')).rejects.toBeInstanceOf(VaultError);
  });

  it('rejects corrupted ciphertext', async () => {
    const env = await encryptString(CYRILLIC, PASSPHRASE);
    const data = fromBase64(env.data);
    data[0] ^= 0xff;
    const corrupted = { ...env, data: toBase64(data) };
    await expect(decryptString(corrupted, PASSPHRASE)).rejects.toBeInstanceOf(VaultError);
  });

  it('rejects a corrupted envelope shape', async () => {
    const env = await encryptString('x', PASSPHRASE);
    await expect(decryptString({ ...env, v: 2 } as never, PASSPHRASE)).rejects.toBeInstanceOf(
      VaultError,
    );
    await expect(decryptString({ ...env, iv: '' } as never, PASSPHRASE)).rejects.toBeInstanceOf(
      VaultError,
    );
  });
});

describe('encryptBytes / decryptBytes', () => {
  it('round-trips binary data', async () => {
    const source = randomBytes(4096);
    const env = await encryptBytes(source, PASSPHRASE);
    const plain = await decryptBytes(env, PASSPHRASE);
    expect(plain).toEqual(source);
  });

  it('round-trips an empty payload', async () => {
    const env = await encryptBytes(new Uint8Array(0), PASSPHRASE);
    await expect(decryptBytes(env, PASSPHRASE)).resolves.toEqual(new Uint8Array(0));
  });

  it('rejects a tampered payload with the correct passphrase', async () => {
    const env = await encryptBytes(randomBytes(256), PASSPHRASE);
    const data = fromBase64(env.data);
    data[data.length - 1] ^= 0x01;
    const corrupted = { ...env, data: toBase64(data) };
    await expect(decryptBytes(corrupted, PASSPHRASE)).rejects.toBeInstanceOf(VaultError);
  });
});

describe('envelope serialization', () => {
  it('round-trips through serializeEnvelope / parseEnvelope', async () => {
    const env = await encryptString('payload', PASSPHRASE, { iterations: 1000 });
    expect(env.iterations).toBe(1000);
    const text = serializeEnvelope(env);
    expect(text.includes('\n')).toBe(false);
    expect(parseEnvelope(text)).toEqual(env);
  });

  it('returns null for malformed input', () => {
    expect(parseEnvelope('')).toBeNull();
    expect(parseEnvelope('not json')).toBeNull();
    expect(parseEnvelope('{"v":2}')).toBeNull();
    expect(parseEnvelope('null')).toBeNull();
  });

  it('validates every envelope field', () => {
    expect(isEncryptedEnvelope(null)).toBe(false);
    expect(isEncryptedEnvelope({})).toBe(false);
    expect(
      isEncryptedEnvelope({
        v: 1,
        alg: 'AES-CBC',
        kdf: 'PBKDF2-SHA256',
        iterations: 210_000,
        salt: 'AAAA',
        iv: 'AAAA',
        data: 'AAAA',
      }),
    ).toBe(false);
    expect(
      isEncryptedEnvelope({
        v: 1,
        alg: 'AES-GCM',
        kdf: 'PBKDF2-SHA256',
        iterations: 0,
        salt: 'AAAA',
        iv: 'AAAA',
        data: 'AAAA',
      }),
    ).toBe(false);
    expect(
      isEncryptedEnvelope({
        v: 1,
        alg: 'AES-GCM',
        kdf: 'PBKDF2-SHA256',
        iterations: 210_000,
        salt: 'not base64!',
        iv: 'AAAA',
        data: 'AAAA',
      }),
    ).toBe(false);
  });
});

describe('markdown encryption', () => {
  it('round-trips a note with frontmatter and Cyrillic', async () => {
    const source = [
      '---',
      'title: Рецепт борща',
      'tags: [кухня, шифрование]',
      '---',
      '',
      '# Борщ',
      '',
      'Свёкла, капуста, бульон. Проверка: Привет, мир! 🔐',
      'Вторая строка без изменений.',
      '',
    ].join('\n');

    const encrypted = await encryptMarkdown(source, PASSPHRASE);

    expect(isEncryptedMarkdown(encrypted)).toBe(true);
    expect(encrypted.startsWith('---\n')).toBe(true);
    expect(encrypted).toContain('vaultnote-encrypted: 1');
    expect(encrypted).toContain('<!-- vaultnote:encrypted -->');
    expect(encrypted).toContain('title: Рецепт борща');
    expect(encrypted).toContain('tags: [кухня, шифрование]');
    expect(encrypted).not.toContain('Свёкла');
    expect(encrypted).not.toContain('Борщ');

    await expect(decryptMarkdown(encrypted, PASSPHRASE)).resolves.toBe(source);
  });

  it('adds frontmatter to a note that had none', async () => {
    const source = '# Заголовок\n\nПросто текст без frontmatter.\n';
    const encrypted = await encryptMarkdown(source, PASSPHRASE);
    expect(encrypted.startsWith('---\nvaultnote-encrypted: 1\n---\n')).toBe(true);
    expect(isEncryptedMarkdown(encrypted)).toBe(true);
    await expect(decryptMarkdown(encrypted, PASSPHRASE)).resolves.toBe(source);
  });

  it('flags plain markdown as not encrypted', () => {
    expect(isEncryptedMarkdown('# Просто заметка\n')).toBe(false);
    expect(isEncryptedMarkdown('')).toBe(false);
    expect(isEncryptedMarkdown('---\ntitle: x\n---\ntext')).toBe(false);
  });

  it('rejects decryption with a wrong passphrase', async () => {
    const encrypted = await encryptMarkdown('# Секрет\n', PASSPHRASE);
    await expect(decryptMarkdown(encrypted, 'nope')).rejects.toBeInstanceOf(VaultError);
  });

  it('rejects a corrupted markdown payload', async () => {
    const encrypted = await encryptMarkdown('# Секрет\n', PASSPHRASE);
    const markerIndex = encrypted.indexOf('<!-- vaultnote:encrypted -->');
    const head = encrypted.slice(0, markerIndex);
    const env = parseEnvelope(encrypted.slice(markerIndex + '<!-- vaultnote:encrypted -->'.length));
    expect(env).not.toBeNull();
    const data = fromBase64(env!.data);
    data[3] ^= 0x42;
    const corrupted = `${head}<!-- vaultnote:encrypted -->\n${serializeEnvelope({
      ...env!,
      data: toBase64(data),
    })}`;
    await expect(decryptMarkdown(corrupted, PASSPHRASE)).rejects.toBeInstanceOf(VaultError);
  });
});

describe('fragment encryption', () => {
  it('round-trips tokens embedded in text', async () => {
    const left = 'Публичная часть: ';
    const right = ' — хвост.';
    const secretOne = 'секретная строка один';
    const secretTwo = 'секретная строка два 🔒';

    const tokenOne = await encryptFragment(secretOne, PASSPHRASE, { iterations: 1000 });
    const tokenTwo = await encryptFragment(secretTwo, PASSPHRASE, { iterations: 1000 });
    expect(tokenOne.startsWith('%%vnenc:')).toBe(true);
    expect(tokenOne.endsWith('%%')).toBe(true);

    const source = `${left}${tokenOne}${right}${tokenTwo}`;
    expect(hasEncryptedFragments(source)).toBe(true);
    expect(hasEncryptedFragments(left)).toBe(false);
    expect(source).not.toContain(secretOne);

    const decrypted = await decryptFragments(source, PASSPHRASE);
    expect(decrypted).toBe(`${left}${secretOne}${right}${secretTwo}`);
  });

  it('returns text without tokens unchanged', async () => {
    const source = 'обычный текст без токенов';
    await expect(decryptFragments(source, PASSPHRASE)).resolves.toBe(source);
  });

  it('rejects a wrong passphrase on a fragment', async () => {
    const token = await encryptFragment('секрет', PASSPHRASE, { iterations: 1000 });
    await expect(decryptFragments(token, 'wrong')).rejects.toBeInstanceOf(VaultError);
  });

  it('rejects a malformed token', async () => {
    await expect(decryptFragments('%%vnenc:bm90LWpzb24=%%', PASSPHRASE)).rejects.toBeInstanceOf(
      VaultError,
    );
  });
});
