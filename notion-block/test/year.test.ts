import { describe, expect, it } from 'vitest';
import { ahead, checklist, countdown, measure, milestoneName, nearest, reached, ready, suggest, tripWork, whenIs, type Item } from '../blocks/year/src/plans';
import { begun, countsOf, disagree, entriesOf, guess, ideas, nextStep, progress, readCounts, thisWeek, toClose, weekSays, writeCounts, type Goal, type Logged, type Saved, type Side, type Step, type Trip, type World } from '../blocks/year/src/goals';

const goal = (name: string, values: Partial<Goal> = {}): Goal => ({ id: name, name, area: 'Fitness', type: 'Weekly habit', target: 3, unit: 'days', why: '', start: '2027-01-02', end: '2027-12-31', counts: '', ...values });
const total = (name: string, target: number, values: Partial<Goal> = {}) => goal(name, { type: 'Yearly total', target, unit: '', area: 'Other', ...values });
const money = (name: string, target: number, values: Partial<Goal> = {}) => total(name, target, { area: 'Money', unit: '₱', ...values });
const log = (goal: string, day: string, amount: number | null = null): Logged => ({ id: `${goal} ${day} ${amount}`, goal, amount, day, made: day });
const put = (name: string, pesos: number, day = '2027-01-08'): Saved => ({ id: `${name} ${day} ${pesos}`, name, amount: pesos * 100, day });
const step = (name: string, goal: string, values: Partial<Step> = {}): Step => ({ id: name, name, kind: 'Step', goal, due: '', done: false, doneOn: '', at: 0, reward: '', made: '2027-01-02', ...values });
const trip = (name: string, values: Partial<Trip> = {}): Trip => ({ id: name, name, kind: 'Trip', month: '', from: '', until: '', budget: 0, done: false, made: '', ...values });
const side = (values: Partial<Side> = {}): Side => ({ goals: [], log: [], savings: [], ...values });
const world = (values: Partial<World> = {}): World => ({ me: side(), other: side(), trips: [], steps: [], savingNames: [], today: '2027-01-13', ...values });
/** The same world from the other one's page. */
const turned = (w: World, savingNames: string[] = []): World => ({ ...w, me: w.other, other: w.me, savingNames });

describe('what counts for a goal', () => {
  it('reads and writes the same words', () => {
    for (const text of ['', 'steps', 'trips', 'saving: Emergency fund', 'joint', 'joint saving: Ours']) expect(writeCounts(readCounts(text))).toBe(text);
    expect(readCounts('joint saving: Ours')).toEqual({ from: 'saving', joint: true, name: 'Ours' });
  });
  it('guesses from the words, and a choice wins', () => {
    const from = (g: Goal, savings: string[] = []) => writeCounts(guess(g, savings));
    expect(from(goal('Gym'))).toBe('');
    expect(from(total('Travel more', 3, { unit: 'trips' }))).toBe('trips');
    expect(from(total('Get promoted', 1, { area: 'Work' }))).toBe('steps');
    expect(from(total('Read', 12, { area: 'Learning', unit: 'books' }))).toBe('');
    expect(from(money('savings', 1000), ['Savings', 'Joint savings'])).toBe('saving: Savings');
    expect(from(money('joint savings', 1000), ['Savings', 'Ours together'])).toBe('joint saving: Ours together');
    expect(from(money('Joint Savings', 1000))).toBe('joint');
    expect(countsOf(total('Travel more', 3, { counts: 'steps' })).from).toBe('steps');
  });
});

