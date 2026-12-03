import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CalendarEvent, CalendarService, NoteMeta } from '@vaultnote/core';
import { useAppStore } from '../../store/useAppStore';
import { AgendaView } from './AgendaView';
import { CalendarToolbar } from './CalendarToolbar';
import { DayView } from './DayView';
import { EventPanel } from './EventPanel';
import { MonthView } from './MonthView';
import { TimeGridView } from './TimeGridView';
import {
  AGENDA_DAYS,
  addDays,
  atMinutes,
  basenameDate,
  dayKey,
  daysForMode,
  defaultDraft,
  fromLocalInput,
  groupEventsByDay,
  isSameMonth,
  isoDay,
  monthWeeks,
  noteTitle,
  parseDayKey,
  parseReminders,
  periodTitle,
  rangeForMode,
  startOfDay,
  toLocalInput,
  type CalendarMode,
  type Draft,
} from './calendarUtils';
import './calendar.css';

export interface CalendarViewProps {
  calendar: CalendarService;
  /** ISO date inside the month to show first. Defaults to today. */
  initialMonth?: string;
  className?: string;
}

const MODE_KEY = 'vaultnote.calendar.mode.v1';

function isMode(value: string | null): value is CalendarMode {
  return value === 'month' || value === 'week' || value === 'day' || value === 'agenda';
}

function readStoredMode(): CalendarMode | null {
  try {
    const value = localStorage.getItem(MODE_KEY);
    return isMode(value) ? value : null;
  } catch {
    return null;
  }
}

function persistMode(mode: CalendarMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Storage can be unavailable in private mode. The calendar still works.
  }
}

function prefersAgenda(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 900px)').matches
  );
}

