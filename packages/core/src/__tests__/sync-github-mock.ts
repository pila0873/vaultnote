// Minimal GitHub REST Contents API double for sync tests.
// State is a plain Map<path, text>; base64 is emulated exactly like the real API.

import type { EventBus } from '../types';
import type { FetchLike } from '../sync';

export interface RecordedCall {
  method: string;
  path: string;
  search: string;
  authorization: string | null;
  body: Record<string, unknown> | null;
}

export interface GitHubServerOptions {
  /** Reject every request with 401, like an expired PAT. */
  rejectAuth?: boolean;
}

export interface GitHubServer {
  repo: Map<string, string>;
  calls: RecordedCall[];
  fetchImpl: FetchLike;
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(data: string): string {
  const binary = atob(data.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function isDirectory(repo: Map<string, string>, path: string): boolean {
  const prefix = path ? `${path}/` : '';
  for (const key of repo.keys()) if (key.startsWith(prefix)) return true;
  return path === '';
}

function shaOf(content: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i += 1) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function createGitHubServer(
  initial: Record<string, string> = {},
  options: GitHubServerOptions = {},
): GitHubServer {
  const repo = new Map<string, string>(Object.entries(initial));
  const calls: RecordedCall[] = [];

  const fetchImpl: FetchLike = async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const url = new URL(String(input));
    const rawBody = typeof init?.body === 'string' ? init.body : null;
    calls.push({
      method,
      path: url.pathname,
      search: url.search,
      authorization: (init?.headers as Record<string, string> | undefined)?.Authorization ?? null,
      body: rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : null,
    });

    if (options.rejectAuth) {
      return json({ message: 'Bad credentials' }, 401);
    }

    const contents = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/contents\/?(.*)$/);
    if (!contents) {
      if (/\/commits$/.test(url.pathname)) {
        return json([
          {
            sha: 'abc1234',
            commit: { message: 'seed commit', author: { date: '2026-12-01T00:00:00.000Z' } },
          },
        ]);
      }
      return json({ message: 'Not Found' }, 404);
    }

    const repoPath = decodeURIComponent(contents[3] ?? '');
    if (method === 'GET') {
      if (!repoPath || isDirectory(repo, repoPath)) {
        const prefix = repoPath ? `${repoPath}/` : '';
        const seen = new Set<string>();
        const entries: Array<Record<string, unknown>> = [];
        for (const key of [...repo.keys()].sort()) {
          if (!key.startsWith(prefix)) continue;
          const rest = key.slice(prefix.length);
          const slash = rest.indexOf('/');
          if (slash === -1) {
            entries.push({
              type: 'file',
              name: rest,
              path: key,
              sha: shaOf(repo.get(key) ?? ''),
              size: repo.get(key)?.length ?? 0,
            });
          } else {
            const dir = `${prefix}${rest.slice(0, slash)}`;
            if (seen.has(dir)) continue;
            seen.add(dir);
            entries.push({ type: 'dir', name: dir.slice(prefix.length), path: dir, sha: 'dir' });
          }
        }
        return json(entries);
      }
      const content = repo.get(repoPath);
      if (content === undefined) return json({ message: 'Not Found' }, 404);
      return json({
        type: 'file',
        path: repoPath,
        sha: shaOf(content),
        size: content.length,
        encoding: 'base64',
        content: encodeBase64(content),
      });
    }

    if (method === 'PUT') {
      const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      const content = typeof body.content === 'string' ? decodeBase64(body.content) : '';
      const expected = repo.get(repoPath);
      if (expected !== undefined && body.sha !== shaOf(expected)) {
        return json({ message: 'sha does not match' }, 409);
      }
      repo.set(repoPath, content);
      return json({ content: { path: repoPath, sha: shaOf(content) }, commit: { sha: 'c0ffee' } });
    }

    return json({ message: 'Method Not Allowed' }, 405);
  };

  return { repo, calls, fetchImpl };
}

export interface FakeEventBus extends EventBus {
  emitted: Array<{ event: string; payload: unknown }>;
}

export function createFakeEventBus(): FakeEventBus {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const emitted: Array<{ event: string; payload: unknown }> = [];
  return {
    emitted,
    emit(event, payload) {
      emitted.push({ event, payload });
      for (const cb of handlers.get(event) ?? []) cb(payload);
    },
    on<T = unknown>(event: string, cb: (payload: T) => void) {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      const handler = cb as (payload: unknown) => void;
      set.add(handler);
      return () => set?.delete(handler);
    },
  };
}
