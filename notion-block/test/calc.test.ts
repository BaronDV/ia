import { describe, expect, it } from 'vitest';
import { calc, goalFor, HABIT, kept, reviewWeek, show, summary, TOTAL, weekOf, weekResult, worth, type Entry, type Resolution } from '../blocks/today/src/calc';
import { add, dayOf, diff, monday } from '../blocks/today/src/dates';

process.env.TZ = 'Asia/Manila';

const base = { id: 'x', name: 'X', why: '', start: '2027-01-01', end: '2027-12-31' };
const workout: Resolution = { ...base, area: 'Fitness', type: HABIT, target: 3, unit: 'days' };
const savings: Resolution = { ...base, area: 'Money', type: TOTAL, target: 50000, unit: '₱' };
const books: Resolution = { ...base, area: 'Learning', type: TOTAL, target: 24, unit: 'books' };
const on = (...days: string[]): Entry[] => days.map((day, i) => ({ id: String(i), day, amount: null }));
const of = (amount: number | null, day = '2027-02-01'): Entry => ({ id: `${amount}${day}`, day, amount });

describe('dates', () => {
  it('starts weeks on Monday', () => {
    expect(monday('2027-03-10')).toBe('2027-03-08');
    expect(monday('2027-03-08')).toBe('2027-03-08');
    expect(monday('2027-03-14')).toBe('2027-03-08');
    expect(monday('2027-01-01')).toBe('2026-12-28');
  });
  it('steps over month and leap-day edges', () => {
    expect(add('2027-02-28', 1)).toBe('2027-03-01');
    expect(add('2028-02-28', 1)).toBe('2028-02-29');
    expect(diff('2027-12-31', '2027-01-01')).toBe(364);
  });
  it("counts a moment on the viewer's own day", () => {
    expect(dayOf('2027-03-08T17:30:00.000Z')).toBe('2027-03-09'); // 1:30am in Manila
    expect(dayOf('2027-03-08')).toBe('2027-03-08');
  });
});

describe('weekly habit', () => {
  const at = (entries: Entry[], today: string, r = workout) => calc(r, entries, today);
  it('asks for a fair share of a week that starts part-way', () => {
    expect(goalFor(workout, '2026-12-28')).toBe(1); // Friday start: 3 × 3/7
    expect(goalFor({ ...workout, start: '2026-12-29' }, '2026-12-28')).toBe(3); // Tuesday start: 3 × 6/7
    expect(goalFor(workout, '2027-01-04')).toBe(3);
  });
  it('counts days, not entries', () => {
    const c = at(on('2027-03-08', '2027-03-08', '2027-03-09'), '2027-03-10');
    expect([c.week, c.goal, c.status, c.loggedToday]).toEqual([2, 3, '1 more day this week', false]);
  });
  it('leaves out other weeks, days before the start and days to come', () => {
    expect(at(on('2027-03-07', '2027-03-15', '2027-03-11'), '2027-03-10').week).toBe(0);
    expect(at(on('2026-12-30'), '2027-01-01').week).toBe(0);
  });
  it('says so when the week is done, even past the goal', () => {
    expect(at(on('2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11'), '2027-03-11').status).toBe('Week done');
  });
  it('points to Monday once the goal is out of reach', () => {
    expect(at([], '2027-03-12').status).toBe('3 more days this week'); // Friday: three days left
    expect(at([], '2027-03-13').status).toBe('Fresh start on Monday');
    expect(at(on('2027-03-13'), '2027-03-13').status).toBe('Fresh start on Monday'); // needs 2, only Sunday left
  });
  it('knows before and after', () => {
    const c = at([], '2026-12-31');
    expect([c.status, c.open]).toEqual(['Starts Jan 1', false]);
    expect(at([], '2028-01-01').status).toBe('Finished');
    expect(at([], '2027-12-31').open).toBe(true);
  });
});