function initialCursor(initialMonth?: string): Date {
  if (initialMonth) {
    const parsed = parseDayKey(initialMonth);
    if (parsed) return parsed;
    const fallback = new Date(initialMonth);
    if (!Number.isNaN(fallback.getTime())) return startOfDay(fallback);
  }
  return startOfDay(new Date());
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function CalendarSkeleton({ mode }: { mode: CalendarMode }) {
  const count = mode === 'month' ? 14 : mode === 'agenda' ? 6 : 9;
  return (
    <div className={`vn-cal__skeleton is-${mode}`} role="status" aria-live="polite" aria-busy="true">
      <span className="vn-cal__sr">Загружаем события</span>
      {Array.from({ length: count }, (_, index) => (
        <span className="vn-cal__skeleton-block" key={index} />
      ))}
    </div>
  );
}

export function CalendarView({ calendar, initialMonth, className }: CalendarViewProps) {
  const notes = useAppStore((state) => state.notes);
  const openNote = useAppStore((state) => state.openNote);
  const createNote = useAppStore((state) => state.createNote);
  const setNotice = useAppStore((state) => state.setNotice);

  const [mode, setMode] = useState<CalendarMode>(
    () => readStoredMode() ?? (prefersAgenda() ? 'agenda' : 'month'),
  );
  const [cursor, setCursor] = useState<Date>(() => initialCursor(initialMonth));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loadedRange, setLoadedRange] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const previousModeRef = useRef<CalendarMode>('month');
  const requestRef = useRef(0);
  const titleWrapRef = useRef<HTMLDivElement>(null);

  const today = startOfDay(new Date());
  const todayKey = dayKey(today);

  const range = useMemo(() => rangeForMode(mode, cursor), [mode, cursor]);
  const rangeKey = `${range.start.getTime()}:${range.end.getTime()}`;
  const visibleDays = useMemo(() => daysForMode(mode, cursor), [mode, cursor]);
  const weeks = useMemo(() => (mode === 'month' ? monthWeeks(cursor) : []), [mode, cursor]);
  const pending = loadedRange !== rangeKey;

  const reload = useCallback(async () => {
    const token = ++requestRef.current;
    setRefreshing(true);
    setError(null);
    try {
      const list = await calendar.list({
        start: range.start.toISOString(),
        end: range.end.toISOString(),
      });
      if (requestRef.current !== token) return;
      setEvents(list);
      setLoadedRange(rangeKey);
    } catch (err) {
      if (requestRef.current !== token) return;
      setError(errorMessage(err));
      setLoadedRange(rangeKey);
    } finally {
      if (requestRef.current === token) setRefreshing(false);
    }
  }, [calendar, range.end, range.start, rangeKey]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const notesByDay = useMemo(() => {
    const map = new Map<string, NoteMeta[]>();
    const append = (key: string, note: NoteMeta) => {
      const bucket = map.get(key);
      if (!bucket) {
        map.set(key, [note]);
        return;
      }
      if (!bucket.some((item) => item.path === note.path)) bucket.push(note);
    };
    for (const note of notes) {
      const fromFrontmatter = isoDay(note.frontmatter.date);
      if (fromFrontmatter) append(fromFrontmatter, note);
      const fromName = basenameDate(note.path);
      if (fromName) append(fromName, note);
    }
    return map;
  }, [notes]);

  const notesByPath = useMemo(() => {
    const map = new Map<string, NoteMeta>();
    for (const note of notes) map.set(note.path, note);
    return map;
  }, [notes]);

  const eventsByDay = useMemo(
    () => groupEventsByDay(events, visibleDays),
    [events, visibleDays],
  );

  const notesForDay = useCallback(
    (key: string): NoteMeta[] => {
      const result = [...(notesByDay.get(key) ?? [])];
      for (const event of eventsByDay.get(key) ?? []) {
        if (!event.linkedNote) continue;
        const linked = notesByPath.get(event.linkedNote);
        if (linked && !result.some((note) => note.path === linked.path)) result.push(linked);
      }
      return result.sort((a, b) => noteTitle(a).localeCompare(noteTitle(b), 'ru'));
    },
    [eventsByDay, notesByDay, notesByPath],
  );

  const stats = useMemo(() => {
    const eventIds = new Set<string>();
    const notePaths = new Set<string>();
    for (const day of visibleDays) {
      if (mode === 'month' && !isSameMonth(day, cursor)) continue;
      const key = dayKey(day);
      for (const event of eventsByDay.get(key) ?? []) eventIds.add(event.id);
      for (const note of notesForDay(key)) notePaths.add(note.path);
    }
    return { events: eventIds.size, notes: notePaths.size };
  }, [cursor, eventsByDay, mode, notesForDay, visibleDays]);

  const isEmpty = !pending && !refreshing && !error && stats.events === 0 && stats.notes === 0;
  const dayNotes = mode === 'day' ? notesForDay(dayKey(cursor)) : [];

  const openNewDefault = useCallback(() => {
    const base = mode === 'day' ? cursor : new Date();
    setFormError(null);
    setDraft(defaultDraft(atMinutes(base, 9 * 60), atMinutes(base, 10 * 60)));
  }, [mode, cursor]);

  const openNewAt = useCallback((start: Date, end: Date) => {
    setFormError(null);
    setDraft(defaultDraft(start, end));
  }, []);

  const openEdit = useCallback(
    async (eventId: string) => {
      const masterId = eventId.includes('@') ? eventId.slice(0, eventId.indexOf('@')) : eventId;
      try {
        const event =
          (await calendar.get(masterId)) ?? events.find((item) => item.id === eventId) ?? null;
        if (!event) {
          setError('Событие не найдено');
          return;
        }
        setDraft({
          id: event.id,
          title: event.title,
          description: event.description ?? '',
          start: toLocalInput(new Date(event.start)),
          end: toLocalInput(new Date(event.end)),
          allDay: event.allDay === true,
          rrule: event.rrule ?? '',
          reminders: event.reminders.map((item) => item.minutesBefore).join(', '),
          linkedNote: event.linkedNote ?? '',
          mark: event.mark ?? null,
        });
        setFormError(null);
        setError(null);
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    [calendar, events],
  );

  const saveDraft = useCallback(async () => {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) {
      setFormError('У события должно быть название');
      return;
    }
    const start = new Date(draft.start);
    const end = new Date(draft.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setFormError('Проверьте дату и время');
      return;
    }
    if (end.getTime() <= start.getTime()) {
      setFormError('Конец должен быть позже начала');
      return;
    }

    setBusy(true);
    setFormError(null);
    try {
      const payload = {
        title,
        description: draft.description.trim() || undefined,
        start: fromLocalInput(draft.start),
        end: fromLocalInput(draft.end),
        allDay: draft.allDay,
        rrule: draft.rrule.trim() || undefined,
        reminders: parseReminders(draft.reminders),
        linkedNote: draft.linkedNote.trim() || undefined,
      };
      if (draft.id) {
        await calendar.update(draft.id, payload);
        setNotice('Событие сохранено', 'success');
      } else {
        await calendar.create({ ...payload, mark: null, source: { provider: 'local' } });
        setNotice('Событие создано', 'success');
      }
      setDraft((current) => (current === draft ? null : current));
      setFormError(null);
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [calendar, draft, reload, setNotice]);

  const removeDraft = useCallback(async () => {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await calendar.remove(draft.id);
      setDraft((current) => (current?.id === draft.id ? null : current));
      setNotice('Событие удалено', 'success');
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [calendar, draft?.id, reload, setNotice]);

  const setMark = useCallback(
    async (mark: CalendarEvent['mark']) => {
      if (!draft?.id) return;
      setBusy(true);
      try {
        await calendar.update(draft.id, { mark });
        setDraft((current) => (current ? { ...current, mark } : current));
        await reload();
      } catch (err) {
        setFormError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [calendar, draft?.id, reload],
  );

  const shiftPeriod = useCallback(
    (delta: number) => {
      setPickerOpen(false);
      setCursor((previous) => {
        switch (mode) {
          case 'month':
            return new Date(previous.getFullYear(), previous.getMonth() + delta, 1);
          case 'week':
            return addDays(previous, delta * 7);
          case 'day':
            return addDays(previous, delta);
          case 'agenda':
            return addDays(previous, delta * AGENDA_DAYS);
        }
      });
    },
    [mode],
  );

  const goToday = useCallback(() => {
    setPickerOpen(false);
    setCursor(startOfDay(new Date()));
  }, []);

  const selectMode = useCallback(
    (next: CalendarMode) => {
      if (next === mode) return;
      if (next === 'day') previousModeRef.current = mode;
      if (next === 'week' || next === 'day') {
        setCursor((previous) => {
          const now = startOfDay(new Date());
          if (previous.getDate() === 1 && isSameMonth(previous, now)) return now;
          return previous;
        });
      }
      setMode(next);
      persistMode(next);
      setPickerOpen(false);
    },
    [mode],
  );

  const openDay = useCallback(
    (date: Date) => {
      if (mode !== 'day') previousModeRef.current = mode;
      setCursor(startOfDay(date));
      setMode('day');
      persistMode('day');
      setPickerOpen(false);
    },
    [mode],
  );

  const goBack = useCallback(() => {
    const target = previousModeRef.current === 'day' ? 'month' : previousModeRef.current;
    setMode(target);
    persistMode(target);
    setPickerOpen(false);
  }, []);

  const pickDate = useCallback(
    (date: Date) => {
      setCursor(mode === 'month' ? new Date(date.getFullYear(), date.getMonth(), 1) : date);
    },
    [mode],
  );

  const openDayNote = useCallback(
    async (date: Date) => {
      const key = dayKey(date);
      const existing =
        notes.find((note) => note.path === `${key}.md`) ??
        notes.find((note) => basenameDate(note.path) === key);
      try {
        if (existing) {
          await openNote(existing.path);
          return;
        }
        const created = await createNote('', key);
        if (!created) {
          setNotice('Не удалось создать заметку дня', 'error');
        } else {
          setNotice(`Заметка ${key}.md создана`, 'success');
        }
      } catch (err) {
        setNotice(`Не удалось создать заметку: ${errorMessage(err)}`, 'error');
      }
    },
    [createNote, notes, openNote, setNotice],
  );

  const closeDraft = useCallback(() => {
    setDraft(null);
    setFormError(null);
    setBusy(false);
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      if (event.key === 'Escape') {
        if (draft) {
          closeDraft();
          return;
        }
        if (pickerOpen) {
          setPickerOpen(false);
          return;
        }
        if (mode === 'day') goBack();
        return;
      }
      if (draft) return;

      if (event.code === 'KeyT') {
        event.preventDefault();
        goToday();
        return;
      }
      if (event.code === 'KeyM') {
        event.preventDefault();
        selectMode('month');
        return;
      }
      if (event.code === 'KeyW') {
        event.preventDefault();
        selectMode('week');
        return;
      }
      if (event.code === 'KeyD') {
        event.preventDefault();
        selectMode('day');
        return;
      }
      if (event.code === 'KeyA') {
        event.preventDefault();
        selectMode('agenda');
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        shiftPeriod(-1);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        shiftPeriod(1);
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [closeDraft, draft, goBack, goToday, mode, pickerOpen, selectMode, shiftPeriod]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!titleWrapRef.current?.contains(event.target as Node)) setPickerOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [pickerOpen]);

  return (
    <div
      className={className ? `vn-cal ${className}` : 'vn-cal'}
      data-mode={mode}
    >
      <h1 className="sr-only">Календарь</h1>
      <div className="vn-cal__main">
        <CalendarToolbar
          mode={mode}
          title={periodTitle(mode, cursor)}
          cursor={cursor}
          eventCount={stats.events}
          noteCount={stats.notes}
          refreshing={refreshing && !pending}
          pickerOpen={pickerOpen}
          titleWrapRef={titleWrapRef}
          onShift={shiftPeriod}
          onToday={goToday}
          onSelectMode={selectMode}
          onTogglePicker={() => setPickerOpen((open) => !open)}
          onPickDate={pickDate}
          onClosePicker={() => setPickerOpen(false)}
          onNewEvent={openNewDefault}
        />

        {error ? (
          <div className="vn-cal__status is-error" role="alert">
            <span className="vn-cal__status-text">
              Не удалось загрузить события. {error}
            </span>
            <button type="button" className="vn-cal__btn" onClick={() => void reload()}>
              Повторить
            </button>
          </div>
        ) : null}

        <div className="vn-cal__body">
          {pending ? (
            <CalendarSkeleton mode={mode} />
          ) : (
            <>
              {mode === 'month' && isEmpty ? (
                <div className="vn-cal__empty-banner" role="status">
                  <p className="vn-cal__empty-title">В этом месяце пусто.</p>
                  <div className="vn-cal__empty-actions">
                    <button
                      type="button"
                      className="vn-cal__btn vn-cal__btn-primary"
                      onClick={openNewDefault}
                    >
                      Создать событие
                    </button>
                    <button type="button" className="vn-cal__btn" onClick={goToday}>
                      Открыть сегодня
                    </button>
                  </div>
                </div>
              ) : null}

              {mode === 'month' ? (
                <MonthView
                  cursor={cursor}
                  weeks={weeks}
                  eventsByDay={eventsByDay}
                  notesForDay={notesForDay}
                  todayKey={todayKey}
                  onOpenDay={openDay}
                  onOpenEvent={(id) => void openEdit(id)}
                  onOpenNote={(path) => void openNote(path)}
                />
              ) : null}

              {mode === 'week' ? (
                <TimeGridView
                  variant="week"
                  days={visibleDays}
                  eventsByDay={eventsByDay}
                  onOpenDay={openDay}
                  onOpenEvent={(id) => void openEdit(id)}
                  onCreate={openNewAt}
                />
              ) : null}

              {mode === 'day' ? (
                <DayView
                  day={cursor}
                  eventsByDay={eventsByDay}
                  notes={dayNotes}
                  onBack={goBack}
                  onOpenEvent={(id) => void openEdit(id)}
                  onOpenNote={(path) => void openNote(path)}
                  onCreateNote={() => void openDayNote(cursor)}
                  onCreateEvent={openNewAt}
                />
              ) : null}

              {mode === 'agenda' ? (
                <AgendaView
                  days={visibleDays}
                  eventsByDay={eventsByDay}
                  notesForDay={notesForDay}
                  todayKey={todayKey}
                  onOpenDay={openDay}
                  onOpenEvent={(id) => void openEdit(id)}
                  onOpenNote={(path) => void openNote(path)}
                  onCreateEvent={openNewDefault}
                  onToday={goToday}
                />
              ) : null}
            </>
          )}
        </div>
      </div>

      {draft ? (
        <EventPanel
          draft={draft}
          busy={busy}
          error={formError}
          onChange={setDraft}
          onSave={() => void saveDraft()}
          onRemove={() => void removeDraft()}
          onSetMark={(mark) => void setMark(mark)}
          onClose={closeDraft}
        />
      ) : null}
    </div>
  );
}
