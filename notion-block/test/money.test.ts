import { describe, expect, it } from 'vitest';
import { cutoff, cutoffOf, dayOff, nextKey, payday, previousKey } from '../blocks/money/src/paydays';
import { add, money, movedIn, often, owed, payOf, perDay, revise, share, typed, type Line, type Shared, type Spent } from '../blocks/money/src/sums';

describe('paydays', () => {
  /** Made by hand from a calendar. Every payday that isn't here is on the 10th or the 25th itself. */
  const EARLIER: Record<string, string> = {
    '2026-01-10': '2026-01-09', '2026-01-25': '2026-01-23', '2026-04-25': '2026-04-24', '2026-05-10': '2026-05-08', '2026-07-25': '2026-07-24', '2026-10-10': '2026-10-09', '2026-10-25': '2026-10-23', '2026-12-25': '2026-12-23',
    '2027-01-10': '2027-01-08', '2027-03-25': '2027-03-24', '2027-04-10': '2027-04-08', '2027-04-25': '2027-04-23', '2027-07-10': '2027-07-09', '2027-07-25': '2027-07-23', '2027-09-25': '2027-09-24', '2027-10-10': '2027-10-08', '2027-12-25': '2027-12-23',
    '2028-03-25': '2028-03-24', '2028-06-10': '2028-06-09', '2028-06-25': '2028-06-23', '2028-09-10': '2028-09-08', '2028-11-25': '2028-11-24', '2028-12-10': '2028-12-07', '2028-12-25': '2028-12-22',
  };
  const keys = (from: string, count: number) => Array.from({ length: count - 1 }).reduce<string[]>((all) => [...all, nextKey(all.at(-1)!)], [from]);
  it('come earlier on weekends and holidays, for three years', () => {
    const all = keys('2026-01-10', 72);
    expect(all.at(-1)).toBe('2028-12-25');
    expect(Object.fromEntries(all.filter((key) => payday(key) !== key).map((key) => [key, payday(key)]))).toEqual(EARLIER);
  });
  it('go back and forth in the same steps', () => {
    for (const key of keys('2026-11-10', 30)) expect(previousKey(nextKey(key))).toBe(key);
  });
  it('a cutoff starts on payday and ends the day before the next', () => {
    expect(cutoff('2027-01-10')).toEqual({ key: '2027-01-10', which: '10th', from: '2027-01-08', to: '2027-01-24' });
    expect(['2027-01-07', '2027-01-08', '2027-01-24', '2027-01-25', '2027-02-09', '2026-12-31'].map((day) => cutoffOf(day).key)).toEqual(['2026-12-25', '2027-01-10', '2027-01-10', '2027-01-25', '2027-01-25', '2026-12-25']);
  });
  it('every day is in exactly one', () => {
    for (let c = cutoffOf('2026-01-01'), i = 0; i < 72; i++) {
      const next = cutoff(nextKey(c.key));
      expect(cutoffOf(c.from)).toEqual(c);
      expect(cutoffOf(c.to)).toEqual(c);
      expect(next.from > c.to).toBe(true);
      c = next;
    }
  });
  it('can be changed by hand, and the cutoff before it ends earlier', () => {
    const moved = { '2027-03-10': '2027-03-09' };
    expect([cutoffOf('2027-03-08', moved), cutoffOf('2027-03-09', moved)].map((c) => [c.key, c.from, c.to])).toEqual([['2027-02-25', '2027-02-25', '2027-03-08'], ['2027-03-10', '2027-03-09', '2027-03-23']]);
  });
  it('knows the days off that move', () => {
    expect(['2027-03-25', '2027-03-26', '2028-04-13', '2026-04-02', '2027-08-30', '2026-08-31'].map(dayOff)).toEqual([true, true, true, true, true, true]);
    expect(['2027-03-24', '2027-02-25', '2027-08-24'].map(dayOff)).toEqual([false, false, false]);
  });
});

