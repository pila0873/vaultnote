// CalendarService — local JSON store + ICS (RFC 5545) via ical.js.
// Storage of record: `.vault/calendar/events.json` through the platform adapter.
// Google / CalDAV are declared providers and throw NOT_IMPLEMENTED on connect.

import ICAL from 'ical.js';
import type {
  CalendarEvent,
  CalendarProviderInfo,
  CalendarService,
  EventBus,
  Platform,
  VaultService,
} from '../types';
import { VaultError } from '../types';

export const CALENDAR_EVENTS_PATH = '.vault/calendar/events.json';
export const CALENDAR_DIR = '.vault/calendar';

const DAY_MS = 86_400_000;
const REMINDER_HORIZON_MS = 30 * DAY_MS;
const MAX_OCCURRENCES = 512;
const REMINDER_ID_PREFIX = 'cal:';

const PROVIDERS: CalendarProviderInfo[] = [
  { id: 'local', name: 'Local', connected: true, kind: 'local' },
  { id: 'google', name: 'Google Calendar', connected: false, kind: 'google' },
  { id: 'caldav', name: 'CalDAV', connected: false, kind: 'caldav' },
];

interface EventsFile {
  version: 1;
  events: CalendarEvent[];
}

// ───────────────────────────── helpers ────────────────────────────────

function newId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `evt_${Date.now().toString(36)}_${rand}`;
}

function parseIso(value: unknown, field: string): number {
  if (typeof value !== 'string' || value.length === 0) {
    throw new VaultError('PARSE', `calendar: ${field} must be an ISO 8601 string`);
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    throw new VaultError('PARSE', `calendar: ${field} is not a valid ISO 8601 date: ${value}`);
  }
  return ms;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function normalizeReminders(input: unknown): { minutesBefore: number }[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    throw new VaultError('PARSE', 'calendar: reminders must be an array');
  }
  const seen = new Set<number>();
  const out: { minutesBefore: number }[] = [];
  for (const raw of input) {
    const value = isPlainObject(raw) ? raw.minutesBefore : raw;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new VaultError('PARSE', 'calendar: reminder minutesBefore must be a non-negative number');
    }
    const minutes = Math.round(value);
    if (seen.has(minutes)) continue;
    seen.add(minutes);
    out.push({ minutesBefore: minutes });
  }
  out.sort((a, b) => a.minutesBefore - b.minutesBefore);
  return out;
}

function normalizeSource(input: unknown): { provider: string; externalId?: string } {
  if (input === undefined || input === null) return { provider: 'local' };
  if (!isPlainObject(input) || typeof input.provider !== 'string' || input.provider.length === 0) {
    throw new VaultError('PARSE', 'calendar: source.provider is required');
  }
  const source: { provider: string; externalId?: string } = { provider: input.provider };
  if (typeof input.externalId === 'string' && input.externalId.length > 0) {
    source.externalId = input.externalId;
  }
  return source;
}

function normalizeMark(input: unknown): CalendarEvent['mark'] {
  if (input === undefined || input === null) return null;
  if (input === 'done' || input === 'skipped' || input === 'note') return input;
  throw new VaultError('PARSE', `calendar: unknown mark "${String(input)}"`);
}

function normalizeRrule(input: unknown): string | undefined {
  if (input === undefined || input === null || input === '') return undefined;
  if (typeof input !== 'string') {
    throw new VaultError('PARSE', 'calendar: rrule must be a string');
  }
  try {
    // Round-trip through ical.js so invalid rules fail at the boundary.
    return ICAL.Recur.fromString(input).toString();
  } catch (err) {
    throw new VaultError('PARSE', `calendar: invalid rrule "${input}"`, err);
  }
}

function toIso(value: unknown, field: string): string {
  return new Date(parseIso(value, field)).toISOString();
}

function baseId(id: string): string {
  const at = id.indexOf('@');
  return at === -1 ? id : id.slice(0, at);
}

function occurrenceId(id: string, startMs: number): string {
  return `${id}@${new Date(startMs).toISOString()}`;
}

