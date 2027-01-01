/** An introduction to the two apps, to read together. It uses the app's own pieces and saves nothing. */
import { today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { comingUp, monthsBetween, togetherFor, years } from './months';

export type People = { names?: [string, string]; since?: string };
type Content = Parameters<typeof h>[2][];

const part = (heading: string, ...content: Content) => h('section', { class: 'part' }, h('h2', null, heading), ...content);
const say = (text: string) => h('p', { class: 'lead' }, text);
/** Where to tap: the app's three tabs, with one of them open. */
const tabs = (on: string) =>
  h('div', { class: 'tabs', role: 'img', 'aria-label': `The ${on} tab` }, ['Today', 'Review', 'Goals'].map((name) => h('span', { class: name === on && 'here' }, name)));
const list = (...items: [string, string][]) => h('ul', { class: 'tips' }, items.map(([name, text]) => h('li', null, h('h3', null, name), h('p', { class: 'soft' }, text))));

/* ---------- The cover ---------- */
/** One dot for each month together, half in each person's colour. A row is a year, and the ring is the month to come. */
function monthDots(months: number) {
  return h(
    'div',
    { class: 'months', role: 'img', 'aria-label': `${months} dots, one for each month together` },
    Array.from({ length: months }, (_, i) => h('i', { style: `--i:${i}` })),
    h('i', { class: 'next', style: `--i:${months}` }),
  );
}
function cover({ names, since }: People) {
  const months = since ? monthsBetween(since, today()) : 0;
  return h(
    'header',
    { class: 'cover' },
    h('h1', null, `Our ${today().slice(0, 4)}`),
    names && h('p', { class: 'lead names' }, h('span', { class: 'first' }, names[0]), ' and ', h('span', { class: 'second' }, names[1])),
    months > 0 && monthDots(months),
    months > 0 && h('div', null, h('p', null, togetherFor(months)), comingUp(months) && h('p', { class: 'soft' }, comingUp(months))),
  );
}

/* ---------- Practice ---------- */
/** Two resolutions that work like the real ones, so the first tap isn't on the real thing. */
function practice() {
  const el = h('div', { class: 'try' });
  let workedOut = false;
  let books = 5;
  const draw = (focus?: string) => {
    const change = (run: () => void, next: string) => () => {
      run();
      draw(next);
    };
    const plus = (label: string, run: () => void, next: string) => h('button', { type: 'button', class: 'log', 'aria-label': label, onclick: change(run, next) }, icon('plus'));
    const week = ['on', '', 'on', '', workedOut ? 'on now' : 'now', '', ''];
    const touched = workedOut || books > 5;
    el.replaceChildren(
      h(
        'div',
        { class: 'rows' },
        h(
          'div',
          { class: 'row Fitness' },
          h('h3', null, 'Work out'),
          h('p', { class: 'soft' }, workedOut ? 'Week done' : '1 more day this week'),
          workedOut ? h('div', { class: 'log done', role: 'img', 'aria-label': 'Work out: done today' }, icon('tick')) : plus('Practise: log a workout', () => (workedOut = true), '.undo'),
          h('div', { class: 'pic' }, h('div', { class: 'week', role: 'img', 'aria-label': `${workedOut ? 3 : 2} of 3 days this week` }, week.map((c, i) => h('span', { class: c }, h('i', null), 'MTWTFSS'[i]!)))),
        ),
        h(
          'div',
          { class: 'row Learning' },
          h('h3', null, 'Read books'),
          h('p', { class: 'soft' }, `${books - 4} ahead`),
          books < 24 && plus('Practise: add a book', () => books++, '.Learning .log'),
          h('div', { class: 'pic' }, h('div', { class: 'line', role: 'img', 'aria-label': `${books} of 24 books` }, h('b', { style: `width:${(books / 24) * 100}%` }), h('i', { style: `left:${(4 / 24) * 100}%` })), h('p', { class: 'small soft' }, `${books} of 24 books`)),
        ),
      ),
      h(
        'div',
        { class: 'hint', role: 'status' },
        h('p', { class: 'soft' }, touched ? 'That’s all it takes.' : 'Try it. Nothing here is saved.'),
        touched && h('button', { type: 'button', class: 'quiet undo', onclick: change(() => ((workedOut = false), (books = 5)), '.Fitness .log') }, 'Undo'),
      ),
    );
    if (focus) el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  };
  draw();
  return el;
}
const legend = () =>
  h(
    'ul',
    { class: 'legend Fitness' },
    [['on', 'You did it'], ['now', 'Today'], ['', 'Nothing logged'], ['pace', 'Where you’d be if you were right on pace']].map(([c, text]) => h('li', null, h('i', { class: c }), text!)),
  );

/* ---------- The page ---------- */
export function guide(people: People) {
  const year = Number(today().slice(0, 4));
  const [one, two] = people.names ?? ['One of you', 'The other'];
  const months = people.since ? monthsBetween(people.since, today()) : 0;
  const wishes: [string, string, boolean][] = [
    [months ? `Celebrate ${years(Math.floor(months / 12) + 1).toLowerCase()}` : 'Plan a surprise', people.since ? new Date(`${people.since}T00:00`).toLocaleDateString('en', { month: 'long' }) : '', false],
    ['A weekend away', 'April', false],
    ['Cook something new', '', true],
  ];
  return [
    cover(people),
    part(
      'Two apps and one list',
      say('You each have an app for your own resolutions. The Together list is in both, so you can add to it from either phone.'),
      h('div', { class: 'map', role: 'img', 'aria-label': `${one}’s app and ${two}’s app, both joined to the Together list` }, [one, two].map((name, i) => h('div', { class: `phone ${i ? 'second' : 'first'}` }, h('b', null, name), h('i', null), h('i', null), h('i', null))), h('div', { class: 'shared' }, 'Together')),
    ),
    part(
      'First, plan the year',
      h(
        'ol',
        null,
        [
          [`Open Our ${year} on both phones`, 'Then each tap your own name.'],
          ['Answer one question at a time', 'It saves as you go. Skip any you like.'],
          ['Add two or three resolutions', 'Count each one as days a week, or as a total for the year.'],
          ['Add to your Together list', 'Trips, dates, anything you want to do this year.'],
          ['Tap Start the year', 'Then tell each other what you wrote.'],
        ].map(([name, text]) => h('li', null, h('div', null, h('h3', null, name!), h('p', { class: 'soft' }, text!)))),
      ),
    ),
    part(
      'Tap + when you’ve done it',
      tabs('Today'),
      practice(),
      legend(),
      list(
        ['Missed a day?', 'Tap the resolution’s name, then Log another day.'],
        ['Tapped by mistake?', 'Tap Undo. Later on, tap the resolution’s name and remove the entry.'],
        ['Falling behind?', 'You’ll see your own reason for starting, so write one when you add a resolution.'],
      ),
    ),
    part(
      'Look back on Sundays',
      tabs('Review'),
      say('Write what went well, what got in the way, and one focus for next week. Your focus stays at the top of Today:'),
      h('div', { class: 'peek', role: 'img', 'aria-label': 'The top of Today, with your focus under the day' }, h('b', null, 'Monday'), h('p', null, 'Pack the gym bag the night before')),
      list(['Want to compare weeks?', 'Tap Copy for a friend to send each other a short version. Savings show as a percentage, never an amount.']),
    ),
    part(
      'Change anything, anytime',
      tabs('Goals'),
      say('Your resolutions, the Together list and your finished plan are all here. Tap any of them to change it.'),
      h(
        'ul',
        { class: 'together', 'aria-label': 'An example of a Together list' },
        wishes.map(([name, month, done]) => h('li', { class: done && 'over' }, h('span', { class: 'check' }, h('i', null, done && icon('tick'))), h('span', { class: 'name' }, name), month && h('span', { class: 'soft' }, month))),
      ),
    ),
    part(
      'Good to know',
      list(
        ['Asked to allow access?', 'Allow it, so the app can save to your own Notion pages.'],
        ['Want a reminder?', 'The app doesn’t send any. Add a daily one in iPhone Reminders, or with a Notion automation.'],
        ['Sharing one account?', 'Then you can each open the other’s answers.'],
        ['Tidying up?', 'Keep both Resolutions pages. Your answers are saved there.'],
      ),
    ),
    h('footer', null, h('p', { class: 'lead' }, `Ready? Go back to Our ${year} and tap your name.`)),
  ];
}
/** The way home, once Notion says the page can be opened. Until then the words above say where to go. */
export function homeButton(open: () => Promise<boolean>) {
  const year = today().slice(0, 4);
  const problem = h('p', { class: 'soft', role: 'status' });
  document.querySelector('footer')!.replaceChildren(
    h('p', { class: 'lead' }, 'Ready? Go home and tap your name.'),
    h('button', { type: 'button', class: 'pill strong', onclick: async () => (problem.textContent = (await open()) ? '' : "Notion can't open it from here. Tap the back arrow at the top instead.") }, `Open Our ${year}`),
    problem,
  );
}
