import type { CalendarEvent, NoteMeta } from '@vaultnote/core';
import {
  MARKS,
  MONTHS_GEN,
  capitalize,
  dayKey,
  eventRangeLabel,
  noteTitle,
  plural,
  weekdayLong,
} from './calendarUtils';
import { IconEvent, IconNote } from './icons';

export interface AgendaViewProps {
  days: Date[];
  eventsByDay: Map<string, CalendarEvent[]>;
  notesForDay: (key: string) => NoteMeta[];
  todayKey: string;
  onOpenDay: (date: Date) => void;
  onOpenEvent: (id: string) => void;
  onOpenNote: (path: string) => void;
  onCreateEvent: () => void;
  onToday: () => void;
}

export function AgendaView({
  days,
  eventsByDay,
  notesForDay,
  todayKey,
  onOpenDay,
  onOpenEvent,
  onOpenNote,
  onCreateEvent,
  onToday,
}: AgendaViewProps) {
  const groups = days
    .map((day) => {
      const key = dayKey(day);
      return {
        day,
        key,
        events: eventsByDay.get(key) ?? [],
        notes: notesForDay(key),
      };
    })
    .filter((group) => group.events.length > 0 || group.notes.length > 0 || group.key === todayKey);

  if (groups.length === 0) {
    return (
      <div className="vn-cal__agenda">
        <div className="vn-cal__empty">
          <p className="vn-cal__empty-title">На этот период ничего не запланировано.</p>
          <p className="vn-cal__empty-text">
            Создайте событие или вернитесь к сегодняшнему дню, чтобы добавить заметку.
          </p>
          <div className="vn-cal__empty-actions">
            <button type="button" className="vn-cal__btn vn-cal__btn-primary" onClick={onCreateEvent}>
              Создать событие
            </button>
            <button type="button" className="vn-cal__btn" onClick={onToday}>
              К сегодня
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="vn-cal__agenda">
      <div className="vn-cal__agenda-list">
        {groups.map((group) => {
          const total = group.events.length + group.notes.length;
          const today = group.key === todayKey;
          return (
            <section
              className={today ? 'vn-cal__agenda-day is-today' : 'vn-cal__agenda-day'}
              key={group.key}
            >
              <button
                type="button"
                className="vn-cal__agenda-head"
                onClick={() => onOpenDay(group.day)}
                aria-label={`Открыть день: ${capitalize(weekdayLong(group.day))}, ${group.day.getDate()} ${MONTHS_GEN[group.day.getMonth()]}`}
              >
                <span className="vn-cal__agenda-date">{group.day.getDate()}</span>
                <span className="vn-cal__agenda-meta">
                  <span className="vn-cal__agenda-weekday">
                    {capitalize(weekdayLong(group.day))}
                  </span>
                  <span className="vn-cal__agenda-month">
                    {MONTHS_GEN[group.day.getMonth()]} {group.day.getFullYear()}
                  </span>
                </span>
                {today ? <span className="vn-cal__agenda-today">сегодня</span> : null}
                <span className="vn-cal__agenda-count">
                  {total} {plural(total, ['запись', 'записи', 'записей'])}
                </span>
              </button>

              <div className="vn-cal__agenda-rows">
                {group.events.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    className={
                      event.mark
                        ? `vn-cal__agenda-row is-${event.mark}`
                        : 'vn-cal__agenda-row'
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
                {group.notes.map((note) => (
                  <button
                    key={note.path}
                    type="button"
                    className="vn-cal__agenda-row is-note"
                    title={note.path}
                    onClick={() => onOpenNote(note.path)}
                  >
                    <IconNote className="vn-cal__entry-icon" />
                    <span className="vn-cal__entry-time">заметка</span>
                    <span className="vn-cal__entry-title">{noteTitle(note)}</span>
                  </button>
                ))}
                {total === 0 ? (
                  <div className="vn-cal__agenda-empty">
                    <p>Сегодня ничего не запланировано.</p>
                    <button
                      type="button"
                      className="vn-cal__btn vn-cal__btn-small"
                      onClick={onCreateEvent}
                    >
                      Создать событие
                    </button>
                  </div>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
