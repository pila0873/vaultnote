import type { CalendarEvent, NoteMeta } from '@vaultnote/core';
import {
  MARKS,
  atMinutes,
  dayKey,
  eventRangeLabel,
  noteTitle,
  plural,
} from './calendarUtils';
import { TimeGridView } from './TimeGridView';
import { IconChevronLeft, IconEvent, IconNote } from './icons';

export interface DayViewProps {
  day: Date;
  eventsByDay: Map<string, CalendarEvent[]>;
  notes: NoteMeta[];
  onBack: () => void;
  onOpenEvent: (id: string) => void;
  onOpenNote: (path: string) => void;
  onCreateNote: () => void;
  onCreateEvent: (start: Date, end: Date) => void;
}

export function DayView({
  day,
  eventsByDay,
  notes,
  onBack,
  onOpenEvent,
  onOpenNote,
  onCreateNote,
  onCreateEvent,
}: DayViewProps) {
  const key = dayKey(day);
  const events = eventsByDay.get(key) ?? [];

  return (
    <div className="vn-cal__day">
      <div className="vn-cal__day-bar">
        <button type="button" className="vn-cal__btn vn-cal__btn-back" onClick={onBack}>
          <IconChevronLeft />
          Назад
        </button>
        <div className="vn-cal__day-actions">
          <button
            type="button"
            className="vn-cal__btn"
            onClick={() => onCreateEvent(atMinutes(day, 9 * 60), atMinutes(day, 10 * 60))}
          >
            Событие
          </button>
          <button
            type="button"
            className="vn-cal__btn vn-cal__btn-primary"
            onClick={onCreateNote}
          >
            Заметка
          </button>
        </div>
      </div>

      <div className="vn-cal__day-body">
        <TimeGridView
          variant="day"
          days={[day]}
          eventsByDay={eventsByDay}
          onOpenDay={() => undefined}
          onOpenEvent={onOpenEvent}
          onCreate={onCreateEvent}
        />

        <aside className="vn-cal__day-aside" aria-label="Содержимое дня">
          <section className="vn-cal__aside-section">
            <h2 className="vn-cal__aside-title">
              События
              <span className="vn-cal__aside-count">
                {events.length} {plural(events.length, ['событие', 'события', 'событий'])}
              </span>
            </h2>
            {events.length === 0 ? (
              <div className="vn-cal__aside-empty">
                <p>На этот день событий нет.</p>
                <button
                  type="button"
                  className="vn-cal__btn"
                  onClick={() =>
                    onCreateEvent(atMinutes(day, 9 * 60), atMinutes(day, 10 * 60))
                  }
                >
                  Создать событие
                </button>
              </div>
            ) : (
              <div className="vn-cal__aside-list">
                {events.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    className={
                      event.mark
                        ? `vn-cal__aside-item is-${event.mark}`
                        : 'vn-cal__aside-item'
                    }
                    onClick={() => onOpenEvent(event.id)}
                  >
                    <IconEvent className="vn-cal__entry-icon" />
                    <span className="vn-cal__entry-time">{eventRangeLabel(event)}</span>
                    <span className="vn-cal__entry-title">{event.title}</span>
                    {event.mark ? (
                      <span
                        className="vn-cal__mark"
                        role="img"
                        aria-label={MARKS[event.mark]?.label}
                      >
                        {MARKS[event.mark]?.glyph}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="vn-cal__aside-section">
            <h2 className="vn-cal__aside-title">
              Заметки
              <span className="vn-cal__aside-count">
                {notes.length} {plural(notes.length, ['заметка', 'заметки', 'заметок'])}
              </span>
            </h2>
            {notes.length === 0 ? (
              <div className="vn-cal__aside-empty">
                <p>Заметки к этому дню ещё нет.</p>
                <button type="button" className="vn-cal__btn" onClick={onCreateNote}>
                  Создать заметку
                </button>
              </div>
            ) : (
              <div className="vn-cal__aside-list">
                {notes.map((note) => (
                  <button
                    key={note.path}
                    type="button"
                    className="vn-cal__aside-item"
                    title={note.path}
                    onClick={() => onOpenNote(note.path)}
                  >
                    <IconNote className="vn-cal__entry-icon" />
                    <span className="vn-cal__entry-title">{noteTitle(note)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
