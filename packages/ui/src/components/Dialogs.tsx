import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from './useModalFocus';

interface DialogShellProps {
  title: string;
  children: ReactNode;
  footer: ReactNode;
  onCancel: () => void;
  labelledBy: string;
}

function DialogShell({ title, children, footer, onCancel, labelledBy }: DialogShellProps) {
  const { containerRef, onKeyDown } = useModalFocus(onCancel);

  return createPortal(
    <div
      className="shell-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={containerRef}
        className="shell-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="shell-dialog-head">
          <h2 id={labelledBy}>{title}</h2>
        </div>
        <div className="shell-dialog-body">{children}</div>
        <div className="shell-dialog-foot">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}

interface RenameDialogProps {
  path: string;
  initialName: string;
  onCancel: () => void;
  onRename: (nextName: string) => Promise<void>;
}

export function RenameDialog({ path, initialName, onCancel, onRename }: RenameDialogProps) {
  const [value, setValue] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedOnce = useRef(false);

  const submit = async () => {
    const next = value.trim();
    if (!next) {
      setError('Имя не может быть пустым.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onRename(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <DialogShell
      title="Переименовать"
      labelledBy="rename-dialog-title"
      onCancel={onCancel}
      footer={
        <>
          <button type="button" className="ghost-button" onClick={onCancel} disabled={busy}>
            Отмена
          </button>
          <button type="button" className="primary-button" onClick={() => void submit()} disabled={busy}>
            {busy ? 'Сохраняем…' : 'Переименовать'}
          </button>
        </>
      }
    >
      <p className="shell-dialog-note">{path}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="shell-field">
          <span>Новое имя</span>
          <input
            data-autofocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            onFocus={(event) => {
              // Выделяем имя, но не расширение: каретка остаётся на месте,
              // и ввод не перескакивает через точку.
              if (selectedOnce.current) return;
              selectedOnce.current = true;
              const dot = value.lastIndexOf('.');
              const end = dot > 0 ? dot : value.length;
              event.currentTarget.setSelectionRange(0, end);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'rename-dialog-error' : undefined}
          />
        </label>
      </form>
      {error ? (
        <p id="rename-dialog-error" className="shell-dialog-error" role="alert">
          {error}
        </p>
      ) : null}
    </DialogShell>
  );
}

interface ConfirmDialogProps {
  title: string;
  body: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel = 'Удалить',
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <DialogShell
      title={title}
      labelledBy="confirm-dialog-title"
      onCancel={onCancel}
      footer={
        <>
          <button
            type="button"
            className="ghost-button"
            onClick={onCancel}
            disabled={busy}
            data-autofocus
          >
            Отмена
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy ? 'Удаляем…' : confirmLabel}
          </button>
        </>
      }
    >
      <p className="shell-dialog-text">{body}</p>
      {error ? (
        <p className="shell-dialog-error" role="alert">
          {error}
        </p>
      ) : null}
    </DialogShell>
  );
}
