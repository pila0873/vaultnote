import { Fragment } from 'react';
import type { CalendarEvent, NoteMeta } from '@vaultnote/core';
import {
  MAX_ENTRIES,
  MARKS,
  WEEKDAYS_SHORT,
  dayKey,
  eventStartLabel,
  noteTitle,
  weekRangeLabel,
} from './calendarUtils';
import { IconEvent, IconNote } from './icons';

export interface MonthViewProps {
  cursor: Date;
  weeks: Date[][];
  eventsByDay: Map<string, CalendarEvent[]>;
  notesForDay: (key: string) => NoteMeta[];
  todayKey: string;
  onOpenDay: (date: Date) => void;
  onOpenEvent: (id: string) => void;
  onOpenNote: (path: string) => void;
}

export function MonthView({
  cursor,
  weeks,
  eventsByDay,
  notesForDay,
  todayKey,
  onOpenDay,
  onOpenEvent,
  onOpenNote,
}: MonthViewProps) {
  return (
    <div className="vn-cal__scroll">
      <div className="vn-cal__weeks">
        {weeks.map((week) => (
          <Fragment key={dayKey(week[0])}>
            <div className="vn-cal__week-head">
              <span className="vn-cal__week-label">{weekRangeLabel(week[0])}</span>
            </div>

            {week.map((day, index) => {
              const key = dayKey(day);
              const list = eventsByDay.get(key) ?? [];
              const notes = notesForDay(key);
              const outside = day.getMonth() !== cursor.getMonth();
              const today = key === todayKey;
              const hiddenEvents = list.length - MAX_ENTRIES;
              const hiddenNotes = notes.length - MAX_ENTRIES;
              const classes = ['vn-cal__day'];
              if (outside) classes.push('is-outside');
              if (today) classes.push('is-today');

              return (
              <div className={classes.join(' ')} key={key}>
                <button
                  type="button"
                  className="vn-cal__day-open"
                  aria-label={`Открыть день: ${WEEKDAYS_SHORT[index]}, ${day.getDate()}`}
                  aria-current={today ? 'date' : undefined}
                  onClick={() => onOpenDay(day)}
                />

                <div className="vn-cal__day-head">
                  <span className="vn-cal__dow">{WEEKDAYS_SHORT[index]}</span>
                  <span className="vn-cal__daynum">{day.getDate()}</span>
                  {today ? <span className="vn-cal__today-tag">сегодня</span> : null}
                </div>

                <div className="vn-cal__entries">
                  {list.slice(0, MAX_ENTRIES).map((event) => (
                    <button
                      type="button"
                      key={event.id}
                      className={
                        event.mark ? `vn-cal__event is-${event.mark}` : 'vn-cal__event'
                      }
                      title={`${event.title}${event.rrule ? ', повторяется' : ''}`}
                      onClick={(click) => {
                        click.stopPropagation();
                        onOpenEvent(event.id);
                      }}
                    >
                      <IconEvent className="vn-cal__entry-icon" />
                      <span className="vn-cal__entry-time">{eventStartLabel(event, key)}</span>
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
                  {hiddenEvents > 0 ? (
                    <button
                      type="button"
                      className="vn-cal__more"
                      onClick={(click) => {
                        click.stopPropagation();
                        onOpenDay(day);
                      }}
                    >
                      ещё {hiddenEvents}
                    </button>
                  ) : null}
                </div>

                <div className="vn-cal__notes">
                  {notes.slice(0, MAX_ENTRIES).map((note) => (
                    <button
                      type="button"
                      key={note.path}
                      className="vn-cal__note"
                      title={note.path}
                      onClick={(click) => {
                        click.stopPropagation();
                        onOpenNote(note.path);
                      }}
                    >
                      <IconNote className="vn-cal__entry-icon" />
                      <span className="vn-cal__entry-title">{noteTitle(note)}</span>
                    </button>
                  ))}
                  {hiddenNotes > 0 ? (
                    <button
                      type="button"
                      className="vn-cal__more"
                      onClick={(click) => {
                        click.stopPropagation();
                        onOpenDay(day);
                      }}
                    >
                      ещё {hiddenNotes}
                    </button>
                  ) : null}
                </div>
              </div>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
