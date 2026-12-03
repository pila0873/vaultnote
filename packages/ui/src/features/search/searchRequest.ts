import { useSyncExternalStore } from 'react';

export interface SearchRequest {
  query: string;
  seq: number;
}

let current: SearchRequest = { query: '', seq: 0 };
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * Мост между глобальным полем в topbar и вкладкой «Поиск» в sidebar.
 * Enter в topbar отправляет запрос, панель подхватывает его и запускает поиск.
 */
export function requestSearch(query: string): void {
  current = { query, seq: current.seq + 1 };
  emit();
}

export function useSearchRequest(): SearchRequest {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );
}
