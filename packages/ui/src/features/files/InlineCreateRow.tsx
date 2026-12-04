import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { FolderIcon, NoteIcon } from '../../components/icons';

interface InlineCreateRowProps {
  kind: 'note' | 'folder';
  depth: number;
  onCommit: (name: string) => Promise<void>;
  onCancel: () => void;
}

/**
 * Строка ввода имени прямо в дереве. Enter создаёт, Esc отменяет, клик мимо
 * фиксирует непустое имя. Пустое имя - отмена, а не «Untitled».
 */
export function InlineCreateRow({ kind, depth, onCommit, onCancel }: InlineCreateRowProps) {
  const setNotice = useAppStore((state) => state.setNotice);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const settled = useRef(false);
  const pending = useRef(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      // Каретка в конце: select() на Android ставит выделение, из-за которого
      // первый же символ стирает имя целиком.
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const cancel = () => {
    if (settled.current) return;
    settled.current = true;
    onCancel();
  };

  const commit = async () => {
    if (settled.current || pending.current) return;
    const name = value.trim();
    if (!name) {
      cancel();
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await onCommit(name);
      settled.current = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setNotice(message, 'error');
      setBusy(false);
      pending.current = false;
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  return (
    <div
      className={`tree-item files-inline${error ? ' is-error' : ''}`}
      style={{ '--depth': depth } as CSSProperties}
    >
      <span className="tree-icon" aria-hidden="true">
        {kind === 'folder' ? <FolderIcon size={14} /> : <NoteIcon size={14} />}
      </span>
      <input
        ref={inputRef}
        className="files-inline-input"
        type="text"
        value={value}
        placeholder={kind === 'folder' ? 'Имя папки' : 'Имя заметки'}
        aria-label={kind === 'folder' ? 'Имя новой папки' : 'Имя новой заметки'}
        aria-invalid={error ? true : undefined}
        title={error ?? undefined}
        disabled={busy}
        spellCheck={false}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (settled.current) return;
          if (value.trim()) void commit();
          else cancel();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            void commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }
        }}
      />
      {busy ? <span className="files-inline-busy" aria-hidden="true" /> : null}
    </div>
  );
}
