// Passphrase dialog for vaultnote crypto.
//
// Controlled modal: the caller owns `open`, the title, the submit label and the
// error text. The passphrase lives in local state only for the lifetime of the
// dialog and is cleared when it closes. It is never persisted or logged.

import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import './crypto.css';

export interface PassphraseDialogProps {
  open: boolean;
  title: string;
  submitLabel: string;
  onSubmit: (passphrase: string) => void | Promise<void>;
  onCancel: () => void;
  error?: string;
}

const FOCUSABLE = 'button, input, [tabindex]:not([tabindex="-1"])';

function LockGlyph() {
  return (
    <svg
      className="vn-passphrase-glyph"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4.75 6.5V4.75a3.25 3.25 0 0 1 6.5 0V6.5" />
      <rect x="3" y="6.5" width="10" height="7" rx="1" />
      <path d="M8 9.25v1.5" />
    </svg>
  );
}

export function PassphraseDialog({
  open,
  title,
  submitLabel,
  onSubmit,
  onCancel,
  error,
}: PassphraseDialogProps) {
  const [passphrase, setPassphrase] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!open) return;
    setPassphrase('');
    setRevealed(false);
    setLocalError(null);
    setBusy(false);
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(timer);
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (!busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const message = localError ?? error ?? '';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (passphrase.length === 0) {
      setLocalError('Введите пароль');
      inputRef.current?.focus();
      return;
    }
    setLocalError(null);
    setBusy(true);
    try {
      await onSubmit(passphrase);
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'Не удалось выполнить операцию');
    } finally {
      setBusy(false);
    }
  };

  const trapFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const root = dialogRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (node) => !node.hasAttribute('disabled'),
    );
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    }
  };

  return (
    <div
      className="vn-passphrase-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="vn-passphrase-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? errorId : undefined}
        onKeyDown={trapFocus}
      >
        <div className="vn-passphrase-head">
          <LockGlyph />
          <h2 id={titleId} className="vn-passphrase-title">
            {title}
          </h2>
        </div>

        <form className="vn-passphrase-body" onSubmit={handleSubmit}>
          <label className="vn-passphrase-label" htmlFor={`${titleId}-passphrase`}>
            Пароль
          </label>
          <div className="vn-passphrase-field">
            <input
              id={`${titleId}-passphrase`}
              ref={inputRef}
              className="vn-passphrase-input"
              type={revealed ? 'text' : 'password'}
              value={passphrase}
              onChange={(event) => setPassphrase(event.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? errorId : undefined}
            />
            <button
              type="button"
              className="vn-passphrase-reveal"
              onClick={() => setRevealed((value) => !value)}
              aria-pressed={revealed}
              disabled={busy}
            >
              {revealed ? 'Скрыть' : 'Показать'}
            </button>
          </div>

          {message ? (
            <p id={errorId} className="vn-passphrase-error" role="alert">
              {message}
            </p>
          ) : (
            <p className="vn-passphrase-hint">Пароль не сохраняется и не покидает устройство.</p>
          )}

          <div className="vn-passphrase-foot">
            <button
              type="button"
              className="vn-passphrase-button"
              onClick={onCancel}
              disabled={busy}
            >
              Отмена
            </button>
            <button type="submit" className="vn-passphrase-button is-primary" disabled={busy}>
              {busy ? 'Проверяем…' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PassphraseDialog;
