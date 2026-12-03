export type InlineCreateKind = 'note' | 'folder';

export interface InlineCreateRequest {
  kind: InlineCreateKind;
  parent: string;
}

const listeners = new Set<(request: InlineCreateRequest) => void>();

/** Открывает inline-строку создания в дереве файлов. */
export function requestInlineCreate(kind: InlineCreateKind, parent = ''): void {
  for (const listener of listeners) listener({ kind, parent });
}

export function onInlineCreateRequest(
  listener: (request: InlineCreateRequest) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
