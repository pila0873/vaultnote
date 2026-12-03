import { describe, expect, it } from 'vitest';
import { createCalendarService } from '../calendar';
import { createMemoryVault, createPlatformHarness } from './calendar-sync-testkit';
import { createFakeEventBus } from './sync-github-mock';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function future(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

function baseEvent(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Dentist',
    start: future(DAY),
    end: future(DAY + HOUR),
    reminders: [] as { minutesBefore: number }[],
    source: { provider: 'local' },
    ...overrides,
  };
}

describe('CalendarService — local store', () => {
  it('creates, persists across instances, marks and removes', async () => {
    const { platform, notifications } = createPlatformHarness();
    const vault = createMemoryVault();
    const cal = createCalendarService(platform, vault);

    const created = await cal.create({
      ...baseEvent({ title: '  Dentist  ', reminders: [{ minutesBefore: 30 }] }),
    });

    expect(created.id).toMatch(/^evt_/);
    expect(created.title).toBe('Dentist');
    expect(created.source).toEqual({ provider: 'local' });
    expect(created.mark).toBeNull();

    // Reminder scheduled 30 minutes before start, future-dated only.
    const expectedAt = new Date(Date.parse(created.start) - 30 * MINUTE).toISOString();
    const scheduled = [...notifications.scheduled.values()];
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].id.startsWith(`cal:${created.id}:`)).toBe(true);
    expect(scheduled[0].at).toBe(expectedAt);

    const marked = await cal.update(created.id, { mark: 'done' });
    expect(marked.mark).toBe('done');

    // Fresh instance reads the same JSON file through storage.
    const reopened = createCalendarService(platform, vault);
    const got = await reopened.get(created.id);
    expect(got?.title).toBe('Dentist');
    expect(got?.mark).toBe('done');

    await expect(reopened.get('evt_missing')).resolves.toBeNull();
    await reopened.remove(created.id);
    await expect(reopened.get(created.id)).resolves.toBeNull();
    // Removing the master cancels its reminders.
    expect(notifications.scheduled.size).toBe(0);
  });

  it('lists a range and filters non-overlapping events', async () => {
    const { platform } = createPlatformHarness();
    const cal = createCalendarService(platform, createMemoryVault());

    const inside = await cal.create(baseEvent({ start: future(DAY), end: future(DAY + HOUR) }));
    await cal.create(baseEvent({ start: future(10 * DAY), end: future(10 * DAY + HOUR) }));

    const list = await cal.list({ start: future(0), end: future(2 * DAY) });
    expect(list.map((e) => e.id)).toEqual([inside.id]);
  });

  it('expands RRULE occurrences with stable per-occurrence ids', async () => {
    const { platform } = createPlatformHarness();
    const cal = createCalendarService(platform, createMemoryVault());

    const master = await cal.create({
      title: 'Weekly review',
      start: '2026-01-05T09:00:00.000Z',
      end: '2026-01-05T10:00:00.000Z',
      rrule: 'FREQ=WEEKLY;COUNT=4',
      reminders: [],
      source: { provider: 'local' },
    });

    const list = await cal.list({
      start: '2026-01-01T00:00:00.000Z',
      end: '2026-02-01T00:00:00.000Z',
    });

    expect(list).toHaveLength(4);
    expect(new Set(list.map((e) => e.id)).size).toBe(4);
    expect(list[0].id.startsWith(`${master.id}@`)).toBe(true);
    expect(list.map((e) => e.start)).toEqual([
      '2026-01-05T09:00:00.000Z',
      '2026-01-12T09:00:00.000Z',
      '2026-01-19T09:00:00.000Z',
      '2026-01-26T09:00:00.000Z',
    ]);

    const occurrence = await cal.get(list[2].id);
    expect(occurrence?.start).toBe('2026-01-19T09:00:00.000Z');
    expect(occurrence?.title).toBe('Weekly review');

    // Mark applies to the master series.
    await cal.update(list[0].id, { mark: 'note' });
    const after = await cal.list({ start: '2026-01-01T00:00:00.000Z', end: '2026-02-01T00:00:00.000Z' });
    expect(after.every((e) => e.mark === 'note')).toBe(true);

    // Patch semantics: explicit null clears the mark, explicit undefined rrule drops recurrence.
    const cleared = await cal.update(master.id, { mark: null, rrule: undefined });
    expect(cleared.mark).toBeNull();
    expect(cleared.rrule).toBeUndefined();
    const single = await cal.list({ start: '2026-01-01T00:00:00.000Z', end: '2026-02-01T00:00:00.000Z' });
    expect(single).toHaveLength(1);
    expect(single[0].id).toBe(master.id);
  });

  it('rejects malformed input with PARSE and missing ids with NOT_FOUND', async () => {
    const { platform } = createPlatformHarness();
    const cal = createCalendarService(platform, createMemoryVault());

    await expect(
      cal.create(baseEvent({ title: '', start: future(0), end: future(HOUR) })),
    ).rejects.toMatchObject({ code: 'PARSE' });

    await expect(
      cal.create(baseEvent({ start: future(2 * HOUR), end: future(HOUR) })),
    ).rejects.toMatchObject({ code: 'PARSE' });

    await expect(
      cal.create(baseEvent({ start: 'not-a-date', end: future(HOUR) })),
    ).rejects.toMatchObject({ code: 'PARSE' });

    await expect(
      cal.create(baseEvent({ rrule: 42 as unknown as string })),
    ).rejects.toMatchObject({ code: 'PARSE' });

    await expect(cal.update('evt_missing', { title: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(cal.remove('evt_missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(cal.list({ start: future(HOUR), end: future(0) })).rejects.toMatchObject({ code: 'PARSE' });
  });

  it('emits calendar:changed on the bus when a wired bus is passed', async () => {
    const { platform } = createPlatformHarness();
    const bus = createFakeEventBus();
    const cal = createCalendarService(platform, createMemoryVault(), bus);

    const created = await cal.create(baseEvent({ start: future(DAY), end: future(DAY + HOUR) }));
    await cal.update(created.id, { title: 'Renamed' });
    await cal.remove(created.id);

    const changed = bus.emitted.filter((e) => e.event === 'calendar:changed');
    expect(changed).toHaveLength(3);
    expect(changed.every((e) => (e.payload as { id: string }).id === created.id)).toBe(true);
  });

  it('declares providers and throws NOT_IMPLEMENTED for Google / CalDAV', async () => {    const { platform } = createPlatformHarness();
    const cal = createCalendarService(platform, createMemoryVault());

    const providers = cal.providers();
    expect(providers.map((p) => p.id)).toEqual(['local', 'google', 'caldav']);
    expect(providers[0]).toMatchObject({ connected: true, kind: 'local' });
    expect(providers[1]).toMatchObject({ connected: false, kind: 'google' });

    await expect(cal.connect('local')).resolves.toBeUndefined();
    await expect(cal.connect('google')).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
    await expect(cal.connect('caldav')).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
    await expect(cal.connect('unknown')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