function eventComponent(e: CalendarEvent): ICAL.Component {
  const comp = new ICAL.Component('vevent');
  comp.addPropertyWithValue('uid', e.id);
  comp.addPropertyWithValue('summary', e.title);
  comp.addPropertyWithValue('dtstart', ICAL.Time.fromJSDate(new Date(e.start), true));
  comp.addPropertyWithValue('dtend', ICAL.Time.fromJSDate(new Date(e.end), true));
  if (e.rrule) comp.addPropertyWithValue('rrule', ICAL.Recur.fromString(e.rrule));
  return comp;
}

/**
 * Expands an event (including its RRULE) into concrete occurrences overlapping
 * [rangeStartMs, rangeEndMs). Non-recurring events yield zero or one instance.
 * Occurrence ids are `"<masterId>@<occurrenceStartIso>"`.
 */
function expandEvent(e: CalendarEvent, rangeStartMs: number, rangeEndMs: number): CalendarEvent[] {
  const startMs = Date.parse(e.start);
  const durationMs = Math.max(0, Date.parse(e.end) - startMs);
  if (!e.rrule) {
    const overlaps = startMs < rangeEndMs && startMs + durationMs > rangeStartMs;
    return overlaps ? [e] : [];
  }

  const out: CalendarEvent[] = [];
  let iterator: { next(): ICAL.Time | null };
  try {
    iterator = new ICAL.Event(eventComponent(e)).iterator();
  } catch (err) {
    throw new VaultError('PARSE', `calendar: cannot expand rrule for "${e.id}"`, err);
  }

  for (let guard = 0; guard < MAX_OCCURRENCES; guard += 1) {
    let next: ICAL.Time | null;
    try {
      next = iterator.next();
    } catch (err) {
      throw new VaultError('PARSE', `calendar: rrule expansion failed for "${e.id}"`, err);
    }
    if (!next) break;
    const occStart = next.toJSDate().getTime();
    if (occStart >= rangeEndMs) break;
    if (occStart + durationMs <= rangeStartMs) continue;
    out.push({
      ...e,
      id: occurrenceId(e.id, occStart),
      start: new Date(occStart).toISOString(),
      end: new Date(occStart + durationMs).toISOString(),
    });
  }
  return out;
}

// ───────────────────────────── factory ────────────────────────────────

