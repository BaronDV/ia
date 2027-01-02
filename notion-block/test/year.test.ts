import { describe, expect, it } from 'vitest';
import { ahead, checklist, countdown, measure, milestoneName, nearest, reached, ready, suggest, tripWork, whenIs, type Item } from '../blocks/year/src/plans';
import { categoryOf, has, lastSeen, nameOf, options, saysOf, slipped, todayIn, type Known } from '../blocks/year/src/categories';
import { moneySays, type Purse } from '../blocks/year/src/purse';
import { gymDay, history, lastWeight, liftsOn, sets, sessionOn, small, unfinished, upNext, type GymRow } from '../blocks/year/src/gym';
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

const lift = (name: string, session: string, day: string, weight = 20): GymRow => ({ id: `${name} ${day}`, name, kind: 'Lift', session, order: 0, sets: 0, reps: '', weight, day, how: '', made: day });
const went = (session: string, day: string): GymRow => ({ ...lift(`Session ${session}`, session, day, 0), kind: 'Session' });
const PLAN: GymRow[] = ['A', 'B', 'C'].flatMap((session) => ['Press', 'Row'].map((name, order) => ({ ...lift(`${name} ${session}`, session, '', 0), kind: 'Exercise', order, sets: 3, reps: '10–12' })));

describe('gym', () => {
  it('goes round the sessions in order, whatever the day', () => {
    expect(upNext(PLAN)).toBe('A');
    expect(upNext([...PLAN, went('A', '2027-01-04')])).toBe('B');
    expect(upNext([...PLAN, went('C', '2027-01-09'), went('B', '2027-01-06')])).toBe('A');
    expect(upNext([...PLAN, went('Old one', '2027-01-04')])).toBe('A');
  });
  it('rests the day after, and knows when you are halfway or done', () => {
    const rows = [...PLAN, went('A', '2027-01-04')];
    expect(['2027-01-04', '2027-01-05', '2027-01-06'].map((day) => gymDay(rows, day).says)).toEqual(['Session A done', 'Rest day, then session B', 'Session B is next']);
    expect(gymDay([...rows, lift('Press C', 'C', '2027-01-05')], '2027-01-05')).toMatchObject({ session: 'C', open: true, rest: false });
  });
  it('remembers the last weight, not today’s', () => {
    const rows = [...PLAN, lift('Press A', 'A', '2027-01-04', 20), lift('press a ', 'A', '2027-01-11', 22.5), lift('Press A', 'A', '2027-01-18', 0)];
    expect([lastWeight(rows, 'Press A', '2027-01-18'), lastWeight(rows, 'Press A', '2027-01-11'), lastWeight(rows, 'Row A', '2027-01-18')]).toEqual([22.5, 20, 0]);
    expect(history(rows, 'Press A')).toHaveLength(2);
    expect(liftsOn(rows, '2027-01-11')).toHaveLength(1);
  });
  it('asks about a session you never finished, for a week', () => {
    const rows = [...PLAN, lift('Press A', 'A', '2027-01-04')];
    expect(unfinished(rows, '2027-01-05')).toEqual({ session: 'A', day: '2027-01-04' });
    expect(unfinished(rows, '2027-01-04')).toBeNull();
    expect(unfinished(rows, '2027-01-12')).toBeNull();
    expect(unfinished([...rows, went('A', '2027-01-04')], '2027-01-05')).toBeNull();
  });
  it('starts light', () => {
    expect([0, 1, 2].map((n) => sets(PLAN[0]!, [...PLAN, ...Array.from({ length: n }, (_, i) => went('A', `2027-01-0${i + 1}`))]).sets)).toEqual([2, 2, 3]);
  });
});