describe('progress', () => {
  it('a habit counts days, and a book counts one', () => {
    const w = world({ me: side({ log: [log('Gym', '2027-01-11'), log('Gym', '2027-01-11', 1), log('Gym', '2027-01-13'), log('Gym', '2027-01-08'), log('Read', '2027-01-12'), log('Read', '2027-01-05', 2)] }) });
    expect(progress(goal('Gym'), w)).toMatchObject({ says: '2 of 3 days this week', week: 2, doneToday: true, behind: false });
    expect(progress(total('Read', 12, { area: 'Learning', unit: 'books' }), w)).toMatchObject({ says: '3 of 12 books', soFar: 3, share: 0.25 });
  });
  it('savings come from the expenses app, and what was logged by hand', () => {
    const g = money('Rainy days', 10000, { counts: 'saving: Emergency fund' });
    const w = world({ me: side({ savings: [put('Emergency fund', 1500.5), put('emergency fund ', 1000, '2027-01-09'), put('Travel', 900), put('Emergency fund', 400, '2026-12-30')], log: [log('Rainy days', '2027-01-03', 2000)] }) });
    expect(progress(g, w)).toMatchObject({ says: '₱4,500.50 of ₱10,000', soFar: 4500.5 });
  });
  it('joint savings are one total, the same on both pages', () => {
    const mine = money('Joint', 50000, { id: 'a', counts: 'joint saving: Ours' });
    const theirs = money('our joint savings', 50000, { id: 'b', counts: 'joint saving: With you' });
    const w = world({ me: side({ goals: [mine], savings: [put('Ours', 3000), put('Mine', 500)], log: [log('a', '2027-01-05', 100)] }), other: side({ goals: [money('savings', 100), theirs], savings: [put('With you', 2000), put('Secret', 9999)], log: [log('b', '2027-01-06', 50)] }) });
    expect([progress(mine, w).soFar, progress(theirs, turned(w)).soFar]).toEqual([5150, 5150]);
    expect(disagree(w)).toBeNull();
    expect(disagree({ ...w, other: { ...w.other, goals: [{ ...theirs, target: 60000 }] } })).toMatchObject({ mine: { target: 50000 }, theirs: { target: 60000 } });
  });
  it('a trip counts once for each of them, and only when it is done', () => {
    const g = total('Travel', 3, { unit: 'trips' });
    const trips = [trip('Sea', { done: true, until: '2027-01-10' }), trip('Before', { done: true, month: '2026-11-01' }), trip('City', { month: '2027-03-01' }), trip('Dinner', { kind: 'Plan', done: true }), trip('Early', { done: true, month: '2027-03-01' })];
    expect(progress(g, world({ trips })).says).toBe('3 of 3 trips');
    expect(entriesOf(g, world({ trips })).map((e) => e.day)).toEqual(['2027-01-10', '2027-01-02', '2027-01-13']);
  });
  it('a goal you can’t count goes by its steps', () => {
    const g = total('New job', 1, { area: 'Work' });
    const steps = [step('CV', 'New job', { done: true, doneOn: '2027-01-12' }), step('Apply', 'New job', { due: '2027-01-12' }), step('Other', 'Gym'), step('First offer', 'New job', { kind: 'Milestone' })];
    expect(progress(g, world({ steps }))).toMatchObject({ says: '1 of 2 steps', share: 0.5, behind: true });
    expect(progress(g, world())).toMatchObject({ says: 'No steps yet', share: 0 });
    expect([weekSays(g, world({ steps }), '2027-01-11'), weekSays(g, world({ steps }), '2027-01-04')]).toEqual(['1 step done', 'No steps done']);
  });
});

describe('this week', () => {
  const goals = [goal('Gym'), total('Read', 12), total('Job', 1), total('Over', 1, { end: '2027-01-01' })];
  const steps = [step('later', 'Gym', { due: '2027-01-20' }), step('bag', 'Gym', { due: '2027-01-14' }), step('far', 'Read', { due: '2027-02-01' }), step('old', 'Job', { due: '2027-01-02', done: true }), step('x', 'Over')];
  it('shows one step for each goal, when it is due by Sunday', () => {
    expect(nextStep(steps, 'Gym')!.name).toBe('bag');
    expect(thisWeek(goals, steps, '2027-01-13').map((one) => one.step.name)).toEqual(['bag']);
    expect(thisWeek(goals, steps, '2027-02-01').map((one) => one.step.name)).toEqual(['bag', 'far']);
    expect(thisWeek(goals, steps, '2027-01-31').map((one) => one.step.name)).toEqual(['bag', 'far']);
    // A goal that never had a step waits, and so does one that is over.
    expect(begun([...goals, goal('Waits')], steps, '2027-01-13').map((g) => g.name)).toEqual(['Gym', 'Read', 'Job']);
  });
  it('the check-in is on Sunday, or Monday when it was missed', () => {
    const open = () => false;
    expect(['2027-01-16', '2027-01-17', '2027-01-18', '2027-01-19'].map((day) => toClose(day, open))).toEqual(['', '2027-01-11', '2027-01-11', '']);
    expect(toClose('2027-01-18', (mon) => mon === '2027-01-11')).toBe('');
  });
  it('offers ideas, and a smaller one when it is hard', () => {
    expect(ideas(goal('Gym'), [step('Pick my days for this week', 'Gym')], false)).toEqual(['Pack my bag the night before', 'Ask someone to come with me']);
    expect(ideas(goal('Gym'), [], true)[0]).toBe('Ten minutes, today');
  });
});