describe('yearly total', () => {
  it('reads a blank amount as one, but never as money', () => {
    expect(worth(books, of(null))).toBe(1);
    expect(worth(savings, of(null))).toBe(0);
    expect(worth(books, of(0))).toBe(0);
  });
  it('is on pace on the first day', () => {
    expect(calc(savings, [], '2027-01-01').status).toBe('On pace');
  });
  it('says how far ahead', () => {
    // 68 of 365 days passed, so 9,315 expected.
    expect(calc(savings, [of(4000), of(5000, '2027-02-15'), of(2500, '2027-03-01')], '2027-03-10').status).toBe('₱2,184 ahead');
  });
  it('allows a week of slack, then says what gets you back', () => {
    // A week is 0.46 books. 4.41 are expected by Mar 9 and 4.47 by Mar 10, so 4 is fine, then just short.
    expect(calc(books, [of(4)], '2027-03-09').status).toBe('On pace');
    expect(calc(books, [of(4)], '2027-03-10').status).toBe('Behind. 1 a week gets you there');
    expect(calc(books, [of(2)], '2027-03-10').status).toBe('Behind. 1 a week gets you there');
    expect(calc(savings, [], '2027-12-31').status).toBe('Behind. ₱50,000 a week gets you there');
  });
  it('stops at the goal and ignores entries outside the dates', () => {
    const c = calc(books, [of(30)], '2027-03-10');
    expect([c.status, c.percent]).toEqual(['Goal reached', 100]);
    expect(calc(books, [of(5, '2026-12-31'), of(5, '2027-03-11')], '2027-03-10').soFar).toBe(0);
  });
  it('adds up one week', () => {
    expect(weekOf(savings, [of(500, '2027-03-08'), of(250, '2027-03-14'), of(9, '2027-03-15')], '2027-03-08', '2027-03-20').sum).toBe(750);
  });
  it('writes amounts the way people do', () => {
    expect([show(savings, 1500), show(savings, 1500.5), show(books, 1), show(books, 2)]).toEqual(['₱1,500', '₱1,500.50', '1', '2 books']);
  });
});

describe('looking back', () => {
  it('counts only full weeks that are over', () => {
    expect(kept(workout, on('2027-01-02'), '2027-01-08')).toBe(''); // the first week was a part week
    expect(kept(workout, on('2027-01-04', '2027-01-06', '2027-01-08'), '2027-01-11')).toBe('1 of 1 full week kept');
    expect(kept(workout, on('2027-01-04', '2027-01-06', '2027-01-08', '2027-01-12'), '2027-01-18')).toBe('1 of 2 full weeks kept');
  });
  it('stops counting weeks at the end date', () => {
    expect(kept({ ...workout, end: '2027-01-17' }, [], '2027-03-10')).toBe('0 of 2 full weeks kept');
  });
  it('reviews this week from Friday, and last week before that', () => {
    expect(reviewWeek([workout], '2027-03-10')).toBe('2027-03-01'); // Wednesday
    expect(reviewWeek([workout], '2027-03-12')).toBe('2027-03-08'); // Friday
    expect(reviewWeek([workout], '2027-03-14')).toBe('2027-03-08'); // Sunday
    expect(reviewWeek([{ ...workout, start: '2027-03-08' }], '2027-03-09')).toBe('2027-03-08'); // nothing before the start
  });
  it('says what a week came to', () => {
    expect(weekResult(workout, on('2027-01-02'), '2026-12-28', '2027-01-03')).toBe('1 of 1 day');
    expect(weekResult(savings, [of(500, '2027-03-08')], '2027-03-08', '2027-03-10')).toBe('+₱500');
    expect(weekResult(savings, [], '2027-03-08', '2027-03-10')).toBe('Nothing added');
  });
  it('never gives away a savings amount', () => {
    const text = summary([savings], () => [of(11500)], '2027-03-08', '2027-03-12', ' ');
    expect(text).toBe('My week, Mar 8 to Mar 14\nX: 23% of the way');
  });
  it('knows when something has slipped', () => {
    expect(calc(books, [of(2)], '2027-03-10').slipping).toBe(true);
    expect(calc(workout, [], '2027-03-13').slipping).toBe(true);
    expect(calc(workout, [], '2027-03-10').slipping).toBe(false);
  });
});
