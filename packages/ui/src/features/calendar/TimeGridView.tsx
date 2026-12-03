import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { CalendarEvent } from '@vaultnote/core';
import {
  HOURS,
  SLOT_HEIGHT,
  SLOT_MINUTES,
  WEEKDAYS_SHORT,
  atMinutes,
  capitalize,
  dateLabel,
  dayKey,
  eventRangeLabel,
  isAllDayEvent,
  layoutDayEvents,
  pad,
  timeLabel,
  weekdayLong,
} from './calendarUtils';
import { IconEvent } from './icons';

export interface TimeGridViewProps {
  variant: 'week' | 'day';
  days: Date[];
  eventsByDay: Map<string, CalendarEvent[]>;
  onOpenDay: (date: Date) => void;
  onOpenEvent: (id: string) => void;
  onCreate: (start: Date, end: Date) => void;
}

interface Selection {
  key: string;
  start: number;
  end: number;
}

interface DragState {
  key: string;
  anchor: number;
}

function minutesFromPointer(
  event: ReactPointerEvent<HTMLDivElement>,
  element: HTMLDivElement,
): number {
  const rect = element.getBoundingClientRect();
  const offset = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);
  const raw = (offset / Math.max(rect.height, 1)) * 1440;
  return Math.min(1440, Math.round(raw / SLOT_MINUTES) * SLOT_MINUTES);
}

