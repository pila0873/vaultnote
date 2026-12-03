const RECENT_KEY = 'vaultnote.search.recent.v1';
export const RECENT_LIMIT = 5;

function normalize(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

export function readRecentQueries(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return normalize(raw ? JSON.parse(raw) : []).slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

function persist(list: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // приватный режим: история живёт только до перезагрузки
  }
}

/** Ставит запрос первым, убирает дубли без учёта регистра, режет до пяти. */
export function rememberQuery(query: string, current?: string[]): string[] {
  const trimmed = query.trim();
  const base = current ?? readRecentQueries();
  if (!trimmed) return base;
  const next = [
    trimmed,
    ...base.filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
  ].slice(0, RECENT_LIMIT);
  persist(next);
  return next;
}

export function clearRecentQueries(): string[] {
  persist([]);
  return [];
}
