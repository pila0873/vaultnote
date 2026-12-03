import type { CalendarEvent, NoteMeta } from '@vaultnote/core';

export type CalendarMode = 'month' | 'week' | 'day' | 'agenda';

export const MODES: CalendarMode[] = ['month', 'week', 'day', 'agenda'];

export const MODE_LABELS: Record<CalendarMode, string> = {
  month: 'Месяц',
  week: 'Неделя',
  day: 'День',
  agenda: 'Повестка',
};

export const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const WEEKDAYS_LONG = [
  'понедельник',
  'вторник',
  'среда',
  'четверг',
  'пятница',
  'суббота',
  'воскресенье',
];
export const MONTHS_NOM = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
];
export const MONTHS_GEN = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];
export const MONTHS_SHORT = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

export const MAX_ENTRIES = 3;
export const AGENDA_DAYS = 30;
export const SLOT_MINUTES = 15;
export const SLOT_HEIGHT = 44;
export const HOURS = Array.from({ length: 24 }, (_, index) => index);

export const MARKS: Record<string, { glyph: string; label: string }> = {
  done: { glyph: '✓', label: 'выполнено' },
  skipped: { glyph: '–', label: 'пропущено' },
  note: { glyph: '·', label: 'заметка' },
};

export const MARK_OPTIONS = ['done', 'skipped', 'note', null] as const;

export interface Draft {
  id: string | null;
  title: string;
  description: string;
  start: string;
  end: string;
  allDay: boolean;
  rrule: string;
  reminders: string;
  linkedNote: string;
  mark: CalendarEvent['mark'];
}

export const pad = (value: number) => String(value).padStart(2, '0');

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function addMinutes(date: Date, minutes: number): Date {
  const next = new Date(date);
  next.setMinutes(next.getMinutes() + minutes);
  return next;
}

export function atMinutes(day: Date, minutes: number): Date {
  const next = startOfDay(day);
  next.setMinutes(minutes);
  return next;
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDayKey(value: string): Date | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return startOfDay(date);
}

export function isoDay(value: unknown): string | null {
  if (typeof value === 'string') {
    const parsed = parseDayKey(value);
    if (parsed) return dayKey(parsed);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return dayKey(value);
  return null;
}

export function basenameDate(path: string): string | null {
  const name = path.split('/').pop()?.replace(/\.md$/i, '') ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(name) ? name : null;
}

export function startOfWeek(date: Date): Date {
  const offset = (date.getDay() + 6) % 7;
  return addDays(startOfDay(date), -offset);
}

export function weekDays(date: Date): Date[] {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function monthWeeks(cursor: Date): Date[][] {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  const offset = (first.getDay() + 6) % 7;
  const totalDays = offset + last.getDate();
  const weekCount = Math.ceil(totalDays / 7);
  return Array.from({ length: weekCount }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const date = new Date(first);
      date.setDate(first.getDate() - offset + week * 7 + day);
      return date;
    }),
  );
}

export function daysForMode(mode: CalendarMode, cursor: Date): Date[] {
  switch (mode) {
    case 'month':
      return monthWeeks(cursor).flat();
    case 'week':
      return weekDays(cursor);
    case 'day':
      return [startOfDay(cursor)];
    case 'agenda':
      return Array.from({ length: AGENDA_DAYS }, (_, index) => addDays(startOfDay(cursor), index));
  }
}

export function rangeForMode(
  mode: CalendarMode,
  cursor: Date,
): { start: Date; end: Date } {
  const days = daysForMode(mode, cursor);
  return {
    start: startOfDay(days[0]),
    end: addDays(startOfDay(days[days.length - 1]), 1),
  };
}

export function weekdayLong(date: Date): string {
  return WEEKDAYS_LONG[(date.getDay() + 6) % 7];
}

export function capitalize(value: string): string {
  if (!value) return value;
  return value.slice(0, 1).toUpperCase() + value.slice(1);
}

export function dateLabel(date: Date): string {
  return `${date.getDate()} ${MONTHS_GEN[date.getMonth()]} ${date.getFullYear()}`;
}

export function fullDateLabel(date: Date): string {
  return `${capitalize(weekdayLong(date))}, ${dateLabel(date)}`;
}

export function weekRangeLabel(weekStart: Date): string {
  const end = addDays(weekStart, 6);
  if (isSameMonth(weekStart, end)) {
    return `${weekStart.getDate()} – ${end.getDate()} ${MONTHS_GEN[weekStart.getMonth()]} ${weekStart.getFullYear()}`;
  }
  if (weekStart.getFullYear() === end.getFullYear()) {
    return `${weekStart.getDate()} ${MONTHS_SHORT[weekStart.getMonth()]} – ${end.getDate()} ${MONTHS_SHORT[end.getMonth()]} ${weekStart.getFullYear()}`;
  }
  return `${weekStart.getDate()} ${MONTHS_SHORT[weekStart.getMonth()]} ${weekStart.getFullYear()} – ${end.getDate()} ${MONTHS_SHORT[end.getMonth()]} ${end.getFullYear()}`;
}