describe('trips', () => {
  const item = (name: string, trip: string, values: Partial<Item> = {}): Item => ({ id: name, name, trip, who: 'Both', due: '', cost: 0, done: false, made: '', ...values });
  const sea = trip('Sea', { month: '2027-03-01' });
  const city = trip('City', { from: '2027-01-20', until: '2027-01-23', month: '2027-01-01' });
  it('the soonest comes first, and ideas last', () => {
    expect(ahead([trip('Someday'), sea, city, trip('Past', { done: true }), trip('Dinner', { kind: 'Plan' })]).map((t) => t.name)).toEqual(['City', 'Sea', 'Someday']);
    expect([trip('Someday'), sea, city, { ...city, until: '' }].map(whenIs)).toEqual(['No month yet', 'March', 'Jan 20 to Jan 23', 'Jan 20']);
  });
  it('counts down to the day, or to the month', () => {
    expect(['2027-01-02', '2027-01-07', '2027-01-19', '2027-01-20', '2027-01-22', '2027-01-25'].map((day) => countdown(city, day))).toEqual(['2 weeks to go', '13 days to go', '1 day to go', 'Today', 'Right now', 'Did you go?']);
    expect(['2027-01-02', '2027-03-01', '2027-03-09'].map((day) => countdown(sea, day))).toEqual(['8 weeks to go', 'This month', '']);
    expect(countdown(trip('Someday'), '2027-01-02')).toBe('');
  });
  it('adds up what is booked and what the list costs', () => {
    expect(ready([item('Flights', 'Sea', { done: true, cost: 12000 }), item('Hotel', 'Sea', { cost: 8000.5 }), item('Pack', 'Sea'), item('x', 'City', { cost: 1 })], 'Sea')).toEqual({ done: 1, all: 3, booked: 12000, planned: 20000.5 });
  });
  it('puts the next thing of each trip on my page, when it is mine and for this week', () => {
    const items = [item('mine', 'Sea', { who: 'A', due: '2027-01-17' }), item('theirs', 'Sea', { who: 'B', due: '2027-01-14' }), item('ours', 'Sea', { due: '2027-01-12' }), item('later', 'Sea', { due: '2027-01-18' }), item('done', 'Sea', { due: '2027-01-12', done: true }), item('no day', 'Sea'), item('gone', 'Past', { due: '2027-01-12' }), item('tent', 'City', { who: 'A', due: '2027-01-15' })];
    expect(tripWork(items, [sea, city, trip('Past', { done: true })], 'A', '2027-01-13').map(({ item: i }) => i.name)).toEqual(['ours', 'tent']);
  });
  it('a checklist knows its days, and starts now when it is late', () => {
    const list = checklist('Abroad', sea, '2027-01-02');
    expect(list.slice(0, 5).map((i) => i.due)).toEqual(['2027-01-03', '2027-01-04', '2027-01-04', '2027-01-04', '2027-01-10']);
    expect(checklist('Abroad', sea, '2027-02-10').slice(0, 7).map((i) => i.due)).toEqual([...Array(6).fill('2027-02-14'), '2027-02-14']);
    expect(checklist('A hike', trip('Someday'), '2027-01-02').every((i) => i.due === '')).toBe(true);
  });
});

describe('milestones', () => {
  const gym = goal('Gym');
  const read = total('Read', 12, { area: 'Learning', unit: 'books' });
  const save = money('Save', 30000);
  const job = total('Job', 1, { area: 'Work' });
  const mark = (goal: string, at: number, values: Partial<Step> = {}) => step(`${goal} ${at}`, goal, { kind: 'Milestone', at, reward: 'Shoes', ...values });
  const days = Array.from({ length: 10 }, (_, i) => log('Gym', `2027-01-${String(i + 3).padStart(2, '0')}`));
  const w = world({ me: side({ log: [...days, log('Gym', '2027-01-03', 1), log('Read', '2027-01-04', 2), log('Save', '2027-01-05', 7500)] }), steps: [step('CV', 'Job', { done: true })] });
  it('count days, totals or steps', () => {
    expect([gym, read, save, job].map((g) => measure(g, w))).toEqual([10, 2, 7500, 1]);
    expect([milestoneName(gym, 10), milestoneName(read, 6), milestoneName(save, 15000), milestoneName(job, 3), milestoneName(total('Travel', 3, { unit: 'trips' }), 1)]).toEqual(['10 days', '6 books', '₱15,000', '3 steps', '1 trip']);
  });
  it('suggests what is still ahead', () => {
    expect([gym, read, save, job].map((g) => suggest(g, w))).toEqual([[25, 50, 100], [3, 6, 12], [15000, 30000], [3, 5, 10]]);
    expect(suggest(read, { ...w, steps: [mark('Read', 6)] })).toEqual([3, 12]);
  });
  it('knows the ones you reached, once, and the closest one', () => {
    const steps = [mark('Gym', 10), mark('Gym', 25), mark('Read', 3), mark('Save', 30000), mark('Read', 1, { done: true })];
    const all = [gym, read, save];
    expect(reached(all, { ...w, steps }).map((m) => m.mark.name)).toEqual(['Gym 10']);
    expect(nearest(all, { ...w, steps })!.mark.name).toBe('Read 3');
    expect(reached(all, { ...w, steps: steps.map((s) => ({ ...s, done: true })) })).toEqual([]);
  });
});
