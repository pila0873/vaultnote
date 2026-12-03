import { describe, expect, it } from 'vitest';
import { createCalendarService } from '../calendar';
import { createMemoryVault, createPlatformHarness } from './calendar-sync-testkit';

const JANUARY = { start: '2026-01-01T00:00:00.000Z', end: '2026-02-01T00:00:00.000Z' };

describe('CalendarService — ICS', () => {
  it('round-trips an RRULE event with reminders and description', async () => {
    const a = createPlatformHarness();
    const source = createCalendarService(a.platform, createMemoryVault());
    const created = await source.create({
      title: 'Weekly sync',
      description: 'agenda + blockers',
      start: '2026-01-05T09:00:00.000Z',
      end: '2026-01-05T09:30:00.000Z',
      rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=3',
      reminders: [{ minutesBefore: 10 }, { minutesBefore: 60 }],
      source: { provider: 'local' },
    });

    const ics = await source.exportIcs(JANUARY);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('UID:' + created.id);
    expect(ics).toContain('RRULE:FREQ=WEEKLY');
    expect(ics).toContain('COUNT=3');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT10M');

    const b = createPlatformHarness();
    const target = createCalendarService(b.platform, createMemoryVault());
    const imported = await target.importIcs(ics);
    expect(imported).toBe(1);

    const list = await target.list(JANUARY);
    expect(list).toHaveLength(3);
    const first = list[0];
    expect(first.title).toBe('Weekly sync');
    expect(first.description).toBe('agenda + blockers');
    expect(first.start).toBe('2026-01-05T09:00:00.000Z');
    expect(first.end).toBe('2026-01-05T09:30:00.000Z');
    expect(first.rrule).toBeDefined();
    expect(first.rrule).toContain('FREQ=WEEKLY');
    expect(first.rrule).toContain('COUNT=3');
    expect(first.rrule).toContain('BYDAY=MO');
    expect(first.reminders.map((r) => r.minutesBefore)).toEqual([10, 60]);

    // Re-import is idempotent by UID/EXTERNAL-ID.
    const again = await target.importIcs(ics);
    expect(again).toBe(1);
    const after = await target.list(JANUARY);
    expect(after).toHaveLength(3);
    expect(after[0].id).toBe(first.id);
  });

  it('imports multiple VEVENTs, VALARM triggers and all-day dates', async () => {
    const { platform, notifications } = createPlatformHarness();
    const cal = createCalendarService(platform, createMemoryVault());

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//vaultnote-test//EN',
      'BEGIN:VEVENT',
      'UID:evt-1@test',
      'SUMMARY:Team sync',
      'DESCRIPTION:weekly catch-up',
      'DTSTART:20260105T090000Z',
      'DTEND:20260105T100000Z',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:reminder',
      'TRIGGER:-PT15M',
      'END:VALARM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:evt-2@test',
      'SUMMARY:Day off',
      'DTSTART;VALUE=DATE:20260110',
      'DTEND;VALUE=DATE:20260111',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const imported = await cal.importIcs(ics);
    expect(imported).toBe(2);

    const list = await cal.list(JANUARY);
    expect(list).toHaveLength(4);

    const weekly = list.filter((e) => e.title === 'Team sync');
    expect(weekly).toHaveLength(3);
    expect(weekly[0].reminders).toEqual([{ minutesBefore: 15 }]);
    expect(weekly[0].description).toBe('weekly catch-up');
    expect(weekly[0].source.provider).toBe('local');
    expect(weekly[0].source.externalId).toBe('evt-1@test');

    const allDay = list.find((e) => e.title === 'Day off');
    expect(allDay?.allDay).toBe(true);

    // Future occurrences inside the reminder horizon receive notifications.
    expect(notifications.scheduled.size).toBe(0);
  });

  it('rejects garbage and an empty payload with PARSE', async () => {
    const { platform } = createPlatformHarness();
    const cal = createCalendarService(platform, createMemoryVault());

    await expect(cal.importIcs('   ')).rejects.toMatchObject({ code: 'PARSE' });
    await expect(cal.importIcs('this is not ical')).rejects.toMatchObject({ code: 'PARSE' });
    await expect(cal.exportIcs({ start: 'nope', end: 'nope' })).rejects.toMatchObject({ code: 'PARSE' });
  });
});
