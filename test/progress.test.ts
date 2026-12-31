import { describe, expect, it } from 'vitest';
import { daysBetween, defaultPeriod, isDate, localNow, weekday, weekStart } from '../src/shared/dates';
import { formatAmount, minutesPast, pastWeeks, reviewWeek, status, totalResult, wantsReminder, weekResult } from '../src/shared/progress';
import type { Resolution } from '../src/shared/types';

const base: Resolution = {
  id: 'r', title: 'Gym', category: 'fitness', kind: 'weekly', target: 3, unit: '', step: 1,
  startDate: '2027-01-01', endDate: '2027-12-31', why: '', shared: false, shareAmounts: false,
  reminderTime: '18:00', reminderDays: 127, archived: false,
};
const savings: Resolution = { ...base, id: 's', title: 'Save', category: 'money', kind: 'total', target: 3650, unit: '$', step: 10 };
const log = (id: string, ...dates: string[]) => dates.map((date) => ({ id: date, resolutionId: id, date, amount: 1, note: '' }));
const paid = (date: string, amount: number) => ({ id: date, resolutionId: 's', date, amount, note: '' });

describe('dates', () => {
  it('starts weeks on Monday, across a year boundary', () => {
    expect(weekday('2027-01-01')).toBe(4); // a Friday
    expect(weekStart('2027-01-01')).toBe('2026-12-28');
    expect(weekStart('2027-01-03')).toBe('2026-12-28');
    expect(weekStart('2027-01-04')).toBe('2027-01-04');
  });
  it('counts days correctly over clock changes', () => {
    expect(daysBetween('2027-03-13', '2027-03-15')).toBe(2);
    expect(daysBetween('2027-01-01', '2027-12-31')).toBe(364);
  });
  it('rejects impossible dates', () => {
    expect(isDate('2027-02-30')).toBe(false);
    expect(isDate('2027-2-3')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
  });
  it('gives the local date, not the UTC one', () => {
    const instant = Date.parse('2027-01-01T04:30:00Z');
    expect(localNow('America/New_York', instant)).toEqual({ date: '2026-12-31', minutes: 23 * 60 + 30 });
    expect(localNow('Asia/Kathmandu', instant)).toEqual({ date: '2027-01-01', minutes: 10 * 60 + 15 });
  });
  it('defaults to the coming year in December and this year in January', () => {
    expect(defaultPeriod('2026-12-31')).toEqual({ startDate: '2027-01-01', endDate: '2027-12-31' });
    expect(defaultPeriod('2027-01-09')).toEqual({ startDate: '2027-01-01', endDate: '2027-12-31' });
    expect(defaultPeriod('2027-06-15')).toEqual({ startDate: '2027-06-15', endDate: '2027-12-31' });
  });
});

describe('weekly habits', () => {
  it('counts days, so logging twice in a day counts once', () => {
    const week = weekResult(base, log('r', '2027-01-04', '2027-01-04', '2027-01-06'), '2027-01-04');
    expect(week).toMatchObject({ done: 2, target: 3, met: false });
    expect(week.days).toEqual([true, false, true, false, false, false, false]);
  });
  it('asks less of the partial first week', () => {
    expect(weekResult(base, [], '2026-12-28').target).toBe(1); // Fri to Sun
    expect(weekResult({ ...base, target: 7 }, [], '2026-12-28').target).toBe(3);
  });
  it('lists finished weeks only', () => {
    const weeks = pastWeeks(base, log('r', '2027-01-02'), '2027-01-13');
    expect(weeks.map((w) => [w.start, w.met])).toEqual([['2026-12-28', true], ['2027-01-04', false]]);
  });
  it('describes the week honestly', () => {
    const on = (today: string, ...dates: string[]) => status(base, log('r', ...dates), today);
    expect(on('2026-12-31').text).toBe('Starts tomorrow');
    expect(on('2027-01-04').text).toBe('3 more days this week');
    expect(on('2027-01-08')).toEqual({ tone: 'watch', text: 'Every day left counts: 3 to go' });
    expect(on('2027-01-10', '2027-01-04', '2027-01-05')).toEqual({ tone: 'watch', text: 'Today would finish the week' });
    expect(on('2027-01-10', '2027-01-04')).toEqual({ tone: 'behind', text: 'You can still make 2 of 3 this week' });
    expect(on('2027-01-10', '2027-01-10')).toEqual({ tone: 'quiet', text: 'Fresh start on Monday' });
    expect(on('2027-01-06', '2027-01-04', '2027-01-05', '2027-01-06').tone).toBe('done');
  });
});

describe('amounts', () => {
  const books = { category: 'learning', unit: 'books' } as const;
  it('reads naturally', () => {
    expect(formatAmount(books, 1)).toBe('1 book');
    expect(formatAmount(books, 12)).toBe('12 books');
    expect(formatAmount({ category: 'fitness', unit: 'km' }, 1)).toBe('1 km');
    expect(formatAmount({ category: 'money', unit: '$' }, 1250.5)).toBe('$1,250.50');
    expect(formatAmount({ category: 'other', unit: '' }, 3)).toBe('3');
  });
});

describe('yearly totals', () => {
  it('is not behind on day one', () => {
    expect(totalResult(savings, [], '2027-01-01').difference).toBe(0);
    expect(status(savings, [], '2027-01-01').tone).toBe('good');
  });
  it('measures against an even pace', () => {
    const total = totalResult(savings, [paid('2027-01-05', 150)], '2027-01-11'); // expected 100
    expect(total).toMatchObject({ sum: 150, difference: 50, remaining: 3500 });
    expect(status({ ...savings, target: 365 }, [paid('2027-01-05', 60)], '2027-01-11').text).toBe('$50 ahead of pace');
  });
  it('says what it takes when behind', () => {
    const result = status(savings, [], '2027-07-02');
    expect(result).toEqual({ tone: 'behind', text: '$140 a week gets you there' });
  });
  it('starts the pace from a late start date', () => {
    const late = { ...savings, startDate: '2027-07-01' };
    expect(totalResult(late, [], '2027-07-01').difference).toBe(0);
  });
  it('adds cents without drift and caps at 100%', () => {
    expect(totalResult(savings, [paid('2027-01-01', 0.1), paid('2027-01-02', 0.2)], '2027-01-03').sum).toBe(0.3);
    const over = totalResult(savings, [paid('2027-01-01', 9999)], '2027-01-03');
    expect(over).toMatchObject({ percent: 100, remaining: 0 });
  });
  it('never mentions amounts when they are hidden', () => {
    for (const amount of [1, 100, 3000]) {
      for (const today of ['2027-01-05', '2027-06-30', '2027-12-30', '2028-02-01']) {
        expect(status(savings, [paid('2027-01-02', amount)], today, false).text).not.toMatch(/\$/);
      }
    }
  });
});

describe('reminders', () => {
  const at = (date: string, time = 18 * 60) => ({ date, minutes: time });
  it('goes quiet once today is logged or the target is met', () => {
    expect(wantsReminder(base, [], at('2027-01-05'))).toBe(true);
    expect(wantsReminder(base, log('r', '2027-01-05'), at('2027-01-05'))).toBe(false);
    expect(wantsReminder(base, log('r', '2027-01-04', '2027-01-05', '2027-01-06'), at('2027-01-07'))).toBe(false);
    expect(wantsReminder(savings, [paid('2027-01-01', 3650)], at('2027-01-05'))).toBe(false);
  });
  it('respects chosen days, the date range and archiving', () => {
    const sundays = { ...base, reminderDays: 1 << 6 };
    expect(wantsReminder(sundays, [], at('2027-01-10'))).toBe(true);
    expect(wantsReminder(sundays, [], at('2027-01-09'))).toBe(false);
    expect(wantsReminder(base, [], at('2026-12-31'))).toBe(false);
    expect(wantsReminder({ ...base, archived: true }, [], at('2027-01-05'))).toBe(false);
  });
  it('catches up within the hour, including times skipped by a clock change', () => {
    expect(minutesPast('18:00', at('2027-01-05', 17 * 60 + 45))).toBeNull();
    expect(minutesPast('18:00', at('2027-01-05', 18 * 60 + 15))).toBe(15);
    expect(minutesPast('18:00', at('2027-01-05', 19 * 60 + 15))).toBeNull();
    // New York jumps from 02:00 to 03:00, so 02:30 never happens.
    const after = localNow('America/New_York', Date.parse('2027-03-14T07:00:00Z'));
    expect(after.minutes).toBe(180);
    expect(minutesPast('02:30', after)).toBe(30);
  });
});

it('reviews the ending week on Sunday and the last one otherwise', () => {
  expect(reviewWeek('2027-01-10')).toBe('2027-01-04');
  expect(reviewWeek('2027-01-11')).toBe('2027-01-04');
  expect(reviewWeek('2027-01-16')).toBe('2027-01-04');
});
