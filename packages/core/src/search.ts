// SearchService: case-insensitive substring search with optional tag filtering.
// FTS/SQLite is a later optimisation; this implementation is exact and portable.

import type { SearchResult, SearchService } from './types';
import type { IndexServiceImpl } from './index-service';
import { makeContext } from './utils';

export class SearchServiceImpl implements SearchService {
  constructor(private readonly index: IndexServiceImpl) {}

  async query(q: string, opts: { limit?: number; tags?: string[] } = {}): Promise<SearchResult[]> {
    const needle = q.trim().toLowerCase();
    const tokens = needle.split(/\s+/).filter(Boolean);
    const limit = Math.max(1, opts.limit ?? 50);
    const tags = (opts.tags ?? [])
      .map((tag) => tag.replace(/^#/, '').trim().toLowerCase())
      .filter(Boolean);

    if (!needle && tags.length === 0) return [];

    const results: SearchResult[] = [];
    for (const note of this.index.getAllNotes()) {
      if (tags.length > 0) {
        const noteTags = note.tags.map((tag) => tag.toLowerCase());
        const matchesAllTags = tags.every((tag) =>
          noteTags.some((candidate) => candidate === tag || candidate.startsWith(`${tag}/`)),
        );
        if (!matchesAllTags) continue;
      }

      const content = this.index.contentOf(note.path) ?? '';
      const lines = content.split(/\r?\n/);
      const matches: { line: number; text: string }[] = [];
      let firstFocus = 0;
      let firstText = '';
      let occurrences = 0;

      if (needle) {
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i];
          const lower = line.toLowerCase();
          let position = lower.indexOf(needle);
          let count = 0;
          if (position !== -1) {
            count = lower.split(needle).length - 1;
          } else if (tokens.length > 1 && tokens.every((token) => lower.includes(token))) {
            position = lower.indexOf(tokens[0]);
            count = 1;
          }
          if (position === -1) continue;
          occurrences += count;
          if (matches.length === 0) {
            firstFocus = position;
            firstText = line;
          }
          if (matches.length < 100) {
            matches.push({ line: i + 1, text: line.trim().slice(0, 200) });
          }
        }
      }

      const titleLower = note.title.toLowerCase();
      const titleHit = Boolean(needle) && titleLower.includes(needle);
      if (needle && !titleHit && matches.length === 0) continue;

      let score = matches.length * 2 + occurrences * 5;
      if (titleHit) score += 30;
      if (needle && titleLower === needle) score += 50;
      if (!needle) score = 1;

      let snippet: string;
      if (matches.length > 0) {
        snippet = makeContext(firstText, firstFocus);
      } else {
        const body = this.index.bodyOf(note.path) ?? '';
        const firstLine = body.split(/\r?\n/).find((line) => line.trim().length > 0) ?? note.title;
        snippet = firstLine.trim().slice(0, 200);
      }

      results.push({
        path: note.path,
        title: note.title,
        snippet,
        score,
        matches,
      });
    }

    results.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    return results.slice(0, limit);
  }
}