const line = (kind: Line['kind'], name: string, pesos: number, values: Partial<Line> = {}): Line => ({ id: name, name, kind, amount: pesos * 100, cutoff: 'Both', from: '', until: '', day: '', made: '2027-01-02T02:00:00Z', ...values });
const spent = (name: string, pesos: number, values: Partial<Spent> = {}): Spent => ({ id: name, name, amount: Math.round(pesos * 100), day: '2027-01-12', category: 'Food', bill: '', made: '2027-01-12T02:00:00Z', ...values });
const both = (me: number, other: number, values: Partial<Shared> = {}): Shared => ({ id: `${me}/${other}`, name: 'Dinner', me, other, split: true, settled: false, day: '2027-01-12', category: 'Dates', made: '2027-01-12T02:00:00Z', ...values });
const mirror = (s: Shared): Shared => ({ ...s, me: s.other, other: s.me });
const JAN = cutoff('2027-01-10');

describe('splits and treats', () => {
  it('count half each, and the odd centavo stays with whoever paid', () => {
    expect(share(both(90001, 0))).toBe(45001);
    expect(share(both(0, 90001))).toBe(45000);
    expect(share(both(60000, 30000))).toBe(45000);
  });
  it('a treat counts for whoever paid, and nobody owes anything', () => {
    const mine = both(50000, 0, { split: false });
    expect([share(mine), share(mirror(mine)), owed([mine]), owed([mirror(mine)])]).toEqual([50000, 0, 0, 0]);
  });
  it('both sides always agree, to the centavo', () => {
    let n = 7;
    const random = (most: number) => (n = (n * 1103515245 + 12345) & 0x7fffffff) % most;
    for (let i = 0; i < 500; i++) {
      const all = Array.from({ length: 5 }, () => both(random(2) ? random(300000) : 0, random(200000), { split: random(4) > 0, settled: random(3) === 0 }));
      expect(owed(all) + owed(all.map(mirror))).toBe(0);
      for (const s of all) expect(share(s) + share(mirror(s))).toBe(s.me + s.other);
    }
  });
  it('nothing is owed once it is settled', () => expect(owed([both(90000, 0), both(20000, 0, { settled: true })])).toBe(45000));
});

describe('what is left', () => {
  const plan = [line('Pay', 'Pay', 20000, { cutoff: '10th' }), line('Pay', 'Pay 25', 18000, { cutoff: '25th' }), line('Bill', 'Phone', 999, { cutoff: '10th' }), line('Bill', 'Rent', 7000, { cutoff: '25th' }), line('Saving', 'Savings', 3000), line('Limit', 'Food', 4000)];
  it('is the pay without bills, savings and spending', () => {
    const s = add(JAN, plan, [spent('Lunch', 180.5), spent('Old', 500, { day: '2027-01-07' }), spent('Later', 500, { day: '2027-01-25' })], [both(90000, 0), both(0, 60000), both(0, 50000, { split: false })]);
    expect([s.pay, s.free, s.spent, s.left]).toEqual([2000000, 1600100, 18050 + 45000 + 30000, 1600100 - 93050]);
    expect(s.bills.map((b) => b.line.name)).toEqual(['Phone']);
    expect(s.categories).toEqual([['Dates', 75000], ['Food', 18050]]);
    expect(s.limits.map((l) => [l.line.name, l.used])).toEqual([['Food', 18050]]);
  });
  it('a paid bill counts once, at what it really cost', () => {
    const s = add(JAN, plan, [spent('Phone', 1100, { bill: 'Phone', category: 'Bills' }), spent('Savings', 3000, { bill: 'Savings' })], []);
    expect([s.left, s.spent]).toEqual([2000000 - 110000 - 300000, 0]);
    expect(s.bills[0]!.paid?.amount).toBe(110000);
    // Paid twice by mistake, or for a bill that is gone: then it's spending like any other.
    expect(add(JAN, plan, [spent('a', 999, { bill: 'Phone' }), spent('b', 999, { bill: 'Phone' }), spent('c', 50, { bill: 'gone', category: '' })], []).categories).toEqual([['Food', 99900], ['Other', 5000]]);
  });
  it('can go below zero, and is unknown without a pay', () => {
    expect(add(JAN, [line('Pay', 'Pay', 100)], [spent('Shoes', 300)], []).left).toBe(-20000);
    expect(add(JAN, [line('Bill', 'Phone', 999)], [spent('Shoes', 300)], [])).toMatchObject({ pay: null, left: null, spent: 30000 });
  });
  it('a day gets whole pesos, and never a promise too much', () => {
    expect(perDay(624000, 13)).toBe(48000);
    expect(perDay(100, 3)).toBe(0);
    expect(perDay(-500, 3)).toBe(0);
  });
  it('a bonus counts for its own cutoff only', () => {
    const more = [...plan, line('Pay', 'Bonus', 30000, { cutoff: '10th', from: '2027-01-10', until: '2027-01-10' })];
    expect(['2027-01-10', '2027-02-10', '2027-01-25'].map((key) => payOf(more, key)!.amount)).toEqual([3000000, 2000000, 1800000]);
  });
  it('reads the paydays that were moved', () => expect(movedIn([...plan, line('Payday', '', 0, { from: '2027-03-10', until: '2027-03-10', day: '2027-03-09' })])).toEqual({ '2027-03-10': '2027-03-09' }));
});