export function TimeGridView({
  variant,
  days,
  eventsByDay,
  onOpenDay,
  onOpenEvent,
  onCreate,
}: TimeGridViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const current = new Date();
    const todayIndex = days.findIndex((day) => dayKey(day) === dayKey(current));
    const hour = todayIndex >= 0 ? current.getHours() : 8;
    element.scrollTop = Math.max(0, hour * SLOT_HEIGHT - 40);
    if (element.scrollWidth > element.clientWidth && todayIndex > 0) {
      const gutter = 46;
      const columnWidth = (element.scrollWidth - gutter) / days.length;
      element.scrollLeft = Math.max(0, todayIndex * columnWidth - 40);
    }
    // Scroll once per variant: day and week each open near the working hours.
  }, [variant]);

  const nowKey = dayKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>, key: string) => {
    if (event.button !== 0 || event.pointerType !== 'mouse') return;
    const target = event.target as HTMLElement;
    if (target.closest('.vn-cal__grid-event')) return;
    const minutes = minutesFromPointer(event, event.currentTarget);
    dragRef.current = { key, anchor: minutes };
    setSelection({ key, start: minutes, end: minutes });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const minutes = minutesFromPointer(event, event.currentTarget);
    if (minutes !== drag.anchor) {
      setSelection({
        key: drag.key,
        start: Math.min(drag.anchor, minutes),
        end: Math.max(drag.anchor, minutes),
      });
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>, day: Date) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const minutes = minutesFromPointer(event, event.currentTarget);
    const start = Math.min(drag.anchor, minutes);
    const end = Math.max(drag.anchor, minutes);
    setSelection(null);
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);

    if (end - start < SLOT_MINUTES) {
      const slot = Math.min(drag.anchor, 1440 - 60);
      onCreate(atMinutes(day, slot), atMinutes(day, slot + 60));
      return;
    }
    onCreate(atMinutes(day, start), atMinutes(day, Math.min(end, 1440)));
  };

  const handlePointerCancel = () => {
    dragRef.current = null;
    setSelection(null);
  };

  const handleSlotClick = (day: Date, hour: number) => {
    if (suppressClickRef.current) return;
    const start = atMinutes(day, hour * 60);
    onCreate(start, atMinutes(day, hour * 60 + 60));
  };

  return (
    <div className="vn-cal__timegrid" data-variant={variant}>
      <div className="vn-cal__grid-scroll" ref={scrollRef}>
        <div className="vn-cal__grid-head">
          <div className="vn-cal__grid-corner" aria-hidden="true" />
          {days.map((day) => {
            const key = dayKey(day);
            const today = key === nowKey;
            const classes = ['vn-cal__grid-day'];
            if (today) classes.push('is-today');
            const label = `${capitalize(weekdayLong(day))}, ${dateLabel(day)}`;
            if (variant === 'week') {
              return (
                <button
                  key={key}
                  type="button"
                  className={classes.join(' ')}
                  aria-label={`Открыть день: ${label}`}
                  onClick={() => onOpenDay(day)}
                >
                  <span className="vn-cal__grid-dow">
                    {WEEKDAYS_SHORT[(day.getDay() + 6) % 7]}
                  </span>
                  <span className="vn-cal__grid-num">{day.getDate()}</span>
                </button>
              );
            }
            return (
              <div key={key} className={classes.join(' ')}>
                <span className="vn-cal__grid-dow">{capitalize(weekdayLong(day))}</span>
                <span className="vn-cal__grid-num">{day.getDate()}</span>
              </div>
            );
          })}
        </div>

        <div className="vn-cal__allday">
          <div className="vn-cal__allday-label">весь день</div>
          {days.map((day) => {
            const key = dayKey(day);
            const allDay = (eventsByDay.get(key) ?? []).filter(isAllDayEvent);
            return (
              <div className="vn-cal__allday-cell" key={key}>
                {allDay.length === 0 ? (
                  <span className="vn-cal__allday-empty" aria-hidden="true">
                    ·
                  </span>
                ) : (
                  allDay.map((event) => (
                    <button
                      key={event.id}
                      type="button"
                      className="vn-cal__allday-event"
                      title={event.title}
                      onClick={() => onOpenEvent(event.id)}
                    >
                      <IconEvent className="vn-cal__entry-icon" />
                      <span className="vn-cal__entry-title">{event.title}</span>
                    </button>
                  ))
                )}
              </div>
            );
          })}
        </div>

        <div className="vn-cal__grid-body">
          <div className="vn-cal__time-rail" aria-hidden="true">
            {HOURS.map((hour) => (
              <div className="vn-cal__hour-label" key={hour}>
                {pad(hour)}:00
              </div>
            ))}
          </div>

          {days.map((day) => {
            const key = dayKey(day);
            const placed = layoutDayEvents(eventsByDay.get(key) ?? [], key);
            const today = key === nowKey;
            const activeSelection =
              selection && selection.key === key && selection.end > selection.start
                ? selection
                : null;

            return (
              <div className="vn-cal__col" key={key}>
                <div
                  className="vn-cal__slots"
                  onPointerDown={(event) => handlePointerDown(event, key)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={(event) => handlePointerUp(event, day)}
                  onPointerCancel={handlePointerCancel}
                >
                  {HOURS.map((hour) => (
                    <button
                      key={hour}
                      type="button"
                      className="vn-cal__slot"
                      aria-label={`Создать событие: ${dateLabel(day)}, ${pad(hour)}:00`}
                      onClick={() => handleSlotClick(day, hour)}
                    />
                  ))}

                  <div className="vn-cal__events-layer">
                    {placed.map(({ event, top, height, left, width, compact }) => {
                      const classes = ['vn-cal__grid-event'];
                      if (event.mark) classes.push(`is-${event.mark}`);
                      if (compact) classes.push('is-compact');
                      const style = {
                        '--ev-top': `${top}%`,
                        '--ev-height': `${height}%`,
                        '--ev-left': `${left}%`,
                        '--ev-width': `${width}%`,
                      } as CSSProperties;
                      return (
                        <button
                          key={event.id}
                          type="button"
                          className={classes.join(' ')}
                          style={style}
                          title={`${event.title}, ${eventRangeLabel(event)}`}
                          onPointerDown={(pointer) => pointer.stopPropagation()}
                          onClick={() => onOpenEvent(event.id)}
                        >
                          <span className="vn-cal__grid-event-time">
                            {eventRangeLabel(event)}
                          </span>
                          <span className="vn-cal__grid-event-title">{event.title}</span>
                        </button>
                      );
                    })}
                  </div>

                  {activeSelection ? (
                    <div
                      className="vn-cal__selection"
                      aria-hidden="true"
                      style={
                        {
                          '--sel-top': `${(activeSelection.start / 1440) * 100}%`,
                          '--sel-height': `${
                            ((activeSelection.end - activeSelection.start) / 1440) * 100
                          }%`,
                        } as CSSProperties
                      }
                    />
                  ) : null}

                  {today ? (
                    <div
                      className="vn-cal__now"
                      aria-hidden="true"
                      style={{ '--now-top': `${(nowMinutes / 1440) * 100}%` } as CSSProperties}
                    >
                      <span className="vn-cal__now-dot" />
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <span className="vn-cal__sr">
        Сетка на {variant === 'week' ? 'неделю' : 'день'}. Нажмите на свободный час,
        чтобы создать событие. Время {timeLabel(now.toISOString())}.
      </span>
    </div>
  );
}