export function createCalendarService(
  platform: Platform,
  vault: VaultService,
  eventsBus?: EventBus,
): CalendarService {
  void vault; // events live under `.vault/` via storage; vault is reserved for note links.
  const storage = platform.storage;
  const notifications = platform.notifications;

  let events: CalendarEvent[] | null = null;
  let loading: Promise<CalendarEvent[]> | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const changed = (id: string): void => {
    try {
      eventsBus?.emit('calendar:changed', { id });
    } catch {
      // A broken listener never blocks a calendar write.
    }
  };

  async function load(): Promise<CalendarEvent[]> {
    if (events) return events;
    if (!loading) {
      const attempt = (async () => {
        const stat = await storage.stat(CALENDAR_EVENTS_PATH);
        if (!stat) {
          events = [];
          return events;
        }
        const raw = await storage.readText(CALENDAR_EVENTS_PATH);
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch (err) {
          throw new VaultError('PARSE', `calendar: ${CALENDAR_EVENTS_PATH} is not valid JSON`, err);
        }
        const list = Array.isArray(parsed)
          ? parsed
          : isPlainObject(parsed) && Array.isArray(parsed.events)
            ? parsed.events
            : null;
        if (!list) {
          throw new VaultError('PARSE', `calendar: unexpected shape in ${CALENDAR_EVENTS_PATH}`);
        }
        events = list.map((item) => normalizeLoaded(item));
        return events;
      })();
      loading = attempt.catch((err: unknown) => {
        loading = null;
        throw err;
      });
    }
    return loading;
  }

  function normalizeLoaded(item: unknown): CalendarEvent {
    if (!isPlainObject(item) || typeof item.id !== 'string') {
      throw new VaultError('PARSE', 'calendar: stored event is missing an id');
    }
    return {
      id: item.id,
      title: typeof item.title === 'string' ? item.title : 'Untitled',
      description: typeof item.description === 'string' ? item.description : undefined,
      start: toIso(item.start, 'start'),
      end: toIso(item.end, 'end'),
      allDay: item.allDay === true,
      rrule: normalizeRrule(item.rrule),
      reminders: normalizeReminders(item.reminders),
      mark: normalizeMark(item.mark),
      linkedNote: typeof item.linkedNote === 'string' ? item.linkedNote : undefined,
      source: normalizeSource(item.source),
    };
  }

  function persist(next: CalendarEvent[]): Promise<void> {
    const payload = JSON.stringify({ version: 1, events: next } satisfies EventsFile, null, 2);
    writeChain = writeChain.then(async () => {
      try {
        await storage.mkdir(CALENDAR_DIR);
      } catch {
        // mkdir on an existing directory is adapter-specific; ignore.
      }
      await storage.writeText(CALENDAR_EVENTS_PATH, payload);
    });
    return writeChain;
  }

  function assertRange(range: { start: string; end: string }): { start: number; end: number } {
    if (!isPlainObject(range)) {
      throw new VaultError('PARSE', 'calendar: range {start,end} is required');
    }
    const start = parseIso(range.start, 'range.start');
    const end = parseIso(range.end, 'range.end');
    if (end < start) throw new VaultError('PARSE', 'calendar: range.end is before range.start');
    return { start, end };
  }

  function assertEvent(e: Omit<CalendarEvent, 'id'>): void {
    if (!isPlainObject(e)) throw new VaultError('PARSE', 'calendar: event body is required');
    if (typeof e.title !== 'string' || e.title.trim().length === 0) {
      throw new VaultError('PARSE', 'calendar: title is required');
    }
    const start = parseIso(e.start, 'start');
    const end = parseIso(e.end, 'end');
    if (end < start) throw new VaultError('PARSE', 'calendar: end is before start');
  }

  async function findEvent(id: string): Promise<CalendarEvent | null> {
    const list = await load();
    const bid = baseId(id);
    return list.find((e) => e.id === bid) ?? null;
  }

  // ── reminders ──────────────────────────────────────────────────────

  async function cancelReminders(eventId: string): Promise<void> {
    try {
      const scheduled = await notifications.listScheduled();
      const prefix = `${REMINDER_ID_PREFIX}${eventId}:`;
      await Promise.all(
        scheduled
          .filter((id) => id.startsWith(prefix))
          .map((id) => notifications.cancel(id).catch(() => undefined)),
      );
    } catch {
      // Notification backend unavailable — reminders are best effort.
    }
  }

  async function scheduleReminders(e: CalendarEvent): Promise<void> {
    await cancelReminders(e.id);
    if (!e.reminders.length) return;
    try {
      const granted = await notifications.requestPermission();
      if (!granted) return;
      const now = Date.now();
      const occurrences = expandEvent(e, now, now + REMINDER_HORIZON_MS);
      for (const occ of occurrences) {
        const startMs = Date.parse(occ.start);
        for (const reminder of e.reminders) {
          const at = startMs - reminder.minutesBefore * 60_000;
          if (at <= now) continue;
          const id = `${REMINDER_ID_PREFIX}${e.id}:${startMs}:${reminder.minutesBefore}`;
          await notifications
            .schedule({ id, title: e.title, body: occ.description ?? e.title, at: new Date(at).toISOString() })
            .catch(() => undefined);
        }
      }
    } catch {
      // Permission/backend failures never block event writes.
    }
  }

  // ── ICS ────────────────────────────────────────────────────────────

  function icsReminderMinutes(vevent: ICAL.Component): { minutesBefore: number }[] {
    const out: { minutesBefore: number }[] = [];
    for (const alarm of vevent.getAllSubcomponents('valarm')) {
      const trigger = alarm.getFirstPropertyValue('trigger');
      if (!trigger) continue;
      let seconds: number | null = null;
      if (trigger instanceof ICAL.Duration) {
        seconds = trigger.toSeconds();
      } else if (trigger instanceof ICAL.Time) {
        const at = trigger.toJSDate().getTime();
        const dtstart = vevent.getFirstPropertyValue('dtstart');
        if (dtstart instanceof ICAL.Time) seconds = at - dtstart.toJSDate().getTime();
      }
      if (seconds === null) continue;
      const minutes = Math.round(Math.abs(seconds) / 60);
      if (!out.some((r) => r.minutesBefore === minutes)) {
        out.push({ minutesBefore: minutes });
      }
    }
    out.sort((a, b) => a.minutesBefore - b.minutesBefore);
    return out;
  }

  return {
    async list(range) {
      const { start, end } = assertRange(range);
      const list = await load();
      const out: CalendarEvent[] = [];
      for (const e of list) out.push(...expandEvent(e, start, end));
      out.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
      return out;
    },

    async get(id) {
      if (typeof id !== 'string' || id.length === 0) {
        throw new VaultError('PARSE', 'calendar: event id is required');
      }
      const master = await findEvent(id);
      if (!master) return null;
      if (id === master.id) return master;
      const at = id.slice(master.id.length + 1);
      const occStart = Date.parse(at);
      if (Number.isNaN(occStart)) return master;
      if (!master.rrule) return master;
      const occ = expandEvent(master, occStart, occStart + 1).find((e) => e.id === id);
      return occ ?? null;
    },

    async create(input) {
      assertEvent(input);
      const list = await load();
      const event: CalendarEvent = {
        id: newId(),
        title: input.title.trim(),
        description: input.description,
        start: toIso(input.start, 'start'),
        end: toIso(input.end, 'end'),
        allDay: input.allDay === true,
        rrule: normalizeRrule(input.rrule),
        reminders: normalizeReminders(input.reminders),
        mark: normalizeMark(input.mark),
        linkedNote: input.linkedNote,
        source: normalizeSource(input.source),
      };
      list.push(event);
      await persist(list);
      changed(event.id);
      await scheduleReminders(event);
      return event;
    },

    async update(id, patch) {
      const list = await load();
      const bid = baseId(id);
      const index = list.findIndex((e) => e.id === bid);
      if (index === -1) throw new VaultError('NOT_FOUND', `calendar: event "${id}" not found`);
      const current = list[index];
      const merged: CalendarEvent = { ...current, ...patch, id: current.id };
      assertEvent(merged);
      merged.title = merged.title.trim();
      merged.start = toIso(merged.start, 'start');
      merged.end = toIso(merged.end, 'end');
      merged.reminders = normalizeReminders('reminders' in patch ? patch.reminders : current.reminders);
      merged.mark = normalizeMark('mark' in patch ? patch.mark : current.mark);
      merged.rrule = normalizeRrule('rrule' in patch ? patch.rrule : current.rrule);
      merged.source = normalizeSource(patch.source ?? current.source);
      merged.allDay = patch.allDay === undefined ? current.allDay : patch.allDay === true;
      list[index] = merged;
      await persist(list);
      changed(merged.id);
      await scheduleReminders(merged);
      return merged;
    },

    async remove(id) {
      const list = await load();
      const bid = baseId(id);
      const index = list.findIndex((e) => e.id === bid);
      if (index === -1) throw new VaultError('NOT_FOUND', `calendar: event "${id}" not found`);
      list.splice(index, 1);
      await persist(list);
      changed(bid);
      await cancelReminders(bid);
    },

    async importIcs(text) {
      if (typeof text !== 'string' || text.trim().length === 0) {
        throw new VaultError('PARSE', 'calendar: ICS payload is empty');
      }
      let root: ICAL.Component;
      try {
        root = new ICAL.Component(ICAL.parse(text));
      } catch (err) {
        throw new VaultError('PARSE', 'calendar: ICS payload could not be parsed', err);
      }
      const vevents = root.getAllSubcomponents('vevent');
      if (!vevents.length) return 0;

      const list = await load();
      let imported = 0;
      const touched: string[] = [];
      for (const vevent of vevents) {
        let parsed: CalendarEvent;
        try {
          const ev = new ICAL.Event(vevent);
          const startMs = ev.startDate.toJSDate().getTime();
          let endMs = startMs + 3_600_000;
          try {
            endMs = ev.endDate.toJSDate().getTime();
          } catch {
            // DTEND/DURATION absent — default to one hour.
          }
          if (endMs <= startMs) endMs = startMs + 3_600_000;
          const rrule = vevent.getFirstPropertyValue('rrule');
          const uid = typeof ev.uid === 'string' && ev.uid.length > 0 ? ev.uid : undefined;
          const summary = vevent.getFirstPropertyValue('summary');
          const description = vevent.getFirstPropertyValue('description');
          parsed = {
            id: newId(),
            title: typeof summary === 'string' && summary.trim() ? summary.trim() : 'Untitled event',
            description: typeof description === 'string' && description.length > 0 ? description : undefined,
            start: new Date(startMs).toISOString(),
            end: new Date(endMs).toISOString(),
            allDay: ev.startDate.isDate,
            rrule: rrule instanceof ICAL.Recur ? rrule.toString() : undefined,
            reminders: icsReminderMinutes(vevent),
            mark: null,
            source: { provider: 'local', externalId: uid },
          };
        } catch (err) {
          throw new VaultError('PARSE', 'calendar: malformed VEVENT in ICS payload', err);
        }

        const existing = parsed.source.externalId
          ? list.find(
              (e) => e.source.provider === 'local' && e.source.externalId === parsed.source.externalId,
            )
          : undefined;
        if (existing) {
          Object.assign(existing, parsed, { id: existing.id });
          touched.push(existing.id);
        } else {
          list.push(parsed);
          touched.push(parsed.id);
        }
        imported += 1;
      }
      await persist(list);
      for (const id of touched) changed(id);
      for (const e of list) await scheduleReminders(e);
      return imported;
    },

    async exportIcs(range) {
      const { start, end } = assertRange(range);
      const list = await load();
      const cal = new ICAL.Component(['vcalendar', [], []]);
      cal.updatePropertyWithValue('prodid', '-//vaultnote//calendar//EN');
      cal.updatePropertyWithValue('version', '2.0');
      cal.updatePropertyWithValue('calscale', 'GREGORIAN');

      for (const e of list) {
        if (!expandEvent(e, start, end).length) continue;
        const comp = new ICAL.Component('vevent');
        comp.updatePropertyWithValue('uid', e.id);
        comp.updatePropertyWithValue('summary', e.title);
        if (e.description) comp.updatePropertyWithValue('description', e.description);
        const dtstart = ICAL.Time.fromJSDate(new Date(e.start), true);
        const dtend = ICAL.Time.fromJSDate(new Date(e.end), true);
        if (e.allDay) {
          dtstart.isDate = true;
          dtend.isDate = true;
        }
        comp.updatePropertyWithValue('dtstart', dtstart);
        comp.updatePropertyWithValue('dtend', dtend);
        comp.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
        if (e.rrule) comp.updatePropertyWithValue('rrule', ICAL.Recur.fromString(e.rrule));
        for (const reminder of e.reminders) {
          const alarm = new ICAL.Component('valarm');
          alarm.updatePropertyWithValue('action', 'DISPLAY');
          alarm.updatePropertyWithValue('description', e.title);
          alarm.updatePropertyWithValue('trigger', ICAL.Duration.fromSeconds(-reminder.minutesBefore * 60));
          comp.addSubcomponent(alarm);
        }
        cal.addSubcomponent(comp);
      }
      return cal.toString();
    },

    providers() {
      return PROVIDERS.map((p) => ({ ...p }));
    },

    async connect(providerId) {
      if (providerId === 'local') return;
      if (!PROVIDERS.some((p) => p.id === providerId)) {
        throw new VaultError('NOT_FOUND', `calendar: unknown provider "${providerId}"`);
      }
      throw new VaultError(
        'NOT_IMPLEMENTED',
        `calendar: ${providerId} sync is not implemented in v1 (use ICS import/export)`,
      );
    },

    async disconnect(providerId) {
      if (providerId === 'local') return;
      if (!PROVIDERS.some((p) => p.id === providerId)) {
        throw new VaultError('NOT_FOUND', `calendar: unknown provider "${providerId}"`);
      }
      throw new VaultError('NOT_IMPLEMENTED', `calendar: ${providerId} sync is not implemented in v1`);
    },
  };
}