describe('categories', () => {
  const gym = goal('Gym');
  const play = goal('Play', { target: 1 });
  const read = total('Read', 12, { area: 'Learning', unit: 'books' });
  const save = money('Save', 30000);
  const job = total('Job', 1, { area: 'Work' });
  const sea = trip('Sea', { month: '2027-03-01' });
  const travel = total('Travel with you', 3, { area: 'Other', unit: 'trips' });
  const all = [gym, play, read, save, job, travel];
  const item = (name: string, values: Partial<Item> = {}): Item => ({ id: name, name, trip: 'Sea', who: 'Both', due: '', cost: 0, done: false, made: '', ...values });
  const know = (values: Partial<Known> = {}, more: Partial<World> = {}): Known => ({ w: world({ me: side({ goals: all }), trips: [sea], today: '2027-01-13', ...more }), items: [], gym: PLAN, me: 'A', other: 'B', ...values });
  it('puts every goal in one place', () => {
    expect(all.map(categoryOf)).toEqual(['gym', 'gym', 'learning', 'money', 'work', 'trips']);
    expect(categoryOf(total('hiking', 1, { area: 'Other', unit: 'hiking' }))).toBe('trips');
    expect(categoryOf(total('Call home', 12, { area: 'People' }))).toBe('other');
    expect(has(know())).toEqual(['gym', 'money', 'trips', 'learning', 'work']);
    expect(has(know({}, { me: side({ goals: [] }), trips: [] }))).toEqual([]);
    expect([nameOf('learning', all), nameOf('learning', [total('Study', 1, { area: 'Learning' })])]).toEqual(['Reading', 'Learning']);
  });
  it('always has something for today, and something else', () => {
    for (const c of has(know())) expect(todayIn(c, know()).says).not.toBe('');
    const steps = [step('CV', 'Job', { due: '2027-01-15' }), step('Ask', 'Job', { due: '2027-01-14' })];
    const k = know({}, { steps });
    expect([0, 1, 2].map((turn) => todayIn('work', k, turn).says)).toEqual(['Ask', 'CV', 'Write down what I’m going for']);
    expect(todayIn('work', k, options('work', k).length).says).toBe('Ask'); // and round again
    expect(todayIn('trips', know({ items: [item('theirs', { who: 'B' }), item('Dates', { due: '2027-01-03' })] })).says).toBe('Dates');
  });
  it('is done once you did or logged something', () => {
    expect(todayIn('work', know({}, { steps: [step('CV', 'Job', { done: true, doneOn: '2027-01-13' })] }))).toMatchObject({ says: 'CV', done: true });
    const readNow = know({}, { me: side({ goals: all, log: [log('Read', '2027-01-13', 1)] }) });
    expect(todayIn('learning', readNow)).toMatchObject({ done: true });
    expect(todayIn('learning', readNow, 1).says).toBe('Choose the first one'); // one more, if you like
    expect(todayIn('gym', know({ gym: [...PLAN, went('A', '2027-01-13')] }))).toMatchObject({ says: 'Session A done', done: true });
  });
  it('without a plan, movement only ever counts up', () => {
    const quiet = (logs: Logged[]) => know({ gym: [] }, { me: side({ goals: all, log: logs }) });
    expect([quiet([]), quiet([log('Gym', '2027-01-04')]), quiet([log('Gym', '2027-01-04'), log('Gym', '2027-01-12')])].map((k) => saysOf(gym, k))).toEqual(['Any movement counts', '1 day so far', '1 day this week']);
    expect(saysOf(gym, know())).toBe('0 of 3 days this week');
    const ideas = new Set(Array.from({ length: 8 }, (_, turn) => small('2027-01-13', turn, 'B')));
    expect(ideas.size).toBe(8);
    expect(ideas.has('Go along with B')).toBe(true);
    expect(todayIn('gym', quiet([log('Gym', '2027-01-13')]))).toMatchObject({ says: 'You moved today', done: true });
  });
  it('after a while away, says what slipped', () => {
    const steps = [step('CV', 'Job', { due: '2027-01-10' }), step('Later', 'Read', { due: '2027-01-20' }), step('Bag', 'Gym', { due: '2027-01-10' })];
    const items = [item('Dates', { due: '2027-01-11' }), item('theirs', { who: 'B', due: '2027-01-11' })];
    const names = (k: Known, since: string) => slipped(k, since).map((s) => (s.kind === 'step' ? s.step.name : s.kind === 'item' ? s.item.name : `gym ${s.days}`));
    expect(names(know({ items }, { steps }), '2027-01-09')).toEqual(['gym 4', 'Bag', 'CV', 'Dates']);
    expect(names(know({ items }, { steps }), '2027-01-11')).toEqual([]); // only two days
    expect(names(know({ items }, { steps }), '')).toEqual([]); // the first visit
    expect(names(know({ items, gym: [] }, { steps }), '2027-01-09')).toEqual(['CV', 'Dates']);
    expect(lastSeen(know({ gym: [...PLAN, went('A', '2027-01-08')] }, { me: side({ goals: all, log: [log('Read', '2027-01-06', 1)] }) }))).toBe('2027-01-08');
    expect(lastSeen(know())).toBe('');
    expect(sessionOn([...PLAN, went('A', '2027-01-08')], '2027-01-08')!.session).toBe('A');
  });
});

describe('money in one line', () => {
  const purse: Purse = { planned: true, savings: [], bills: [], left: 520000, spent: 80000, from: '2027-01-08', to: '2027-01-24', next: '2027-01-25' };
  it('savings first, then bills, then what is left', () => {
    expect(moneySays({ ...purse, savings: ['Trips'], bills: ['Rent'] }, '2027-01-10')).toBe('Put away your savings');
    expect(moneySays({ ...purse, savings: ['Trips'], bills: ['Rent'] }, '2027-01-12')).toBe('Pay Rent');
    expect(moneySays({ ...purse, bills: ['Rent', 'Phone'] }, '2027-01-12')).toBe('2 bills to pay');
    expect(moneySays(purse, '2027-01-12')).toBe('₱5,200 left until Jan 25');
    expect(moneySays({ ...purse, left: -30050 }, '2027-01-12')).toBe('₱300.50 over, until Jan 25');
  });
  it('works without a plan, and without pay', () => {
    expect(moneySays({ ...purse, planned: false, left: null }, '2027-01-12')).toBe('Plan your first cutoff');
    expect(moneySays({ ...purse, left: null }, '2027-01-12')).toBe('₱800 spent so far');
  });
});
