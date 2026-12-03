import { useEffect, useState } from 'react';
import type { CalendarEvent } from '@vaultnote/core';
import { MARK_OPTIONS, MARKS, type Draft } from './calendarUtils';

export interface EventPanelProps {
  draft: Draft;
  busy: boolean;
  error: string | null;
  onChange: (draft: Draft) => void;
  onSave: () => void;
  onRemove: () => void;
  onSetMark: (mark: CalendarEvent['mark']) => void;
  onClose: () => void;
}

export function EventPanel({
  draft,
  busy,
  error,
  onChange,
  onSave,
  onRemove,
  onSetMark,
  onClose,
}: EventPanelProps) {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setConfirming(false);
  }, [draft.id]);

  return (
    <aside
      className="vn-cal__panel"
      aria-label={draft.id ? 'Редактирование события' : 'Новое событие'}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="vn-cal__panel-head">
        <strong className="vn-cal__panel-title">
          {draft.id ? 'Событие' : 'Новое событие'}
        </strong>
        <button
          type="button"
          className="vn-cal__btn vn-cal__btn-icon"
          onClick={onClose}
          aria-label="Закрыть панель"
        >
          ×
        </button>
      </div>

      {error ? (
        <p className="vn-cal__panel-error" role="alert">
          {error}
        </p>
      ) : null}

      <form
        className="vn-cal__form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <div className="vn-cal__field">
          <label className="vn-cal__label" htmlFor="cal-title">
            Название
          </label>
          <input
            id="cal-title"
            className="vn-cal__input"
            value={draft.title}
            autoFocus={!draft.id}
            onChange={(event) => onChange({ ...draft, title: event.target.value })}
            placeholder="Встреча, дедлайн"
          />
        </div>

        <div className="vn-cal__field">
          <label className="vn-cal__label" htmlFor="cal-start">
            Начало
          </label>
          <input
            id="cal-start"
            type="datetime-local"
            className="vn-cal__input"
            value={draft.start}
            onChange={(event) => onChange({ ...draft, start: event.target.value })}
          />
        </div>

        <div className="vn-cal__field">
          <label className="vn-cal__label" htmlFor="cal-end">
            Конец
          </label>
          <input
            id="cal-end"
            type="datetime-local"
            className="vn-cal__input"
            value={draft.end}
            onChange={(event) => onChange({ ...draft, end: event.target.value })}
          />
        </div>

        <label className="vn-cal__check">
          <input
            type="checkbox"
            checked={draft.allDay}
            onChange={(event) => onChange({ ...draft, allDay: event.target.checked })}
          />
          Весь день
        </label>

        <div className="vn-cal__field">
          <label className="vn-cal__label" htmlFor="cal-rrule">
            Повтор (RRULE, необязательно)
          </label>
          <input
            id="cal-rrule"
            className="vn-cal__input"
            value={draft.rrule}
            onChange={(event) => onChange({ ...draft, rrule: event.target.value })}
            placeholder="FREQ=WEEKLY;BYDAY=MO"
          />
        </div>

        <div className="vn-cal__field">
          <label className="vn-cal__label" htmlFor="cal-reminders">
            Напоминания, минут до начала
          </label>
          <input
            id="cal-reminders"
            className="vn-cal__input"
            value={draft.reminders}
            onChange={(event) => onChange({ ...draft, reminders: event.target.value })}
            placeholder="10, 60"
          />
        </div>

        <div className="vn-cal__field">
          <label className="vn-cal__label" htmlFor="cal-note">
            Связанная заметка
          </label>
          <input
            id="cal-note"
            className="vn-cal__input"
            value={draft.linkedNote}
            onChange={(event) => onChange({ ...draft, linkedNote: event.target.value })}
            placeholder="daily/2026-12-03.md"
          />
        </div>

        <div className="vn-cal__field">
          <label className="vn-cal__label" htmlFor="cal-desc">
            Описание
          </label>
          <textarea
            id="cal-desc"
            className="vn-cal__input vn-cal__textarea"
            value={draft.description}
            onChange={(event) => onChange({ ...draft, description: event.target.value })}
          />
        </div>

        {draft.id ? (
          <div className="vn-cal__marks" role="group" aria-label="Отметка события">
            {MARK_OPTIONS.map((mark) => (
              <button
                key={String(mark)}
                type="button"
                className="vn-cal__btn vn-cal__btn-small"
                disabled={busy}
                aria-pressed={draft.mark === mark}
                onClick={() => onSetMark(mark)}
              >
                {mark === null ? 'снять' : MARKS[mark]?.label ?? mark}
              </button>
            ))}
          </div>
        ) : null}

        <div className="vn-cal__panel-actions">
          <button
            type="submit"
            className="vn-cal__btn vn-cal__btn-primary"
            disabled={busy}
          >
            {draft.id ? 'Сохранить' : 'Создать'}
          </button>
          {draft.id ? (
            confirming ? (
              <div className="vn-cal__confirm" role="group" aria-label="Подтверждение удаления">
                <span className="vn-cal__confirm-text">Удалить событие?</span>
                <button
                  type="button"
                  className="vn-cal__btn vn-cal__btn-danger"
                  disabled={busy}
                  onClick={onRemove}
                >
                  Удалить
                </button>
                <button
                  type="button"
                  className="vn-cal__btn"
                  onClick={() => setConfirming(false)}
                >
                  Отмена
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="vn-cal__btn vn-cal__btn-danger"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Удалить
              </button>
            )
          ) : null}
        </div>
      </form>
    </aside>
  );
}
