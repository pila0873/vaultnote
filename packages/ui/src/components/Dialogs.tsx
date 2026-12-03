import { useEffect, useRef, useState } from 'react';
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
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const submit = async () => {
    const next = value.trim();
    if (!next) {
      setError('РРјСЏ РЅРµ РјРѕР¶РµС‚ Р±С‹С‚СЊ РїСѓСЃС‚С‹Рј.');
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
      title="РџРµСЂРµРёРјРµРЅРѕРІР°С‚СЊ"
      labelledBy="rename-dialog-title"
      onCancel={onCancel}
      footer={
        <>
          <button type="button" className="ghost-button" onClick={onCancel} disabled={busy}>
            РћС‚РјРµРЅР°
          </button>
          <button type="button" className="primary-button" onClick={() => void submit()} disabled={busy}>
            {busy ? 'РЎРѕС…СЂР°РЅСЏРµРјвЂ¦' : 'РџРµСЂРµРёРјРµРЅРѕРІР°С‚СЊ'}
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
          <span>РќРѕРІРѕРµ РёРјСЏ</span>
          <input
            ref={inputRef}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={busy}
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
  confirmLabel = 'РЈРґР°Р»РёС‚СЊ',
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
            РћС‚РјРµРЅР°
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy ? 'РЈРґР°Р»СЏРµРјвЂ¦' : confirmLabel}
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