describe('changing the plan', () => {
  const old = line('Bill', 'Phone', 999);
  it('never changes a cutoff that is over', () => {
    const { change, add: made } = revise(old, '2027-03-10', '2027-02-25', '2026-12-25', { amount: 120000 });
    const now = [{ ...old, ...change }, { ...made!, id: 'new', made: '' }];
    expect(['2027-02-25', '2027-03-10', '2027-03-25'].map((key) => add(cutoff(key), now, [], []).bills.map((b) => b.line.amount))).toEqual([[99900], [120000], [120000]]);
    expect(revise(old, '2027-03-10', '2027-02-25', '2026-12-25')).toEqual({ change: { until: '2027-02-25' } });
  });
  it('goes by the cutoff it starts in, when it says so', () => {
    expect(revise({ ...old, from: '2027-02-10' }, '2027-03-10', '2027-02-25', '2027-03-10', { amount: 5 })).toMatchObject({ change: { until: '2027-02-25' }, add: { amount: 5, from: '2027-03-10' } });
    expect(revise({ ...old, from: '2027-03-10' }, '2027-03-10', '2027-02-25', '2027-02-10', { amount: 5 })).toEqual({ change: { amount: 5 } });
  });
  it('changes in place what was made just now, and a name everywhere', () => {
    expect(revise(old, '2026-12-25', '2026-12-10', '2026-12-25', { amount: 5 })).toEqual({ change: { amount: 5 } });
    expect(revise(old, '2026-12-25', '2026-12-10', '2026-12-25')).toEqual({ remove: true });
    expect(revise(old, '2027-03-10', '2027-02-25', '2026-12-25', { name: 'Mobile', amount: 99900 })).toEqual({ change: { name: 'Mobile', amount: 99900 } });
  });
});

describe('words', () => {
  it('writes money', () => expect([0, 18000, 18050, 1234567, -32000].map((n) => money(n))).toEqual(['₱0', '₱180', '₱180.50', '₱12,345.67', '−₱320']));
  it('reads money', () => {
    expect(['180', '1,250.50', '₱ 90', '.5', '12.'].map(typed)).toEqual([18000, 125050, 9000, 50, 1200]);
    expect(['', 'abc', '1.234', '-5', '1e3', '.'].map(typed).every(Number.isNaN)).toBe(true);
  });
  it('remembers what you buy often, at the last price', () => {
    const all = [spent('Lunch', 150, { day: '2027-01-09' }), spent('lunch', 180), spent('Shoes', 900), spent('Grab', 200, { category: 'Transport' }), spent('Grab', 220, { category: 'Transport', day: '2027-01-13' }), spent('Grab', 90, { category: 'Transport', day: '2027-01-08' }), spent('Phone', 999, { bill: 'Phone' }), spent('Phone', 999, { bill: 'Phone' })];
    expect(often(all).map((s) => [s.name, s.amount])).toEqual([['Grab', 22000], ['lunch', 18000]]);
  });
});
