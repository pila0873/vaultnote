import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

/**
 * Плавающая таблетка уведомлений.
 *
 * Live region'ы живут в DOM постоянно и пустые: контент, вставленный вместе
 * с регионом, скринридер не объявляет. Ошибки идут в assertive-канал,
 * успех/инфо — в polite, поэтому один и тот же текст не звучит дважды.
 * Пока на таблетке курсор или фокус, автоскрытие приостанавливается —
 * Undo не должен исчезать из-под руки (WCAG 2.2.1).
 */
export function Toast() {
  const notice = useAppStore((s) => s.notice);
  const setNotice = useAppStore((s) => s.setNotice);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;

  const politeText = notice && notice.kind !== 'error'
    ? `${notice.message}${notice.action ? `. ${notice.action.label}` : ''}`
    : '';
  const assertiveText = notice?.kind === 'error' ? notice.message : '';

  useEffect(() => {
    if (!held || !notice) return;
    const timer = window.setInterval(() => {
      const current = useAppStore.getState().notice;
      if (!current) return;
      // Перезапуск таймера store тем же уведомлением: текст не меняется,
      // поэтому повторного объявления не происходит.
      setNotice(current.message, current.kind, current.action);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [held, notice, setNotice]);

  return (
    <div className="toast-host">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {politeText}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {assertiveText}
      </div>

      {notice ? (
        <div
          className={`toast-pill toast-${notice.kind}`}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setFocused(false);
            }
          }}
        >
          <span className="toast-dot" aria-hidden="true" />
          <span className="toast-text" title={notice.message}>
            {notice.message}
          </span>
          {notice.action ? (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                notice.action?.onSelect();
                setNotice(null);
              }}
            >
              {notice.action.label}
            </button>
          ) : null}
          <button
            type="button"
            className="toast-close"
            aria-label="Закрыть уведомление"
            onClick={() => setNotice(null)}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
