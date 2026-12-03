import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

interface FilesDialogProps {
  title: string;
  children: ReactNode;
  footer: ReactNode;
  onClose: () => void;
  wide?: boolean;
}

/**
 * Диалог для зоны files. Переиспользует классы shell.css, чтобы не заводить
 * второй визуальный язык; Esc и клик по подложке закрывают, фокус - на первом
 * поле.
 */
export function FilesDialog({ title, children, footer, onClose, wide }: FilesDialogProps) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const field = ref.current?.querySelector<HTMLElement>('input, select, textarea');
      const target = field ?? ref.current?.querySelector<HTMLElement>('[data-autofocus]');
      target?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="shell-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`shell-dialog files-dialog${wide ? ' is-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="shell-dialog-head">
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="shell-dialog-body">{children}</div>
        <div className="shell-dialog-foot">{footer}</div>
      </div>
    </div>
  );
}