export function rangeLabel(start: Date, endExclusive: Date): string {
  const end = addDays(endExclusive, -1);
  if (isSameDay(start, end)) return dateLabel(start);
  if (isSameMonth(start, end)) {
    return `${start.getDate()} – ${end.getDate()} ${MONTHS_GEN[start.getMonth()]} ${start.getFullYear()}`;
  }
  if (start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()} ${MONTHS_SHORT[start.getMonth()]} – ${end.getDate()} ${MONTHS_SHORT[end.getMonth()]} ${start.getFullYear()}`;
  }
  return `${start.getDate()} ${MONTHS_SHORT[start.getMonth()]} ${start.getFullYear()} – ${end.getDate()} ${MONTHS_SHORT[end.getMonth()]} ${end.getFullYear()}`;
}

export function periodTitle(mode: CalendarMode, cursor: Date): string {
  switch (mode) {
    case 'month':
      return `${MONTHS_NOM[cursor.getMonth()]} ${cursor.getFullYear()}`;
    case 'week':
      return weekRangeLabel(startOfWeek(cursor));
    case 'day':
      return fullDateLabel(cursor);
    case 'agenda':
      return rangeLabel(startOfDay(cursor), addDays(startOfDay(cursor), AGENDA_DAYS));
  }
}

export function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '00:00';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function eventRangeLabel(event: CalendarEvent): string {
  if (isAllDayEvent(event)) return 'весь день';
  return `${timeLabel(event.start)}–${timeLabel(event.end)}`;
}

export function eventStartLabel(event: CalendarEvent, key: string): string {
  if (isAllDayEvent(event)) return 'весь день';
  if (dayKey(new Date(event.start)) !== key) return '·';
  return timeLabel(event.start);
}

export function isAllDayEvent(event: CalendarEvent): boolean {
  return event.allDay === true;
}

export function plural(count: number, forms: [string, string, string]): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

export function noteTitle(note: NoteMeta): string {
  if (note.title) return note.title;
  const name = note.path.split('/').pop() ?? note.path;
  return name.replace(/\.md$/i, '');
}

export function toLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

export function parseReminders(raw: string): { minutesBefore: number }[] {
  return raw
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isFinite(value) && value >= 0)
    .filter((value, index, list) => list.indexOf(value) === index)
    .sort((a, b) => a - b)
    .map((minutesBefore) => ({ minutesBefore }));
}

export function defaultDraft(start: Date, end?: Date): Draft {
  const from = new Date(start);
  from.setSeconds(0, 0);
  const to = end ? new Date(end) : addMinutes(from, 60);
  return {
    id: null,
    title: '',
    description: '',
    start: toLocalInput(from),
    end: toLocalInput(to),
    allDay: false,
    rrule: '',
    reminders: '10',
    linkedNote: '',
    mark: null,
  };
}

export function groupEventsByDay(
  events: CalendarEvent[],
  days: Date[],
): Map<string, CalendarEvent[]> {
  const bounds = days.map((day) => {
    const start = startOfDay(day).getTime();
    return { key: dayKey(day), start, end: start + 24 * 60 * 60 * 1000 };
  });
  const map = new Map<string, CalendarEvent[]>();
  for (const bound of bounds) map.set(bound.key, []);

  for (const event of events) {
    const start = new Date(event.start).getTime();
    const end = new Date(event.end).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    for (const bound of bounds) {
      if (start < bound.end && end > bound.start) {
        map.get(bound.key)?.push(event);
      }
    }
  }

  for (const bucket of map.values()) bucket.sort(compareEvents);
  return map;
}

function compareEvents(a: CalendarEvent, b: CalendarEvent): number {
  const aAllDay = isAllDayEvent(a) ? 0 : 1;
  const bAllDay = isAllDayEvent(b) ? 0 : 1;
  if (aAllDay !== bAllDay) return aAllDay - bAllDay;
  const diff = new Date(a.start).getTime() - new Date(b.start).getTime();
  if (diff !== 0) return diff;
  return a.title.localeCompare(b.title, 'ru');
}

export interface PlacedEvent {
  event: CalendarEvent;
  top: number;
  height: number;
  left: number;
  width: number;
  compact: boolean;
}

interface LaidOut {
  event: CalendarEvent;
  startMin: number;
  endMin: number;
  lane: number;
}

export function layoutDayEvents(events: CalendarEvent[], key: string): PlacedEvent[] {
  const day = parseDayKey(key);
  if (!day) return [];
  const dayStart = day.getTime();
  const dayEnd = addDays(day, 1).getTime();
  const items: LaidOut[] = [];

  for (const event of events) {
    if (isAllDayEvent(event)) continue;
    const start = new Date(event.start).getTime();
    const end = new Date(event.end).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const from = Math.max(start, dayStart);
    const to = Math.min(end, dayEnd);
    if (to <= from) continue;
    items.push({
      event,
      startMin: (from - dayStart) / 60000,
      endMin: (to - dayStart) / 60000,
      lane: 0,
    });
  }

  items.sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  const placed: PlacedEvent[] = [];
  let index = 0;
  while (index < items.length) {
    const cluster: LaidOut[] = [items[index]];
    let clusterEnd = items[index].endMin;
    index += 1;
    while (index < items.length && items[index].startMin < clusterEnd) {
      cluster.push(items[index]);
      clusterEnd = Math.max(clusterEnd, items[index].endMin);
      index += 1;
    }

    const laneEnds: number[] = [];
    for (const item of cluster) {
      let lane = laneEnds.findIndex((end) => end <= item.startMin);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.endMin);
      } else {
        laneEnds[lane] = item.endMin;
      }
      item.lane = lane;
    }

    const lanes = Math.max(1, laneEnds.length);
    for (const item of cluster) {
      const minutes = item.endMin - item.startMin;
      placed.push({
        event: item.event,
        top: (item.startMin / 1440) * 100,
        height: (Math.max(minutes, 15) / 1440) * 100,
        left: (item.lane / lanes) * 100,
        width: (1 / lanes) * 100,
        compact: minutes < 30,
      });
    }
  }

  return placed;
}
