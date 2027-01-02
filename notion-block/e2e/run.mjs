/**
 * Drives the block in a phone-sized browser, inside Notion's own test shell with sample data.
 * Needs Playwright and Chromium. Screenshots go to e2e/output.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { HEIC, PHOTOS } from './photos.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const axeSource = `${readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')};0`;
const here = new URL('.', import.meta.url).pathname;
mkdirSync(`${here}output`, { recursive: true });

const shells = [];
async function startShell(...options) {
  const env = typeof options.at(-1) === 'object' ? options.pop() : {};
  const shell = spawn('npx', ['custom-blocks-dev-shell', '--json', ...options], { cwd: `${here}..`, detached: true, env: { ...process.env, ...env } });
  shells.push(shell);
  let out = '';
  let err = '';
  shell.stderr.on('data', (d) => (err += d));
  return new Promise((resolve, reject) => {
    shell.stdout.on('data', (d) => ((out += d), out.includes('\n') && resolve(JSON.parse(out.split('\n')[0]))));
    shell.on('exit', () => reject(new Error(err)));
    setTimeout(() => reject(new Error(`The test shell did not start.\n${err}`)), 40_000).unref();
  });
}
// One after the other, because each one builds the block into the same folder.
const ready = await startShell(...['guide.home', 'brain.playbook'].flatMap((key) => ['--bind-page', `${key}=00000000-0000-4000-8000-0000000000e1`]));
/** The same block for someone who has nothing in it yet. */
const fresh = await startShell('--bind-data-source', 'today.resolutions=empty_resolutions.json', '--bind-data-source', 'dates.dates=empty_dates.json', ...['day.resolutions', 'day.tasks', 'day.notes', 'brain.notes', 'brain.topics', 'brain.courses', 'brain.tasks', 'brain.projects', 'playbook.progress', 'answers.first_plan', 'answers.second_plan', 'answers.first_goals', 'answers.second_goals', 'money.spending', 'money.budget', 'money.shared', 'overview.shared', 'overview.first_spending', 'overview.second_spending', 'overview.first_budget', 'overview.second_budget', 'year.goals', 'year.entries', 'year.steps', 'year.year_plan', 'year.savings', 'year.saving_lines', 'year.trips', 'year.trip_items', 'year.gym', 'year.spending', 'year.budget', 'year.shared'].flatMap((key) => ['--bind-data-source', `${key}=empty_${key.split('.')[1].replace(/^(first|second)_/, '').replace('goals', 'resolutions')}.json`]));
/** The journal with a photo helper. Nothing is really there: each visit answers for it. */
const HELPER = 'https://helper.example/photo';
/** And the second person's expenses, where the two columns of what they share are swapped. */
const helped = await startShell(...['answers.second_plan=unfinished_plan.json', 'money.spending=worker_second_spending.json', 'money.budget=worker_second_budget.json', 'money.shared=swapped_shared.json', 'year.steps=empty_steps.json', 'year.gym=empty_gym.json', 'year.savings=worker_spending.json'].flatMap((one) => ['--bind-data-source', one]), { VITE_PHOTO_HELPER: HELPER });
const NAMES = { guide: 'Start here', dates: 'Our dates', day: 'My day', brain: 'Second Brain', playbook: 'Playbook', answers: 'Our answers', money: 'Expenses', overview: 'Our money', year: 'My year' };

const browser = await chromium.launch();
/** One phone on the block, with its own copy of the sample data. */
async function phone({ now = '2027-03-10T13:00:00+08:00', dark = false, size, url = ready.shellUrl, block = 'today', noPhotos = false, late = '', motion = false, mouse = false } = {}) {
  const { defaultBrowserType, ...iphone } = devices['iPhone 14'];
  const context = await browser.newContext({
    ...iphone,
    timezoneId: 'Asia/Manila',
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: motion ? 'no-preference' : 'reduce',
    ...(size && { viewport: size }),
    // A computer: no touch, and a pointer that can hover.
    ...(mouse && { isMobile: false, hasTouch: false, userAgent: undefined, deviceScaleFactor: 1 }),
  });
  const page = await context.newPage();
  // Holds back Notion's messages with this text in them until release(), like a slow connection would.
  if (late)
    await page.addInitScript((text) => {
      const held = [];
      let open = false;
      window.release = () => ((open = true), held.splice(0).forEach((run) => run()));
      const wrap = (run) => (run ? function (e) { return open || !JSON.stringify(e.data ?? '').includes(text) ? run.call(this, e) : void held.push(() => run.call(this, e)); } : run);
      const { set, get } = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
      Object.defineProperty(MessagePort.prototype, 'onmessage', { get, set(run) { set.call(this, wrap(run)); } });
      const add = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (type, run, ...rest) {
        return add.call(this, type, type === 'message' && typeof run === 'function' ? wrap(run) : run, ...rest);
      };
    }, late);
  // Counts the pages a block asks Notion to open, and can have Notion say no.
  await page.addInitScript(() => {
    window.opened = 0;
    window.addEventListener('message', (e) => {
      if (e.data?.type === 'openPage') window.opened++;
      if (e.data?.type === 'openExternalUrl') window.outside = e.data.url;
      // Notion never gets to save it, and says so.
      if (window.unsaved && ['createPage', 'updatePage'].includes(e.data?.type)) {
        e.stopImmediatePropagation();
        return void e.source.postMessage({ type: `${e.data.type}Result`, requestId: e.data.requestId, status: 'error', error: { code: 'rate_limited', message: 'Too many at once', isRetryable: true } }, '*');
      }
      const site = e.data?.type === 'openExternalUrlResult';
      if (!window.refuse || !e.isTrusted || !(site || (e.data?.type === 'openPageResult' && e.data.status !== 'error'))) return;
      e.stopImmediatePropagation();
      const { page: _page, ...rest } = e.data;
      const error = { code: 'navigation_unavailable', message: 'Not from here', isRetryable: false };
      window.dispatchEvent(new MessageEvent('message', { data: { ...rest, status: 'error', error }, source: e.source, origin: e.origin }));
    });
  });
  // Stands in for the helper: what it "saves" shows up in everything Notion says about that date afterwards.
  await page.addInitScript(() => {
    window.saved = {};
    const add = (value) => {
      if (!value || typeof value !== 'object') return value;
      if (Array.isArray(value)) return value.map(add);
      const more = value.object === 'page' && window.saved[value.id];
      const copy = Object.fromEntries(Object.entries(value).map(([key, v]) => [key, add(v)]));
      if (more) copy.properties = copy.properties.map((one) => (one.key === 'photos' ? { ...one, files: [...one.files, ...more] } : one));
      return copy;
    };
    const { set, get } = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
    const wrap = (run) => function (e) { return run.call(this, Object.keys(window.saved).length ? new MessageEvent('message', { data: add(e.data), ports: [...e.ports], source: e.source, origin: e.origin }) : e); };
    Object.defineProperty(MessagePort.prototype, 'onmessage', { get, set(run) { set.call(this, run && wrap(run)); } });
    const listen = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, run, ...rest) {
      return listen.call(this, type, type === 'message' && typeof run === 'function' ? wrap(run) : run, ...rest);
    };
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.clock.install({ time: new Date(now) });
  const broken = new Set();
  await page.route('https://prod-files-secure.s3.us-west-2.amazonaws.com/**', (route) => {
    const body = PHOTOS[route.request().url().match(/sample\/(\w+)\./)?.[1]];
    return body && !broken.has('all') ? route.fulfill({ contentType: 'image/svg+xml', body }) : route.abort();
  });
  if (noPhotos) broken.add('all');
  await page.goto(url);
  const app = page.frameLocator('iframe[title="Custom block"]');
  const open = async () => {
    if (NAMES[block]) {
      // The shell opens the first block. The others are in its picker.
      await page.getByRole('button', { name: /Today/ }).last().click();
      await page.getByText(NAMES[block], { exact: true }).last().click();
    }
    // The shell surrounds the block with its own controls. Stretch the block over them, as Notion does on a phone.
    await page.addStyleTag({ content: 'iframe[title="Custom block"]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:9999}' });
    await app.locator('h1').waitFor();
  };
  await open();
  const frame = () => page.frames().find((f) => f.url().includes(`//${block}.`));
  /** Each resolution as: name | status | count. */
  const rows = () =>
    frame().evaluate(() =>
      [...document.querySelectorAll('.row')].map((row) =>
        [row.querySelector('h2'), row.querySelector('p'), row.querySelector('.pic p')].map((el) => el?.innerText).filter(Boolean).concat(row.querySelector('.week')?.getAttribute('aria-label') ?? []).join(' | '),
      ),
    );
  const button = (name) => app.getByRole('button', { name, exact: true });
  const shot = (name) => page.screenshot({ path: `${here}output/${name}.png` });
  const axe = async () => {
    // Words that are still fading in would count as too faint.
    await frame().waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition && a.playState === 'running'));
    // Evaluated by the test browser, because the sandbox rightly refuses injected scripts.
    await frame().evaluate(axeSource);
    const { violations } = await frame().evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] }));
    assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join('; ')}`), []);
  };
  return { page, app, open, frame, rows, button, shot, axe, errors, context };
}

/** A noisy picture, which is the hardest kind to make small. */
function png(name, width, height) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let i = 0, n = 7; i < raw.length; i++) raw[i] = i % (width * 3 + 1) ? (n = (n * 1103515245 + 12345) & 0x7fffffff) >> 20 : 0;
  const part = (type, body) => {
    const all = Buffer.concat([Buffer.from(type), body]);
    const out = Buffer.alloc(all.length + 8);
    out.writeUInt32BE(body.length);
    all.copy(out, 4);
    out.writeUInt32BE(crc32(all), all.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return { name, mimeType: 'image/png', buffer: Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(raw, { level: 1 })), part('IEND', Buffer.alloc(0))]) };
}

let passed = 0;
const failed = [];
async function step(name, run) {
  try {
    await run();
    passed++;
    console.log('ok   ', name);
  } catch (e) {
    failed.push(name);
    console.log('FAIL ', name, '\n     ', String(e.message).slice(0, 700));
  }
}
/** Only some phones are open at a time. With all of them at once, opening one can take longer than a step may. */
let free = 12;
const queue = [];
/** `npm run test:e2e -- brain` runs the tests of that block alone. Without a name, all of them run. */
const only = process.argv[2];
/** Steps that share one phone, in order. */
async function visit(options, run) {
  if (only && only !== (options.block ?? 'today')) return;
  if (free) free--;
  else await new Promise((go) => queue.push(go));
  let p;
  try {
    p = await phone(options);
    await run(p);
  } catch (e) {
    failed.push(`${options.block ?? 'today'} phone`);
    console.log('FAIL ', `a ${options.block ?? 'today'} phone stopped`, '\n     ', String(e.message).slice(0, 700));
  } finally {
    await p?.context.close();
    if (queue.length) queue.shift()();
    else free++;
  }
}
const MARCH = ['Work out | 1 more day this week | 2 of 3 days this week', 'Read books | Behind. 1 a week gets you there | 2 of 24 books', 'Build my savings | ₱2,184 ahead | ₱11,500 of ₱50,000'];
const settled = (p) => p.app.locator('.row').nth(2).waitFor();
const said = (p, text) => p.app.locator('#toast').getByText(text, { exact: true }).waitFor();
const sheet = (p) => p.app.locator('dialog[open]');

const visits = [
  visit({}, async (p) => {
    await step('opens with the right sums', async () => {
      await settled(p);
      assert.deepEqual(await p.rows(), MARCH);
      assert.match(await p.app.locator('header').innerText(), /Wednesday\s+March 10\s+Pack the gym bag the night before/);
      await p.shot('today');
      await p.axe();
    });
    await step('shows the reason only for what has slipped', async () => assert.deepEqual(await p.app.locator('.row .why').allInnerTexts(), ['Evenings feel better with a book than a phone.']));
    await step('the year counts each day once', async () => assert.match(await p.app.locator('.year').innerText(), /2027\s+17 days logged/));
    await step('logs a workout, then undoes it', async () => {
      await p.button('Work out: log today').tap();
      await said(p, 'Work out: logged');
      assert.match((await p.rows())[0], /Week done \| 3 of 3 days/);
      await p.app.getByRole('img', { name: 'Work out: done today' }).waitFor();
      await p.shot('logged');
      await p.axe();
      await p.button('Undo').tap();
      await said(p, 'Removed');
      assert.deepEqual(await p.rows(), MARCH);
      await p.button('Work out: log today').waitFor();
    });
    await step('adds a book', async () => {
      await p.button('Read books: add 1').tap();
      await said(p, 'Read books: +1');
      assert.match((await p.rows())[1], /3 of 24 books/);
    });
    await step('adds savings for an earlier day', async () => {
      await p.button('Build my savings: add an amount').tap();
      await p.button('Save').tap(); // nothing typed yet
      assert.equal(await sheet(p).count(), 1);
      await p.button('₱2,500').tap();
      assert.equal(await p.app.getByLabel('Amount (₱)').inputValue(), '2500');
      await p.app.getByLabel('Amount (₱)').fill('1500.50');
      await p.app.getByLabel('Day', { exact: true }).fill('2027-03-09');
      await p.shot('amount');
      await p.axe();
      await p.button('Save').tap();
      await said(p, 'Build my savings: +₱1,500.50 for Mar 9');
      assert.match((await p.rows())[2], /₱13,000.50 of ₱50,000/);
    });
    await step('the Enter key saves an amount', async () => {
      await p.button('Build my savings: add an amount').tap();
      await p.app.getByLabel('Amount (₱)').fill('100');
      await p.app.getByLabel('Amount (₱)').press('Enter');
      await said(p, 'Build my savings: +₱100');
      assert.match((await p.rows())[2], /₱13,100.50 of/);
    });
    await step('no errors along the way', async () => assert.deepEqual(p.errors, []));
  }),
  visit({}, async (p) => {
    await step('a resolution opens with its reason, record and entries', async () => {
      await settled(p);
      await p.button('Work out').tap();
      const text = await sheet(p).innerText();
      assert.match(text, /1 more day this week\. 2 of 9 full weeks kept/);
      assert.match(text, /keep up with my kids/);
      await p.shot('detail');
      await p.axe();
    });
    await step('logs an earlier day, then removes it', async () => {
      await p.button('Log another day').tap();
      await p.app.getByLabel('Day', { exact: true }).fill('2027-03-05');
      await p.button('Save').tap();
      await said(p, 'Work out: logged for Mar 5');
      await p.button('Work out').tap();
      const entry = p.app.locator('dialog li', { hasText: 'Mar 5' });
      await entry.getByRole('button', { name: 'Remove' }).tap();
      assert.equal(await entry.count(), 1); // asks first
      await entry.getByRole('button', { name: 'Tap again to remove' }).tap();
      await said(p, 'Removed');
      assert.equal(await entry.count(), 0);
      await p.button('Close').tap();
      assert.deepEqual(await p.rows(), MARCH);
    });
    await step('no errors in entries', async () => assert.deepEqual(p.errors, []));
  }),
  visit({}, async (p) => {
    await step('the review opens on last week, filled in', async () => {
      await settled(p);
      await p.button('Review').tap();
      await p.app.getByText('Mar 1 to Mar 7').waitFor();
      assert.equal(await p.app.getByLabel('What went well?').inputValue(), 'Two early mornings at the gym');
      assert.deepEqual((await p.app.locator('main li').allInnerTexts()).map((t) => t.replace(/\s*\n\s*/g, ' | ')), ['Work out | 0 of 3 days', 'Read books | Nothing added', 'Build my savings | +₱2,500']);
      await p.shot('review');
      await p.axe();
    });
    await step('the message for a friend keeps savings private', async () => {
      await p.app.getByLabel(/One focus/).fill('Read before bed <b>');
      const note = await p.app.getByLabel(/To send to a friend/).inputValue();
      assert.equal(note, 'My week, Mar 1 to Mar 7\nWork out: 0 of 3 days\nRead books: 2 of 24 books\nBuild my savings: 23% of the way\nNext week: Read before bed <b>');
      await p.button('Copy for a friend').tap();
      await p.app.locator('#toast').getByText(/Copied|Press and hold/).waitFor();
    });
    await step('saves the review and shows the focus on Today', async () => {
      await p.button('Save changes').tap();
      await said(p, 'Review saved');
      await p.button('Today').tap();
      assert.match(await p.app.locator('header').innerText(), /Read before bed <b>/);
    });
    await step('no errors in the review', async () => assert.deepEqual(p.errors, []));
  }),
  visit({}, async (p) => {
    await step('edits a goal', async () => {
      await settled(p);
      await p.button('Goals').tap();
      await p.shot('goals');
      await p.axe();
      await p.button('Edit Read books').tap();
      await p.shot('edit');
      await p.axe();
      await p.app.getByLabel(/Why it matters/).fill('Quiet evenings');
      await p.app.getByLabel('Target for the year').fill('12');
      await p.app.getByText('Start and end dates').tap();
      await p.app.getByLabel('End', { exact: true }).fill('2026-01-01');
      await p.button('Save').tap();
      assert.equal(await sheet(p).count(), 1); // ends before it starts
      await p.app.getByLabel('End', { exact: true }).fill('2027-12-31');
      await p.button('Save').tap();
      await said(p, 'Saved');
      assert.match(await p.app.locator('main').innerText(), /12 books by Dec 31\s+Quiet evenings/);
    });
    await step('adds a resolution', async () => {
      await p.button('New resolution').tap();
      await p.app.getByLabel('Resolution', { exact: true }).fill('Study');
      await p.button('Save').tap();
      assert.equal(await sheet(p).count(), 1); // no area chosen yet
      await p.app.getByRole('radio', { name: 'Work' }).tap();
      await p.app.getByRole('radio', { name: '4', exact: true }).tap();
      await p.shot('new-goal');
      await p.axe();
      await p.button('Save').tap();
      await said(p, 'Saved');
      await p.button('Today').tap();
      await p.app.locator('.row').nth(3).waitFor();
      assert.match((await p.rows()).find((t) => t.startsWith('Study')), /3 more days this week \| 0 of 3 days/);
    });
    await step('removes a resolution after a second tap, and brings it back', async () => {
      await p.button('Goals').tap();
      await p.button('Edit Study').tap();
      await p.button('Remove this resolution').tap();
      await p.button('Tap again to remove it').tap();
      await said(p, 'Study: removed');
      await p.button('Edit Study').waitFor({ state: 'detached' });
      await p.button('Undo').tap();
      await p.button('Edit Study').waitFor();
    });
    await step('the shared list: add, tick, change, remove', async () => {
      const list = p.app.locator('.together ul');
      const items = async () => (await list.locator('li').allInnerTexts()).map((t) => t.trim().replace(/\s*\n\s*/g, ' | '));
      assert.deepEqual(await items(), ['Beach weekend | April', 'Cook one new dish a month', 'See the sunrise from a hill | February']);
      await p.app.getByLabel('Something to do together').fill('Learn to dance');
      await p.app.locator('#together-new-month').selectOption('June');
      await p.button('Add').tap();
      await list.getByText('Learn to dance').waitFor();
      assert.equal(await p.app.getByLabel('Something to do together').inputValue(), '');
      await p.app.getByRole('checkbox', { name: 'Beach weekend: done' }).tap();
      assert.equal(await p.app.getByRole('checkbox', { name: 'Beach weekend: done' }).getAttribute('aria-checked'), 'true');
      await p.button('Learn to dance').tap();
      await p.app.getByLabel('What', { exact: true }).fill('Salsa class');
      await p.axe();
      await p.button('Save').tap();
      await p.button('Cook one new dish a month').tap();
      await p.button('Remove this').tap();
      await p.button('Tap again to remove it').tap();
      await said(p, 'Removed');
      assert.deepEqual(await items(), ['Salsa class | June', 'See the sunrise from a hill | February', 'Beach weekend | April']);
      await p.shot('together');
      await p.axe();
    });
    await step('no errors in goals', async () => assert.deepEqual(p.errors, []));
  }),
  visit({ now: '2027-01-02T19:30:00+08:00' }, async (p) => {
    const heading = (text) => p.app.getByRole('heading', { level: 1, name: text }).waitFor();
    const answer = async (question, text) => {
      await heading(question);
      await p.app.locator('#answer').fill(text);
      await p.button(text ? 'Next' : 'Skip').tap();
    };
    await step('planning starts from Today', async () => {
      await settled(p);
      await p.shot('invite');
      await p.app.getByRole('button', { name: /Plan your 2027/ }).tap();
      await heading('Plan your 2027');
      await p.shot('plan-intro');
      await p.axe();
      await p.button('Start').tap();
    });
    await step('answers stay when you go back, close, and carry on', async () => {
      await heading('What are you proud of from 2026?');
      await p.app.locator('#answer').fill('We moved in together');
      await p.shot('plan-question');
      await p.axe();
      await p.button('Next').tap();
      await heading('What do you want to leave behind in 2026?');
      await p.button('Back').tap();
      assert.equal(await p.app.locator('#answer').inputValue(), 'We moved in together');
      await p.button('Next').tap();
      await answer('What do you want to leave behind in 2026?', 'Late nights <b>at work</b>');
      await heading('What was your favourite moment together in 2026?');
      await p.button('Close').tap();
      await p.app.getByRole('button', { name: /Finish planning your 2027/ }).tap();
      await answer('What was your favourite moment together in 2026?', 'The road trip');
    });
    await step('the rest of the questions, one skipped', async () => {
      await answer('It’s December 31, 2027. What made it a good year?', 'We saved enough\nand still had Sundays');
      await heading('One word for your 2027?');
      await p.app.locator('#answer').fill('Steady');
      await p.app.locator('#answer').press('Enter');
      await heading('What do you want to stick to?');
      await p.shot('plan-goals');
      await p.axe();
      await p.button('Read books 24 books by Dec 31').tap();
      await p.app.getByLabel('Target for the year').fill('12');
      await p.button('Save').tap();
      await p.button('Read books 12 books by Dec 31').waitFor();
      await p.button('Next').tap();
      await answer('How can the other one help you keep going?', '');
      await heading('What do you want to do together in 2027?');
      await p.app.getByLabel('Something to do together').fill('Five years in February');
      await p.app.getByLabel('Something to do together').press('Enter');
      await p.app.locator('.together li', { hasText: 'Five years in February' }).waitFor();
      await p.shot('plan-together');
      await p.axe();
      await p.button('Next').tap();
    });
    await step('the finished plan, changed from the summary', async () => {
      await heading('Steady');
      const text = await p.app.locator('.plan').innerText();
      for (const part of ['We moved in together', 'Late nights <b>at work</b>', 'The road trip', 'Not answered', 'Read books, 12 books by Dec 31', 'Five years in February']) assert.ok(text.includes(part), part);
      await p.shot('plan-summary');
      await p.axe();
      await p.button('Word for 2027').tap();
      await p.app.locator('#answer').fill('Together');
      await p.button('Done').tap();
      await heading('Together');
      await p.button('Start the year').tap();
      await settled(p);
      assert.equal(await p.app.getByRole('button', { name: /planning|Plan your/ }).count(), 0);
      await p.button('Goals').tap();
      await p.app.getByRole('button', { name: /Your plan for 2027\s*Together/ }).tap();
      await heading('Together');
      await p.button('Done').tap();
      await settled(p);
    });
    await step('no errors in planning', async () => assert.deepEqual(p.errors, []));
  }),
  visit({ now: '2027-01-02T19:30:00+08:00', url: fresh.shellUrl }, async (p) => {
    await step('someone new goes straight into the plan', async () => {
      await p.app.getByRole('heading', { name: 'Plan your 2027' }).waitFor();
      await p.button('Start').tap();
      // Four questions, or five once the shared list has loaded.
      while (!/stick to/.test(await p.app.locator('h1').innerText())) await p.button('Skip').tap();
      await p.button('Add a resolution').tap();
      await p.app.getByLabel('Resolution', { exact: true }).fill('Emergency fund');
      await p.app.getByRole('radio', { name: 'Money' }).tap();
      await p.app.getByLabel('Target for the year').fill('30000');
      assert.equal(await p.app.getByLabel('Unit').inputValue(), '₱');
      await p.button('Save').tap();
      await p.button('Emergency fund ₱30,000 by Dec 31').waitFor();
      await p.button('Next').tap();
      await p.button('Skip').tap();
      await p.button('Next').tap();
      await p.app.getByRole('heading', { level: 1, name: 'Your 2027' }).waitFor();
      await p.button('Start the year').tap();
      await p.app.locator('.row').waitFor();
      assert.deepEqual(await p.rows(), ['Emergency fund | On pace | ₱0 of ₱30,000']);
    });
    await step('no errors for someone new', async () => assert.deepEqual(p.errors, []));
  }),
  visit({ now: '2027-01-02T19:30:00+08:00', url: fresh.shellUrl, late: 'See the sunrise' }, async (p) =>
    step('a slow shared list never repeats a question', async () => {
      const heading = () => p.app.locator('h1').innerText();
      await p.button('Start').tap();
      await p.button('Skip').tap();
      await p.button('Skip').tap();
      assert.match(await heading(), /What made it a good year/); // the shared list isn't here yet
      await p.app.locator('#answer').fill('We slept more.');
      await p.frame().evaluate(() => window.release());
      await p.page.waitForTimeout(300);
      assert.equal(await p.app.locator('#answer').inputValue(), 'We slept more.');
      const seen = [];
      for (let i = 0; i < 5; i++) {
        await p.app.getByRole('button', { name: /^(Next|Skip)$/ }).tap();
        seen.push(await heading());
      }
      assert.deepEqual(seen, ['One word for your 2027?', 'What do you want to stick to?', 'How can the other one help you keep going?', 'What do you want to do together in 2027?', 'Your 2027']);
      assert.match(await p.app.locator('main').innerText(), /Favourite moment together\s+Not answered[^]+We slept more\./);
    }),
  ),
  visit({ now: '2027-01-01T08:00:00+08:00' }, async (p) => {
    await step("New Year's Day", async () => {
      await settled(p);
      assert.deepEqual(await p.rows(), ['Work out | 1 more day this week | 0 of 1 day this week', 'Read books | On pace | 0 of 24 books', 'Build my savings | On pace | ₱0 of ₱50,000']);
      await p.shot('new-year');
    });
  }),
  visit({ now: '2027-03-11T01:30:00+08:00' }, async (p) => {
    await step('a late night counts on the local day', async () => {
      await settled(p);
      await p.button('Work out: log today').tap();
      await said(p, 'Work out: logged');
      assert.match((await p.rows())[0], /Week done \| 3 of 3/);
    });
  }),
  visit({}, async (p) => {
    await step('a double tap logs once', async () => {
      await settled(p);
      await p.frame().evaluate(() => {
        const tap = () => document.querySelector('[aria-label="Read books: add 1"]').click();
        tap();
        tap();
      });
      await said(p, 'Read books: +1');
      await p.page.waitForTimeout(300);
      assert.match((await p.rows())[1], /3 of 24 books/);
    });
  }),
  visit({ dark: true }, async (p) => {
    await step('dark mode', async () => {
      await settled(p);
      await p.frame().evaluate(() => (document.documentElement.dataset.theme = 'dark'));
      await p.shot('dark');
      await p.axe();
      await p.button('Read books').tap();
      await p.shot('dark-detail');
      await p.axe();
      await p.button('Edit').tap();
      await p.axe();
    });
  }),
  ...[['small', { width: 360, height: 640 }], ['tablet', { width: 820, height: 1000 }], ['landscape', { width: 780, height: 340 }]].map(([name, size]) =>
    visit({ size }, async (p) => {
      await step(`fits: ${name}`, async () => {
        await settled(p);
        await p.shot(name);
        const over = () => p.frame().evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth)));
        assert.equal(await over(), 0);
        for (const tab of ['Review', 'Goals']) {
          await p.button(tab).tap();
          assert.equal(await over(), 0);
        }
        await p.button('Edit Read books').tap();
        assert.equal(await over(), 0);
        await p.button('Cancel').tap();
        await p.app.getByRole('button', { name: /Your plan for 2027/ }).tap();
        await p.button('Start').tap();
        for (let i = 0; i < 9; i++) {
          assert.equal(await over(), 0);
          await p.app.getByRole('button', { name: /^(Next|Skip|Start the year)$/ }).tap();
        }
      });
    }),
  ),
  visit({ block: 'guide', now: '2027-01-02T13:00:00+08:00', motion: true }, async (p) => {
    await step('the guide opens', async () => {
      assert.equal(await p.app.locator('h1').innerText(), 'Our 2027');
      assert.deepEqual(await p.app.locator('h2').allInnerTexts(), ['Two apps and one list', 'First, plan the year', 'Tap + when you’ve done it', 'Look back on Sundays', 'Change anything, anytime', 'Good to know']);
      await p.axe();
    });
    /** Scrolls until this much of a scene has played. */
    const play = async (name, part) => {
      await p.frame().evaluate(([name, part]) => {
        const scene = document.querySelector(`[data-scene="${name}"]`);
        scrollTo(0, scene.getBoundingClientRect().top + scrollY + (scene.offsetHeight - innerHeight) * part);
      }, [name, part]);
      await p.frame().waitForFunction(([name, part]) => Math.abs(document.querySelector(`[data-scene="${name}"]`).style.getPropertyValue('--p') - part) < 0.01, [name, part]);
      await p.frame().waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition));
    };
    await step('the guide plays as you scroll', async () => {
      await p.app.locator('#root.film').waitFor();
      // Only a copy with the day they got together has months to count.
      if (await p.app.locator('.count').count()) {
        const number = () => p.app.locator('.tally b').innerText();
        await play('opening', 0.24);
        assert.equal(await number(), '1');
        await play('opening', 0.5);
        assert.ok(Number(await number()) > 1);
        await play('opening', 1);
        assert.match(await p.app.locator('.total').textContent(), new RegExp(`^${await number()} |together$`));
        assert.equal(await p.app.locator('.months .off').count(), 0);
        await p.shot('guide-count');
        await p.axe();
      }
      const step = async () => (await p.app.locator('.steps li:not(.past, .next) h3').allInnerTexts()).join();
      const seen = [];
      for (const part of [0, 0.3, 0.5, 0.7, 1]) seen.push((await play('steps', part), await step()));
      assert.deepEqual(seen, ['Open Our 2027 on both phones', 'Answer one question at a time', 'Add two or three resolutions', 'Add to your Together list', 'Tap Start the year']);
      await p.axe();
      await play('steps', 0.1); // and back again
      assert.equal(await step(), 'Open Our 2027 on both phones');
      // Everything that fades in has done so by the time you reach the end.
      const end = await p.frame().evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < end; y += 400) await p.frame().evaluate((y) => new Promise((done) => (scrollTo(0, y), requestAnimationFrame(() => requestAnimationFrame(done)))), y);
      await p.frame().waitForFunction(() => !document.querySelector('.rise:not(.in)'));
      await play('ending', 1);
      assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    });
    await step('the guide lets you practise and undo', async () => {
      const text = () => p.app.locator('.try').innerText();
      const before = await text();
      assert.match(before, /1 more day this week[\s\S]*1 ahead[\s\S]*5 of 24 books/);
      await p.button('Practise: log a workout').tap();
      await p.button('Practise: add a book').tap();
      assert.match(await text(), /Week done[\s\S]*2 ahead[\s\S]*6 of 24 books/);
      await p.axe();
      await p.button('Undo').tap();
      assert.equal(await text(), before);
    });
    await step('the guide has a button home, and says so if it cannot open', async () => {
      const home = p.button('Open Our 2027');
      await home.scrollIntoViewIfNeeded();
      await p.shot('guide-home');
      await p.axe();
      await home.tap();
      await p.page.waitForFunction(() => window.opened === 1);
      const status = p.app.locator('footer [role=status]');
      assert.equal(await status.innerText(), '');
      await p.frame().evaluate(() => (window.refuse = true));
      await home.tap();
      await status.getByText('Tap the back arrow at the top instead.').waitFor();
      await p.frame().evaluate(() => (window.refuse = false));
      await home.tap();
      await p.frame().waitForFunction(() => !document.querySelector('footer [role=status]').textContent);
      assert.equal(await p.page.evaluate(() => window.opened), 3);
    });
    await step('nothing went wrong in the guide', async () => assert.deepEqual(p.errors, []));
  }),
  visit({ block: 'guide', now: '2027-01-02T13:00:00+08:00' }, async (p) =>
    step('the guide keeps still for people who ask for less motion', async () => {
      await p.button('Open Our 2027').waitFor();
      assert.equal(await p.app.locator('.film').count(), 0);
      assert.deepEqual(await p.app.locator('.steps h3').evaluateAll((all) => all.map((el) => el.checkVisibility({ opacityProperty: true }))), Array(5).fill(true));
      assert.ok((await p.frame().evaluate(() => document.documentElement.scrollHeight / innerHeight)) < 9);
      await p.shot('guide-still');
      await p.axe();
    }),
  ),
  visit({ block: 'guide', now: '2027-01-02T13:00:00+08:00', motion: true }, async (p) =>
    step('the guide keeps still where Notion shows all of it at once', async () => {
      await p.app.locator('#root.film').waitFor();
      await p.page.addStyleTag({ content: 'iframe[title="Custom block"]{height:20000px!important;bottom:auto!important}' });
      await p.app.locator('#root:not(.film)').waitFor();
      assert.ok((await p.app.locator('#root > *').last().evaluate((el) => el.getBoundingClientRect().bottom)) < 9000);
    }),
  ),
  visit({ block: 'guide', now: '2027-01-02T13:00:00+08:00', url: fresh.shellUrl }, async (p) =>
    step('the guide says where home is when no page is connected', async () => {
      assert.equal(await p.app.locator('footer').innerText(), 'Ready? Go back to Our 2027 and tap your name.');
      assert.equal(await p.app.locator('footer button').count(), 0);
    }),
  ),
  visit({ block: 'guide', dark: true, size: { width: 320, height: 568 }, motion: true }, async (p) =>
    step('the guide fits a small phone in the dark', async () => {
      await p.app.locator('footer button').scrollIntoViewIfNeeded();
      await p.shot('guide-home-dark');
      assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await p.axe();
    }),
  ),
  ...[{ size: { width: 1440, height: 1130 }, mouse: true }, { size: { width: 1194, height: 720 } }, { size: { width: 834, height: 1100 }, dark: true }].map((screen) =>
    visit({ block: 'guide', now: '2027-01-02T13:00:00+08:00', motion: true, ...screen }, async (p) =>
      step(`the guide fills a screen of ${screen.size.width} by ${screen.size.height}`, async () => {
        await p.app.locator('#root.film').waitFor();
        assert.equal(await p.app.locator('.scene.plain').count(), 0);
        for (const box of await p.app.locator('.stage').evaluateAll((all) => all.map((el) => [el.offsetWidth, el.offsetHeight]))) assert.deepEqual(box, [screen.size.width, screen.size.height]);
        for (const name of ['opening', 'meeting', 'steps', 'sunday', 'ending']) {
          await p.frame().evaluate((name) => {
            const scene = document.querySelector(`[data-scene=${name}]`);
            scrollTo(0, scene.getBoundingClientRect().top + scrollY + scene.offsetHeight - innerHeight);
          }, name);
          await p.frame().waitForFunction((name) => Number(document.querySelector(`[data-scene=${name}]`).style.getPropertyValue('--p')) > 0.99, name);
          await p.axe();
          assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
        }
        await p.shot(`guide-${screen.size.width}`);
        assert.deepEqual(p.errors, []);
      }),
    ),
  ),
  visit({ block: 'guide', now: '2027-01-02T13:00:00+08:00', size: { width: 1440, height: 820 }, mouse: true }, async (p) =>
    step('the guide keeps still on a Mac too, for people who ask for that', async () => {
      await p.button('Open Our 2027').waitFor();
      assert.equal(await p.app.locator('.film').count(), 0);
      assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await p.shot('guide-mac-still');
      await p.axe();
    }),
  ),
  visit({ block: 'dates', now: '2027-03-10T13:00:00+08:00' }, async (p) => {
    const cards = () => p.app.locator('.outing');
    const loaded = (where) => p.frame().waitForFunction((w) => [...document.querySelectorAll(w)].every((i) => i.complete && i.naturalWidth), where);
    await step('dates: opens on this month, with a tile for each day', async () => {
      await cards().waitFor();
      assert.equal(await p.app.locator('h1').innerText(), 'March');
      assert.match(await p.app.locator('header').innerText(), /2027 · 1 date/);
      const all = await p.app.locator('.days button').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')));
      assert.equal(all.length, 31);
      assert.deepEqual(all.filter((label) => !label.includes(': add a date')), ['March 6: Sunset by the bay']);
      // March 1, 2027 is a Monday, and the 10th a Wednesday.
      const left = (n) => p.app.locator('.days button').nth(n - 1).evaluate((el) => Math.round(el.getBoundingClientRect().left));
      assert.equal(await left(1), await left(8));
      assert.ok((await left(10)) > (await left(9)));
      await loaded('.days img');
      await p.shot('dates-days');
      await p.axe();
    });
    await step('dates: a day opens its date, or starts a new one', async () => {
      await p.button('March 6: Sunset by the bay').tap();
      assert.equal(await p.app.locator('#sheet-title').innerText(), 'Sunset by the bay');
      await p.button('Close').tap();
      await p.button('March 14: add a date').tap();
      assert.equal(await p.app.getByLabel('Day', { exact: true }).inputValue(), '2027-03-14');
      await p.button('Cancel').tap();
    });
    await step('dates: turns to other months, and back to this one', async () => {
      await p.button('Previous month').tap();
      assert.equal(await p.app.locator('h1').innerText(), 'February');
      await p.button('February 14: Pizza night').waitFor();
      assert.equal(await p.app.locator('.days button').count(), 28);
      await p.button('Previous month').tap();
      await p.button('Previous month').tap();
      assert.match(await p.app.locator('header').innerText(), /December\s+2026 · 1 date$/);
      await p.button('Next month').tap();
      assert.equal(await p.app.locator('h1').innerText(), 'January');
      // January 1, 2027 is a Friday.
      assert.equal(await p.app.locator('.days li').first().evaluate((el) => getComputedStyle(el).gridColumnStart), '5');
      await p.button('Days').tap();
      assert.equal(await p.app.locator('h1').innerText(), 'March');
    });
    await step('dates: the year has a tile for each month', async () => {
      await p.button('Year').tap();
      await cards().nth(3).waitFor();
      assert.equal(await p.app.locator('h1').innerText(), '2027');
      assert.equal(await p.app.locator('.year > li').count(), 12);
      assert.deepEqual(await p.app.locator('.year button').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')).slice(0, 4)), ['January: 2 dates', 'February: 1 date', 'March: 1 date', 'April: no dates yet']);
      assert.match(await p.app.locator('header').innerText(), /4 dates/);
      assert.equal(await p.app.getByText('1 date in Notion needs a day before showing here.').count(), 1);
      await loaded('.year img');
      await p.shot('dates-year');
      await p.axe();
    });
    await step('dates: a month opens its days', async () => {
      await p.button('January: 2 dates').tap();
      assert.equal(await p.app.locator('h1').innerText(), 'January');
      assert.equal(await cards().count(), 2);
      await p.button('Year').tap();
      assert.equal(await p.app.locator('h1').innerText(), '2027');
    });
    await step('dates: another year has its own months', async () => {
      await p.button('2026').tap();
      assert.equal(await p.app.locator('h1').innerText(), '2026');
      assert.deepEqual(await p.app.locator('.card h3').allInnerTexts(), ['Christmas lights']);
      await p.axe();
      await p.button('2027').tap();
      assert.equal(await cards().count(), 4);
    });
    await step('dates: newest first, with photos and both notes', async () => {
      assert.deepEqual(await p.app.locator('section > h2').allInnerTexts(), ['March', 'February', 'January']);
      assert.deepEqual(await p.app.locator('.card h3').allInnerTexts(), ['Sunset by the bay', 'Pizza night', 'Up the hill before sunrise', 'Planning our year']);
      assert.match(await cards().nth(0).innerText(), /Sat\s+6\s+2 photos\s+Sunset by the bay\s+Sam's note:\s+We missed the bus[^]+Alex's note:\s+You said/);
      await p.app.locator('section').first().evaluate((el) => el.scrollIntoView());
      await loaded('section:nth-of-type(1) .shot img'); // the rest load as you scroll
      await p.shot('dates');
      await p.axe();
    });
    await step('dates: opens one, and its photos full screen', async () => {
      await p.button('Sunset by the bay').tap();
      assert.match(await sheet(p).innerText(), /Saturday, March 6, 2027 · Manila Bay[^]+Sam's note\s+We missed the bus[^]+Alex's note\s+You said/);
      await loaded('.photos img');
      await p.shot('dates-one');
      await p.axe();
      await p.button('Open photo 2 of 2').tap();
      await p.app.locator('#viewer').getByText('2 of 2').waitFor();
      await loaded('.strip img');
      await p.shot('dates-photo');
      await p.axe();
      await p.app.locator('.strip').evaluate((el) => el.scrollTo({ left: 0 }));
      await p.app.locator('#viewer').getByText('1 of 2').waitFor();
      await p.app.locator('#viewer').getByRole('button', { name: 'Close' }).tap();
      assert.equal(await sheet(p).count(), 1);
    });
    await step('dates: changes only what you edit', async () => {
      await p.button('Edit').tap();
      await p.app.getByLabel("Alex's note").fill('You said the sky looked like a peach.\nIt did.');
      await p.shot('dates-edit');
      await p.axe();
      await p.button('Save').tap();
      await p.app.locator('dialog .note.second').getByText('It did.').waitFor();
      await p.button('Close').tap();
      assert.match(await cards().nth(0).innerText(), /We missed the bus[^]+It did\./);
    });
    await step('dates: a video or a missing file is left out', async () => {
      await p.button('Up the hill before sunrise').tap();
      assert.equal(await p.app.locator('.photos button').count(), 1);
      await p.button('Write something').tap(); // only Alex hasn't
      assert.equal(await p.frame().evaluate(() => document.activeElement.id), 'date-second');
      await p.button('Cancel').tap();
    });
    await step('dates: adds one, then shows how to add photos', async () => {
      await p.button('Add a date').tap();
      assert.equal(await p.app.getByLabel('Day', { exact: true }).inputValue(), '2027-03-10');
      await p.button('Save').tap(); // nothing typed yet
      assert.equal(await p.app.locator('#sheet-title').innerText(), 'New date');
      await p.app.getByLabel('What you did').fill('Coffee & <b>cake</b>');
      await p.app.getByLabel('Where').fill('Cubao');
      await p.app.getByLabel("Sam's note").fill('Worth the queue.');
      await p.button('Save').tap();
      await said(p, 'Saved');
      await p.app.getByRole('heading', { name: 'Coffee & <b>cake</b>' }).last().waitFor();
      assert.match(await sheet(p).innerText(), /Wednesday, March 10, 2027 · Cubao[^]+Add photos\s+This opens the date in Notion/);
      await p.shot('dates-new');
      await p.axe();
      await p.button('Close').tap();
      assert.match(await cards().nth(0).innerText(), /Wed\s+10\s+Coffee & <b>cake<\/b>/);
      assert.match(await p.app.locator('header').innerText(), /5 dates/);
    });
    await step('dates: removes one, and brings it back', async () => {
      await p.button('Pizza night').tap();
      await p.button('Edit').tap();
      await p.button('Remove this date').tap();
      await p.button('Tap again to remove it').tap();
      await said(p, 'Removed');
      assert.equal(await cards().count(), 4);
      await p.button('Undo').tap();
      await cards().nth(4).waitFor();
      assert.match(await cards().nth(2).innerText(), /Pizza night/);
    });
    await step('dates: a day with several goes to them', async () => {
      await p.button('Days').tap();
      await p.button('March 10: add a date').waitFor({ state: 'detached' });
      await p.button('Add a date').tap();
      await p.app.getByLabel('What you did').fill('Arcade');
      await p.button('Save').tap();
      await p.app.locator('#sheet-title', { hasText: 'Arcade' }).waitFor();
      await p.button('Close').tap();
      await p.button('March 10: 2 dates').tap();
      assert.ok(['Arcade', 'Coffee & <b>cake</b>'].includes(await p.frame().evaluate(() => document.activeElement.textContent)));
      await p.shot('dates-several');
      await p.axe();
    });
    await step('dates: nothing went wrong', async () => assert.deepEqual(p.errors, []));
  }),
  visit({ block: 'dates', dark: true, size: { width: 320, height: 568 } }, async (p) =>
    step('dates: fits a small phone in the dark', async () => {
      const over = () => p.frame().evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth)));
      await p.app.locator('.outing').waitFor();
      assert.equal(await over(), 0);
      await p.shot('dates-dark');
      await p.axe();
      for (let i = 0; i < 6; i++) await p.button('Next month').tap();
      assert.equal(await p.app.locator('h1').innerText(), 'September');
      assert.equal(await over(), 0);
      await p.shot('dates-dark-long');
      await p.button('Year').tap();
      await p.app.locator('.outing').nth(3).waitFor();
      assert.equal(await over(), 0);
      await p.axe();
      await p.button('Sunset by the bay').tap();
      assert.equal(await over(), 0);
      await p.axe();
      await p.button('Edit').tap();
      assert.equal(await over(), 0);
      await p.axe();
    }),
  ),
  visit({ block: 'dates', size: { width: 1440, height: 820 }, mouse: true }, async (p) => {
    const box = (at) => p.app.locator(at).first().boundingBox();
    const title = (text) => p.app.locator('h1').getByText(text, { exact: true }).waitFor();
    const fits = async () => assert.equal(await p.frame().evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth))), 0);
    await step('dates: on a Mac the month stands next to its dates', async () => {
      await p.app.locator('.outing').waitFor();
      const [days, list] = [await box('.days'), await box('.list')];
      assert.ok(list.x > days.x + days.width, 'side by side');
      assert.ok(days.y + days.height <= 820, 'the whole month is in view');
      await fits();
      await p.axe();
      await p.shot('dates-mac');
      // The month stays where it is while its dates scroll.
      await p.app.locator('.list').evaluate((el) => (el.style.paddingBottom = '2000px'));
      await p.frame().evaluate(() => new Promise((done) => (scrollTo(0, 900), requestAnimationFrame(() => requestAnimationFrame(done)))));
      assert.ok(Math.abs((await box('.days')).y - days.y) < 1);
      await p.frame().evaluate(() => scrollTo(0, 0));
    });
    await step('dates: pointing at a day shows its name, or that you can add one', async () => {
      const day = p.button('March 6: Sunset by the bay');
      assert.equal(await day.locator('em').isVisible(), false);
      await day.hover();
      await day.locator('em').waitFor();
      await p.button('March 14: add a date').hover();
      assert.equal(await p.button('March 14: add a date').evaluate((el) => getComputedStyle(el, '::before').content), '""');
    });
    await step('dates: the arrow keys turn the month', async () => {
      await p.page.mouse.move(5, 5);
      await p.app.locator('.days button').nth(9).focus();
      await p.page.keyboard.press('ArrowLeft');
      await title('February');
      assert.match(await p.frame().evaluate(() => document.activeElement.getAttribute('aria-label')), /^February 10:/);
      await p.page.keyboard.press('ArrowLeft');
      await title('January');
      // A day without a photo shows its name.
      await p.app.getByRole('button', { name: /^January 2: Planning our year/ }).locator('em').waitFor();
      await p.axe();
      await p.page.keyboard.press('ArrowRight');
      await p.page.keyboard.press('ArrowRight');
      await title('March');
    });
    await step('dates: on a Mac an open date has its photos next to the words', async () => {
      await p.button('March 6: Sunset by the bay').click();
      const [photo, name] = [await box('.photos > button'), await box('#sheet-title')];
      assert.ok(name.x > photo.x + photo.width);
      assert.ok(photo.y + photo.height <= 820, 'the large photo is in view');
      await fits();
      await p.axe();
      await p.shot('dates-mac-one');
      await p.button('Open photo 1 of 2').click();
      const count = (text) => p.app.locator('#viewer').getByText(text).waitFor();
      await count('1 of 2');
      assert.equal(await p.button('Previous photo').count(), 0);
      await p.axe();
      await p.button('Next photo').click();
      await count('2 of 2');
      await p.button('Previous photo').waitFor();
      await p.page.keyboard.press('ArrowLeft');
      await count('1 of 2');
      await p.page.keyboard.press('ArrowRight');
      await count('2 of 2');
      const [strip, tall] = [await box('.strip'), await box('.strip > div:nth-child(2) img')];
      assert.ok(tall.y >= strip.y && tall.y + tall.height <= 820, 'a tall photo fits');
      await p.page.keyboard.press('Escape');
      await p.button('Close').click();
      await title('March');
    });
    await step('dates: on a Mac a new date is a small window', async () => {
      await p.button('Add a date').click();
      const sheetBox = await box('#sheet');
      assert.equal(sheetBox.width, 640);
      assert.ok(sheetBox.y > 0 && sheetBox.y + sheetBox.height < 820);
      await p.app.getByLabel('What you did').fill('Lunch');
      await p.page.keyboard.press('ArrowLeft'); // moves in the text, and not to another month
      await fits();
      await p.axe();
      await p.shot('dates-mac-new');
      await p.button('Save').click();
      await p.button('Close').click();
      await p.button('March 10: Lunch').waitFor();
      assert.equal(await p.app.locator('.outing').count(), 2);
    });
    await step('dates: on a Mac the year shows all its months in two rows', async () => {
      await p.button('Year').click();
      await p.app.locator('.outing').nth(4).waitFor();
      assert.equal(new Set(await p.app.locator('.year > li').evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top)))).size, 2);
      await fits();
      await p.axe();
      await p.shot('dates-mac-year');
      assert.deepEqual(p.errors, []);
    });
  }),
  ...[{ width: 834, height: 1100 }, { width: 1194, height: 720 }].map((size) =>
    visit({ block: 'dates', size, dark: true }, async (p) =>
      step(`dates: fits an iPad of ${size.width} by ${size.height}`, async () => {
        const over = () => p.frame().evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth)));
        await p.app.locator('.outing').waitFor();
        assert.equal(await over(), 0);
        await p.axe();
        await p.shot(`dates-ipad-${size.width}`);
        // The longest name, and a month in six rows.
        for (let i = 0; i < 6; i++) await p.button('Next month').tap();
        await p.app.locator('h1').getByText('September').waitFor();
        assert.equal(await over(), 0);
        await p.button('Previous month').tap();
        const last = await p.button('August 31: add a date').boundingBox();
        assert.ok(last.y + last.height <= size.height && last.height >= 44, `${last.height}`);
        await p.button('Year').tap();
        await p.app.locator('.outing').nth(3).waitFor();
        assert.equal(await over(), 0);
        await p.axe();
        await p.button('Sunset by the bay').tap();
        assert.equal(await over(), 0);
        await p.axe();
        await p.button('Edit').tap();
        assert.equal(await over(), 0);
        await p.axe();
        assert.deepEqual(p.errors, []);
      }),
    ),
  ),
  visit({ block: 'dates', motion: true }, async (p) =>
    step('dates: moves gently, and settles', async () => {
      const wide = () => p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const settled = () => p.frame().waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running' && a.effect.getTiming().iterations !== Infinity));
      const card = p.app.locator('.outing');
      await card.waitFor();
      await settled();
      await card.locator('h3').scrollIntoViewIfNeeded();
      await p.app.locator('.outing.in').waitFor();
      await settled();
      assert.equal(await card.evaluate((el) => getComputedStyle(el).opacity), '1');
      await p.axe();
      await p.frame().evaluate(() => scrollTo(0, 0));
      await p.button('Previous month').tap();
      await p.app.locator('.days[data-move="back"]').waitFor();
      assert.equal(await wide(), 0);
      await settled();
      assert.deepEqual(await p.app.locator('.days li').evaluateAll((all) => [...new Set(all.map((el) => getComputedStyle(el).opacity))]), ['1']);
      await p.button('Next month').tap();
      await p.button('March 6: Sunset by the bay').tap();
      await p.app.locator('.photos[data-move]').waitFor();
      assert.equal(await sheet(p).evaluate((el) => el.scrollWidth - el.clientWidth), 0);
      await settled();
      await p.axe();
      await p.button('Close').tap();
      // A date you have already seen doesn't fade in again when the page is drawn again.
      assert.equal(await p.app.locator('.outing.in').count(), 1);
      assert.deepEqual(p.errors, []);
    }),
  ),
  visit({ block: 'dates', url: fresh.shellUrl }, async (p) =>
    step('dates: starts empty, with one clear thing to do', async () => {
      await p.app.getByText('Your year starts here', { exact: false }).waitFor();
      await p.shot('dates-empty');
      await p.axe();
      await p.app.locator('.empty').getByRole('button', { name: 'Add your first date' }).tap();
      await p.app.getByLabel('What you did').fill('Lunch');
      await p.button('Save').tap();
      await p.button('Close').tap();
      assert.equal(await p.app.locator('.outing').count(), 1);
      await p.button('March 10: Lunch').waitFor();
    }),
  ),
  visit({ block: 'dates', noPhotos: true }, async (p) =>
    step('dates: says so when a photo will not load', async () => {
      await p.app.locator('.days .missing').first().waitFor();
      await p.shot('dates-missing-day');
      await p.button('Year').tap();
      await p.app.locator('.year .missing').first().waitFor();
      await p.shot('dates-missing');
      await p.app.locator('section').first().evaluate((el) => el.scrollIntoView());
      await p.app.locator('.shot .missing').first().waitFor();
      assert.equal(await p.app.locator('.shot .missing').first().innerText(), "This photo didn't load");
      await p.axe();
    }),
  ),
  visit({ block: 'dates', url: helped.shellUrl }, async (p) => {
    const sent = [];
    let down = false;
    await p.context.route(`${HELPER}**`, async (route) => {
      if (down) return route.abort();
      const one = JSON.parse(route.request().postData());
      sent.push(one);
      await route.fulfill({ status: 202 });
      await p.frame().evaluate(({ page, name }) => (window.saved[page] ??= []).push({ type: 'external', name, external: { url: 'https://prod-files-secure.s3.us-west-2.amazonaws.com/sample/coffee.jpg' } }), one);
    });
    const choose = (...files) => p.app.locator('.choose input').setInputFiles(files);
    const photos = () => p.app.locator('.photos > button');
    await step('dates: photos picked here are made smaller and saved one by one', async () => {
      await p.button('Year').tap();
      await p.app.locator('.outing').nth(3).waitFor();
      await p.button('Pizza night').tap();
      assert.equal(await photos().count(), 1);
      await choose(png('a.png', 3000, 2000), png('b.png', 900, 1200));
      await p.app.getByText("Saving 2 photos. Keep this open until they're done.").waitFor();
      assert.equal(await p.app.locator('.photos .going').count(), 2);
      await p.shot('dates-saving');
      await p.axe();
      await photos().nth(2).waitFor({ timeout: 15000 });
      assert.equal(await p.app.locator('.photos .going').count(), 0);
      assert.equal(await p.app.locator('.adder [role=status]').innerText(), '');
      assert.deepEqual(sent.map((s) => [s.page.slice(-2), s.column]), [['e2', 'Photos'], ['e2', 'Photos']]);
      assert.equal(new Set(sent.map((s) => s.name)).size, 2);
      for (const s of sent) {
        assert.match(s.name, /^2027-02-\d\d [0-9a-f]{8}\.jpg$/);
        assert.ok(s.data.startsWith('/9j/') && JSON.stringify(s).length <= 768 * 1024, `${s.data.length}`);
      }
    });
    await step('dates: a photo that fails stays, and can be tried again', async () => {
      down = true;
      await choose(png('c.png', 400, 400));
      await p.app.getByText("1 photo didn't save.").waitFor();
      await p.button('Add in Notion instead').waitFor();
      await p.shot('dates-failed');
      await p.axe();
      down = false;
      p.errors.length = 0; // the refused request is expected
      await p.button('Try again').tap();
      await photos().nth(3).waitFor({ timeout: 10000 });
      assert.equal(await p.app.locator('.stuck').count(), 0);
      assert.equal(sent.length, 3);
    });
    await step('dates: a new date can start with photos', async () => {
      await p.button('Close').tap();
      await p.button('Add a date').tap();
      assert.equal(await p.frame().evaluate(() => document.activeElement.id), 'sheet'); // no ring around Cancel
      await p.app.getByLabel('What you did').fill('Night market');
      await choose(png('d.png', 500, 500), png('e.png', 600, 400), png('f.png', 400, 600));
      await p.button('Remove photo 3 of 3').waitFor();
      await p.shot('dates-new-photos');
      await p.axe();
      await p.button('Remove photo 2 of 3').tap();
      await p.button('Remove photo 2 of 2').waitFor();
      assert.equal(sent.length, 3); // nothing leaves before Save
      await p.button('Save').tap();
      await p.app.locator('#sheet-title', { hasText: 'Night market' }).waitFor();
      await p.app.getByText('Saving 2 photos.', { exact: false }).waitFor();
      await photos().nth(1).waitFor({ timeout: 15000 });
      assert.equal(sent.length, 5);
      assert.equal(sent[3].page, sent[4].page);
      assert.match(sent[3].name, /^2027-03-10 /);
    });
    await step('dates: says so when a file is not a photo', async () => {
      await choose({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
      await p.app.getByText("One of those isn't a photo this can open").waitFor();
      assert.equal(sent.length, 5);
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'dates', url: helped.shellUrl, size: { width: 1440, height: 820 }, mouse: true }, async (p) => {
    const sent = [];
    const loaded = [];
    p.context.on('request', (request) => /libheif/.test(request.url()) && loaded.push(request.url()));
    await p.context.route(`${HELPER}**`, async (route) => {
      const one = JSON.parse(route.request().postData());
      sent.push(one);
      await route.fulfill({ status: 202 });
      await p.frame().evaluate(({ page, name }) => (window.saved[page] ??= []).push({ type: 'external', name, external: { url: 'https://prod-files-secure.s3.us-west-2.amazonaws.com/sample/coffee.jpg' } }), one);
    });
    const choose = (...files) => p.app.locator('.choose input').setInputFiles(files.map(([name, data]) => ({ name, mimeType: 'image/heic', buffer: Buffer.from(data, 'base64') })));
    /** The size of a saved photo, and its colour a quarter and three quarters of the way across and down. */
    const look = (data) =>
      p.frame().evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/jpeg;base64,${data}`;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        const ink = canvas.getContext('2d');
        ink.drawImage(image, 0, 0);
        const at = (x, y) => [...ink.getImageData(image.width * x, image.height * y, 1, 1).data.slice(0, 3)];
        return { size: [image.width, image.height], topLeft: at(0.25, 0.25), topRight: at(0.75, 0.25), bottomLeft: at(0.25, 0.75) };
      }, data);
    const near = (is, want) => assert.ok(is.every((n, i) => Math.abs(n - want[i]) <= 12), `${is} is not ${want}`);
    await step("dates: an iPhone's own photos can be added from a Mac", async () => {
      await p.button('March 6: Sunset by the bay').click();
      assert.equal(loaded.length, 0); // it costs nothing until it's needed
      await choose(['IMG_0001.HEIC', HEIC.side], ['renamed.jpg', HEIC.plain]);
      await p.app.getByText('Opening your photos…').waitFor();
      await p.app.locator('.photos > button').nth(3).waitFor({ timeout: 15000 });
      const [side, plain] = [await look(sent[0].data), await look(sent[1].data)];
      assert.deepEqual([side.size, plain.size], [[120, 160], [160, 120]]);
      near(plain.topLeft, [200, 60, 60]);
      near(plain.topRight, [40, 60, 200]);
      near(plain.bottomLeft, [200, 60, 60]);
      // Turned the right way up, and a little stronger, as the iPhone shows it.
      near(side.topLeft, [217, 41, 52]);
      near(side.topRight, [217, 41, 52]);
      near(side.bottomLeft, [34, 61, 208]);
      assert.ok(sent.every((s) => /^2027-03-06 [0-9a-f]{8}\.jpg$/.test(s.name)));
    });
    await step('dates: a broken iPhone photo is turned down, and the next one still works', async () => {
      await choose(['broken.heic', HEIC.plain.slice(0, 400)], ['IMG_0002.HEIC', HEIC.plain]);
      await p.app.getByText("One of those isn't a photo this can open").waitFor();
      await p.app.locator('.photos > button').nth(4).waitFor({ timeout: 15000 });
      assert.equal(sent.length, 3);
      assert.deepEqual(p.errors, []);
    });
    await step('dates: says what to do about an iPhone photo added in Notion', async () => {
      await p.frame().evaluate((page) => window.saved[page].push({ type: 'external', name: 'IMG_0003.HEIC', external: { url: 'https://prod-files-secure.s3.us-west-2.amazonaws.com/sample/IMG_0003.HEIC' } }), sent[0].page);
      await choose(['IMG_0004.HEIC', HEIC.plain]);
      await p.app.locator('.photos .missing').getByText('This is a HEIC photo. Add it here instead of in Notion.').waitFor({ timeout: 15000 });
      await p.axe();
      await p.shot('dates-heic');
    });
  }),
  /* ---------- Our answers ---------- */
  ...[{ size: { width: 375, height: 667 }, dark: true }, { motion: true }, { size: { width: 834, height: 1100 } }, { size: { width: 1440, height: 820 }, mouse: true }].map((screen) =>
    visit({ block: 'answers', ...screen }, async (p) => {
      const size = screen.size?.width ?? 390;
      const press = (name) => (screen.mouse ? p.button(name).click() : p.button(name).tap());
      const fits = async () => assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      const NAME = await p.app.locator('.cover li > span:first-child').allInnerTexts().catch(() => []);
      await step(`answers: reads them one question at a time, ${size} wide`, async () => {
        await p.button('Read them together').waitFor();
        assert.deepEqual(await p.app.locator('.cover li .soft').allInnerTexts(), ['Finished', 'Finished']);
        const [one, two] = NAME.length ? NAME : await p.app.locator('.cover li > span:first-child').allInnerTexts();
        await fits();
        await p.axe();
        await p.shot(`answers-cover-${size}`);
        await press('Read them together');
        await p.app.getByRole('heading', { name: 'What are you proud of from 2026?' }).waitFor();
        assert.equal(await p.app.getByText('Learning to cook', { exact: false }).count(), 0); // nothing shows before you tap
        if (screen.motion) await p.page.waitForTimeout(900);
        await fits();
        await p.axe();
        await p.shot(`answers-hidden-${size}`);
        await press(`Show ${one}’s answer`);
        await p.app.getByText('Learning to cook for more than one person.').waitFor();
        assert.equal(await p.app.getByText('Changing jobs', { exact: false }).count(), 0);
        await press(`Show ${two}’s answer`);
        await p.app.getByText('Changing jobs, and telling people I was scared.').waitFor();
        if (screen.motion) await p.page.waitForTimeout(900);
        await p.axe();
        await p.shot(`answers-open-${size}`);
        await press('Next');
        await press('Back');
        assert.equal(await p.app.locator('.card.hidden').count(), 0); // and stays open
        for (let i = 0; i < 4; i++) await press('Next');
        await press(`Show ${one}’s answer`);
        await press(`Show ${two}’s answer`);
        await p.app.getByText('Lighter', { exact: true }).waitFor();
        await fits();
        await p.shot(`answers-word-${size}`);
        await press('Next');
        await press(`Show ${two}’s answer`);
        await p.app.getByText('Skipped this one').waitFor();
        await press('Next');
        await press(`Show ${one}’s answer`);
        assert.deepEqual(await p.app.locator('.card.first p').allInnerTexts(), [one, 'Work out', 'I want to keep up with my kids without getting winded.', 'Read books']);
        await fits();
        await press('Next');
        await p.app.getByText('Beach weekend').waitFor();
        if (screen.motion) await p.page.waitForTimeout(900);
        await p.axe();
        await press('Next');
        await p.app.getByRole('heading', { name: 'Your 2027, together' }).waitFor();
        assert.equal(await p.app.locator('.both').count(), 8);
        assert.equal(await p.button('Next').count(), 0);
        await fits();
        await p.axe();
        await p.shot(`answers-all-${size}`);
        await press('Close');
        await press('See everything on one page');
        await p.app.getByRole('heading', { name: 'Your 2027, together' }).waitFor();
        assert.deepEqual(p.errors, []);
      });
    }),
  ),
  visit({ block: 'answers', url: helped.shellUrl }, async (p) => {
    await step('answers: wait until both have finished', async () => {
      await p.app.getByText('This opens when you’ve both tapped Start the year on your last question.').waitFor();
      assert.deepEqual(await p.app.locator('.cover li .soft').allInnerTexts(), ['Finished', '3 of 6 answered']);
      assert.equal(await p.button('Read them together').count(), 0);
      await p.axe();
      await p.shot('answers-waiting');
      await p.button('Open it now anyway').tap();
      await p.app.getByRole('heading', { name: 'What are you proud of from 2026?' }).waitFor();
    });
  }),
  visit({ block: 'answers', url: fresh.shellUrl }, async (p) => {
    await step('answers: nobody has started yet', async () => {
      await p.app.getByText('Not started').nth(1).waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  /* ---------- Expenses ---------- */
  visit({ block: 'money' }, async (p) => {
    const left = (text) => p.app.locator('h1').getByText(text, { exact: true }).waitFor();
    const spent = () => p.frame().evaluate(() => [...document.querySelectorAll('.spent li')].map((li) => li.innerText.replace(/\n+/g, ' | ')));
    const owes = (text) => p.app.locator('.owing').getByText(text, { exact: true }).waitFor();
    const save = () => p.button('Save').tap();
    const amount = () => p.app.getByLabel('How much?');
    await step('money: what is left after bills and savings', async () => {
      await left('₱10,151');
      await p.app.getByText('Mar 10 to Mar 23', { exact: true }).waitFor();
      await p.app.getByText('About ₱725 a day until Mar 24.').waitFor();
      await owes('Alex owes you ₱130');
      assert.deepEqual((await spent()).sort(), ['Dinner by the bay | Dates · Split, you paid ₱900 | ₱450', 'Grab | Transport | ₱220', 'Halo-halo | Dates · Alex’s treat | ₱0', 'Lunch | Food | ₱180']);
      assert.deepEqual(await p.app.locator('.bill').evaluateAll((all) => all.map((li) => `${li.innerText.replace(/\n+/g, ' ')}${li.classList.contains('over') ? ' (paid)' : ''}`)), ['Phone ₱999 (paid)', 'Internet ₱1,500', 'Savings ₱2,500']);
      assert.deepEqual(await p.app.locator('.limits').first().locator('p').evaluateAll((all) => all.map((el) => el.innerText.replace(/\n+/g, ' '))), ['Food ₱180 of ₱3,000', 'Transport ₱220 of ₱1,000']);
      await p.shot('money');
      await p.axe();
    });
    await step('money: an expense is an amount and a tap', async () => {
      await p.button('Add an expense').tap();
      assert.equal(await p.frame().evaluate(() => document.activeElement.id), 'amount');
      await p.shot('money-add');
      await p.axe();
      await save();
      assert.equal(await sheet(p).count(), 1); // an amount is needed
      await amount().fill('1,250.50');
      await p.app.getByRole('radio', { name: 'Groceries' }).check();
      await save();
      await left('₱8,900.50');
      assert.ok((await spent()).includes('Groceries | ₱1,250.50'));
      await p.button('Change Groceries, ₱1,250.50').tap();
      await amount().fill('1000');
      await p.app.getByLabel('What was it? (optional)').fill('Market');
      await p.app.getByLabel('Day').fill('2027-03-11');
      await save();
      await left('₱9,151');
      await p.app.getByText('Thursday, Mar 11').waitFor();
      await p.button('Change Market, ₱1,000').tap();
      await p.button('Remove this expense').tap();
      await p.button('Tap again to remove it').tap();
      await left('₱10,151');
      await p.button('Undo').tap();
      await left('₱9,151');
    });
    await step('money: what you buy often takes one tap', async () => {
      await p.button('Add Lunch, ₱180').tap();
      await left('₱8,971');
      await p.button('Undo').tap();
      await left('₱9,151');
    });
    await step('money: split a date, and see who owes who', async () => {
      await p.button('Add an expense').tap();
      await amount().fill('501.01');
      await p.app.getByRole('radio', { name: 'Split' }).check();
      await p.app.getByText('Alex owes you ₱250.50.').waitFor();
      await p.app.getByRole('radio', { name: 'Alex' }).check();
      await p.app.getByText('You owe Alex ₱250.50.').waitFor();
      await p.app.getByLabel('What was it? (optional)').fill('Ramen');
      await p.shot('money-split');
      await p.axe();
      await save();
      await owes('You owe Alex ₱120.50');
      await left('₱8,900.50');
      assert.ok((await spent()).includes('Ramen | Dates · Split, Alex paid ₱501.01 | ₱250.50'));
    });
    await step('money: a treat counts for whoever paid', async () => {
      await p.button('Change Ramen, ₱250.50').tap();
      await p.app.getByRole('radio', { name: 'Treat' }).check();
      await p.app.getByText('It counts for Alex, and not for you.').waitFor();
      await p.app.getByRole('radio', { name: 'Me', exact: true }).check();
      await p.app.getByText('All of it counts for you.').waitFor();
      await save();
      await left('₱8,649.99');
      await owes('Alex owes you ₱130');
      await p.button('Change Ramen, ₱501.01').tap();
      await p.app.getByRole('radio', { name: 'Just me' }).check();
      await save();
      await p.app.getByText('Dates', { exact: true }).first().waitFor();
      assert.ok((await spent()).includes('Ramen | Dates | ₱501.01'));
      await left('₱8,649.99');
    });
    await step('money: settle up, and take it back', async () => {
      await p.button('Settled').tap();
      await said(p, 'Settled');
      assert.equal(await p.app.locator('.owing').count(), 0);
      await p.button('Undo').tap();
      await owes('Alex owes you ₱130');
      await left('₱8,649.99');
    });
    await step('money: tick a bill, or pay another amount', async () => {
      await p.button('Internet: paid').tap();
      await left('₱8,649.99');
      assert.equal(await p.button('Internet: paid').getAttribute('aria-pressed'), 'true');
      await p.button('Internet: paid').tap();
      await p.button('Change Internet, ₱1,500').tap();
      await p.app.getByLabel('How much was it this time?').fill('1700');
      await p.button('Paid').tap();
      await left('₱8,449.99');
      await p.button('Savings: put away').tap();
      await left('₱8,449.99');
      await p.app.getByText('2 of 2 done').waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'money' }, async (p) => {
    const left = (text) => p.app.locator('h1').getByText(text, { exact: true }).waitFor();
    await step('money: earlier cutoffs, also from long ago', async () => {
      assert.ok(await p.button('Next cutoff').isDisabled());
      await p.button('Previous cutoff').tap();
      await p.app.getByText('Feb 25 to Mar 9', { exact: true }).waitFor();
      await left('₱745.50');
      await p.app.locator('h1').getByText('over').waitFor();
      await p.app.getByText('Yesterday').waitFor();
      await p.button('Show earlier days').tap();
      await p.app.getByText('Birthday lunch').waitFor();
      await p.shot('money-earlier');
      await p.axe();
      for (let i = 0; i < 6; i++) await p.button('Previous cutoff').tap();
      await p.app.getByText('Nov 25 to Dec 9', { exact: true }).waitFor();
      await p.app.getByText('Old shoes').waitFor();
      await p.app.locator('h1').getByText('was left').waitFor();
      for (let i = 0; i < 7; i++) await p.button('Next cutoff').tap();
      await left('₱10,151');
    });
    await step('money: another pay and payday, for this cutoff alone', async () => {
      await p.button('Paid on Wed, Mar 10').tap();
      await p.app.getByLabel('Pay this cutoff').fill('20000');
      await p.app.getByLabel('Paid on').fill('2027-03-09');
      await p.shot('money-once');
      await p.axe();
      await p.button('Save').tap();
      await left('₱13,986'); // yesterday's lunch is in this cutoff now
      await p.app.getByText('Mar 9 to Mar 23', { exact: true }).waitFor();
      await p.button('Previous cutoff').tap();
      await p.app.getByText('Feb 25 to Mar 8', { exact: true }).waitFor();
      await p.button('Next cutoff').tap();
      await p.button('Paid on Tue, Mar 9').tap();
      await p.button('Back to usual').tap();
      await left('₱10,151');
    });
    await step('money: change the plan from now on, and the past stays', async () => {
      await p.button('Previous cutoff').tap();
      const before = await p.app.locator('h1').innerText();
      await p.button('Next cutoff').tap();
      await p.button('Change my plan').tap();
      await p.app.getByText('Paid on the 10th').waitFor();
      await p.shot('money-plan');
      await p.axe();
      await p.button('Change pay').tap();
      await p.app.getByLabel('On the 10th').fill('18000');
      await p.app.getByLabel('On the 25th').fill('17000');
      await p.button('Done').tap();
      await p.button('Change bills').tap();
      await p.button('Change Internet').tap();
      await p.app.getByLabel('How much?').fill('1000');
      await p.button('Save').tap();
      await p.button('Done').tap();
      await p.app.locator('.total').first().getByText('₱13,501').waitFor();
      await p.button('Done').tap();
      await left('₱12,651');
      await p.button('Previous cutoff').tap();
      assert.equal(await p.app.locator('h1').innerText(), before);
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'money', url: helped.shellUrl }, async (p) =>
    step('money: the other one sees the same split from their side', async () => {
      await p.app.locator('.owing').getByText('You owe Sam ₱130', { exact: true }).waitFor();
      // 15,000 minus 799 and 3,000, then 150, 1,200, half of 900 and the 260 treat.
      await p.app.locator('h1').getByText('₱9,141', { exact: true }).waitFor();
      await p.app.getByText('Dates · Split, Sam paid ₱900').waitFor();
      await p.app.getByText('Dates · Your treat').waitFor();
      assert.deepEqual(p.errors, []);
    }),
  ),
  visit({ block: 'money', url: fresh.shellUrl, now: '2027-01-03T13:00:00+08:00', motion: true }, async (p) => {
    const title = (name) => p.app.getByRole('heading', { name, exact: true }).waitFor();
    const still = () => p.page.waitForTimeout(700);
    await step('money: starts with the form, one question at a time', async () => {
      await title('Plan your cutoffs');
      await still();
      await p.shot('money-form');
      await p.axe();
      await p.button('Start').tap();
      await title('What’s your pay?');
      await p.app.getByLabel('On the 10th').fill('abc');
      await p.button('Next').tap();
      await title('What’s your pay?');
      await p.app.getByLabel('On the 10th').fill('20,000');
      await p.app.getByLabel('On the 25th').fill('18000');
      await still();
      await p.shot('money-form-pay');
      await p.axe();
      await p.button('Next').tap();
      await title('Which bills do you pay every month?');
      await p.button('Rent').tap();
      await p.app.getByLabel('How much?').fill('7000');
      await p.button('Save').tap();
      assert.equal(await sheet(p).count(), 1); // it asks which cutoff
      await p.app.getByRole('radio', { name: 'The 25th' }).check();
      await p.shot('money-form-bill');
      await p.axe();
      await p.button('Save').tap();
      await p.button('Add a bill').tap();
      await p.app.getByLabel('What is it?').fill('Gym');
      await p.app.getByLabel('How much?').fill('1500');
      await p.app.getByRole('radio', { name: 'Both' }).check();
      await p.button('Save').tap();
      await p.button('Change Gym').waitFor();
      assert.equal(await p.button('Rent').count(), 0);
      await still();
      await p.shot('money-form-bills');
      await p.axe();
      await p.button('Next').tap();
      await p.button('Emergency fund').tap();
      await p.app.getByLabel('How much?').fill('2000');
      await p.button('Save').tap();
      await p.button('Next').tap();
      await p.button('Food').tap();
      await p.app.getByLabel('At most, each cutoff').fill('4000');
      await p.button('Save').tap();
      await p.button('Change Food').waitFor();
      await p.button('Next').tap();
      await title('What’s left to spend');
      assert.deepEqual(await p.app.locator('.total .free').allInnerTexts(), ['₱16,500\nleft to spend', '₱7,500\nleft to spend']);
      await still();
      await p.shot('money-form-total');
      await p.axe();
    });
    await step('money: then the app opens, with nothing spent yet', async () => {
      await p.button('Done').tap();
      await p.app.locator('h1').getByText('₱7,500', { exact: true }).waitFor();
      await p.app.getByText('Dec 23 to Jan 7', { exact: true }).waitFor();
      await p.app.getByText('Nothing yet this cutoff.').waitFor();
      await p.app.getByText('0 of 2 done').waitFor();
      assert.equal(await p.app.locator('header .line b').evaluate((el) => el.getBoundingClientRect().width), 0);
      await p.shot('money-start');
      await p.axe();
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'money', url: fresh.shellUrl }, async (p) =>
    step('money: works without a plan too', async () => {
      await p.button('Close').tap();
      await p.app.locator('h1').getByText('₱0', { exact: true }).waitFor();
      await p.button('Add an expense').tap();
      await p.app.getByLabel('How much?').fill('90');
      await p.app.getByLabel('How much?').press('Enter');
      await p.app.locator('h1').getByText('₱90', { exact: true }).waitFor();
      await p.app.getByText('spent so far').waitFor();
      await p.app.getByRole('button', { name: 'Plan your cutoffs', exact: false }).waitFor();
      await p.shot('money-no-plan');
      await p.axe();
      assert.deepEqual(p.errors, []);
    }),
  ),
  ...[{ size: { width: 320, height: 568 }, dark: true }, { size: { width: 834, height: 1100 } }, { size: { width: 1194, height: 720 }, dark: true }, { size: { width: 1440, height: 820 }, mouse: true }, { size: { width: 2328, height: 1130 }, mouse: true }].map((screen) =>
    visit({ block: 'money', ...screen }, async (p) =>
      step(`money: fits a screen of ${screen.size.width} by ${screen.size.height}`, async () => {
        const press = (at) => (screen.mouse ? at.click() : at.tap());
        const fits = async () => assert.equal(await p.frame().evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth))), 0);
        await p.app.locator('h1').getByText('₱10,151', { exact: true }).waitFor();
        await fits();
        await p.axe();
        await p.shot(`money-${screen.size.width}`);
        await press(p.button('Add an expense'));
        await p.app.getByLabel('How much?').fill('12345678.90');
        await p.app.getByLabel('What was it? (optional)').fill(`${'Extraordinarilylongword'.repeat(3)} and more`);
        await p.app.getByRole('radio', { name: 'Split' }).check();
        await fits();
        await p.axe();
        await p.shot(`money-${screen.size.width}-add`);
        await press(p.button('Save'));
        await p.app.locator('h1').getByText('over').waitFor();
        await fits();
        await p.axe();
        await press(p.button('Change my plan'));
        await fits();
        await press(p.button('Change bills'));
        await fits();
        await p.axe();
        await press(p.button('Change Internet'));
        await fits();
        assert.deepEqual(p.errors, []);
      }),
    ),
  ),
  ...[{}, { size: { width: 320, height: 568 }, dark: true }, { size: { width: 834, height: 1100 }, dark: true }, { size: { width: 1440, height: 820 }, mouse: true }, { size: { width: 2328, height: 1130 }, mouse: true }].map((screen) =>
    visit({ block: 'overview', ...screen }, async (p) =>
      step(`overview: both of them side by side, ${screen.size?.width ?? 390} wide`, async () => {
        const fits = async () => assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
        await p.app.locator('h1').getByText('₱2,910', { exact: true }).waitFor();
        assert.deepEqual(await p.app.locator('.card').evaluateAll((all) => all.map((el) => el.innerText.replace(/\n+/g, ' '))), ['Sam ₱850 spent ₱10,151 left to spend', 'Alex ₱2,060 spent ₱9,141 left to spend']);
        await p.app.locator('.owing').getByText('Alex owes Sam ₱130', { exact: true }).waitFor();
        assert.equal(await p.app.getByText('16,000', { exact: false }).count(), 0); // nobody's pay
        await fits();
        await p.axe();
        await p.shot(`overview-${screen.size?.width ?? 390}`);
        await (screen.mouse ? p.button('Previous cutoff').click() : p.button('Previous cutoff').tap());
        await p.app.getByText('Feb 25 to Mar 9', { exact: true }).waitFor();
        await p.app.getByText('Split, Sam paid · Settled').waitFor();
        await fits();
        await p.axe();
        assert.deepEqual(p.errors, []);
      }),
    ),
  ),
  visit({ block: 'overview', url: fresh.shellUrl }, async (p) =>
    step('overview: nothing yet', async () => {
      await p.app.getByText('No plan yet').nth(1).waitFor();
      await p.axe();
      assert.deepEqual(p.errors, []);
    }),
  ),
  /* ---------- My year ---------- */
  ...(() => {
    const year = (options, run) =>
      visit({ block: 'year', ...options }, (p) => {
        const press = (at) => (options.mouse ? at.click() : at.tap());
        const big = options.size?.width >= 800; // there's a menu, and a dashboard
        const from = (name) => press(p.app.locator('.menu').getByRole('button', { name, exact: true }));
        const lines = (at) => p.frame().evaluate((at) => [...document.querySelectorAll(at)].map((el) => el.innerText.replace(/\n+/g, ' | ')), at);
        return run(p, {
          lines,
          until: (at, want) => p.frame().waitForFunction(({ at, want }) => JSON.stringify([...document.querySelectorAll(at)].map((el) => el.innerText.replace(/\n+/g, ' | '))) === JSON.stringify(want), { at, want }).catch(async () => assert.deepEqual(await lines(at), want)),
          open: (name) => (big ? from(name) : press(p.app.locator('.cats button', { has: p.app.locator('small', { hasText: new RegExp(`^${name}$`) }) }))),
          back: () => (big ? from('Home') : press(p.button('Back'))),
          title: (name) => p.app.getByRole('heading', { name, exact: true }).waitFor(),
          goal: (name) => p.app.getByRole('button', { name: new RegExp(`^${name},`) }),
          big: (text) => p.app.locator('.now .big', { hasText: text }).waitFor(),
        });
      });
    return [
      year({}, async (p, { until, open, back, big, goal, lines, title }) => {
        await step('year: one line for each category, and nothing else', async () => {
          await until('.cats li', ['Gym | Session C is next', 'Money | Put away your savings', 'Trips | Book where to stay', 'Reading | Choose the next book', 'Career | Finish one lesson']);
          await p.app.getByText('Pack the gym bag the night before').waitFor(); // from Today's review
          assert.equal(await p.app.locator('.end, .goals, h2').count(), 0);
          await p.shot('year');
          await p.axe();
        });
        await step('year: a session with its exercises, and the weight of last time', async () => {
          await open('Gym');
          await title('Session C');
          await until('.lift .name', ['Leg press | 3 × 10–12 · last time 40 kg', 'Seated row | 3 × 10–12', 'Face pull | 2 × 12–15']);
          await p.shot('year-gym');
          await p.axe();
          await p.button('How to: Leg press').tap();
          await p.app.getByText('Push slowly, and come back slower.').waitFor();
          await p.app.getByText('Fri, Mar 5').waitFor();
          await p.shot('year-how');
          await p.axe();
          await p.button('Close').tap();
          const kilos = (name) => p.app.getByLabel(`${name}: kilos`);
          await p.button('Leg press: done').tap(); // the same weight as last time
          await p.app.locator('.lift.over').waitFor();
          assert.equal(await kilos('Leg press').inputValue(), '40');
          await kilos('Leg press').fill('42,5');
          await kilos('Leg press').press('Enter');
          await p.button('How to: Leg press').tap();
          await p.app.locator('#sheet').getByText('42.5 kg').waitFor();
          await p.button('Close').tap();
          await kilos('Seated row').fill('27.5'); // typed first, ticked after
          await p.button('Seated row: done').tap();
          await p.app.locator('.lift.over').nth(1).waitFor();
          assert.equal(await p.app.locator('.swap').count(), 0); // no changing sessions halfway
          await back();
          await p.app.getByText('Session C, halfway').waitFor();
          await open('Gym');
          assert.deepEqual([await kilos('Leg press').inputValue(), await kilos('Seated row').inputValue()], ['42.5', '27.5']);
        });
        await step('year: a finished session counts for the week, and can be taken back', async () => {
          await p.button('Finish session C').tap();
          await big('Session C done');
          await goal('Work out').getByText('3 of 3 days this week').waitFor();
          await p.shot('year-gym-done');
          await p.axe();
          await p.button('Undo').tap();
          await title('Session C');
          await goal('Work out').getByText('2 of 3 days this week').waitFor();
          await p.button('Finish session C').tap();
          await big('Session C done');
          await p.button('I played tennis').tap();
          await goal('Play sports').getByText('1 of 1 days this week').or(goal('Play sports').getByText('1 of 1 day this week')).waitFor();
          await back();
          assert.equal((await lines('.cats li'))[0], 'Gym | Session C done');
          assert.equal(await p.app.locator('.cats .got').count(), 1);
        });
        await step('year: tomorrow is a rest day, unless you want to go', async () => {
          await p.page.clock.fastForward('24:00:00');
          await p.app.getByText('Rest day, then session A').waitFor();
          await open('Gym');
          await big('Rest day');
          await p.shot('year-rest');
          await p.axe();
          await p.button('Go today anyway').tap();
          await title('Session A');
          await p.button('Session B').tap();
          await title('Session B');
          await p.button('Pulldown: done').tap();
          await p.app.locator('.lift.over').waitFor();
          await p.page.clock.fastForward('24:00:00');
          await p.app.getByText('You started session B on Thursday.').waitFor();
          await p.button('Count it').tap();
          await p.app.getByText('You started session', { exact: false }).waitFor({ state: 'hidden' });
          await big('Rest day');
          assert.deepEqual(p.errors, []);
        });
      }),
      year({}, async (p, { until, open, back, big, goal, title }) => {
        await step('year: today’s thing is done with one tap, or swapped for another', async () => {
          await open('Career');
          await big('Finish one lesson');
          await p.shot('year-career');
          await p.axe();
          await p.button('Done').tap();
          await p.app.locator('.now .done').waitFor();
          await goal('A new direction at work').getByText('2 of 3 steps').waitFor();
          await p.button('Undo').tap();
          await p.button('Something else').tap();
          assert.equal(await p.app.locator('.now .big').innerText() === 'Finish one lesson', false);
          const idea = await p.app.locator('.now .big').innerText();
          await p.app.locator('.now .big').tap(); // plan it for later instead
          assert.equal(await p.app.getByLabel('What is it?').inputValue(), idea);
          await p.button('Tomorrow').tap();
          await p.button('Save').tap();
          await goal('A new direction at work').getByText('1 of 4 steps').or(goal('A new direction at work').getByText('1 of 3 steps')).waitFor();
          await back();
          await open('Reading');
          await p.button('Read more: add 1').tap();
          await goal('Read more').getByText('3 of 24 books').waitFor();
          await p.app.locator('.now .done').waitFor();
          await p.shot('year-reading');
          await p.axe();
          await p.button('Undo').tap();
          await goal('Read more').getByText('2 of 24 books').waitFor();
          await big('Choose the next book');
          await back();
        });
        await step('year: money is the whole expenses app, with the savings goals under it', async () => {
          const left = (text) => p.app.locator('h1').getByText(text, { exact: true }).waitFor();
          await open('Money');
          await left('₱10,151');
          await p.shot('year-money');
          await p.axe();
          await p.button('Add an expense').tap();
          await p.app.getByLabel('How much?').fill('151');
          await p.app.getByRole('radio', { name: 'Food' }).check();
          await p.button('Save').tap();
          await left('₱10,000');
          await p.button('Change Food, ₱151').waitFor();
          await p.button('Settled').tap();
          await p.app.locator('.owing').waitFor({ state: 'hidden' });
          await p.button('Internet: paid').tap();
          await p.button('Savings: put away').tap();
          await p.app.getByText('1 of 1 done').waitFor();
          await p.button('Change my plan').tap();
          await p.app.locator('.plan h1').waitFor();
          await p.shot('year-money-plan');
          await p.axe();
          await p.button('Close').tap();
          await p.button('Add an expense').waitFor();
          await back();
          await p.app.getByText(/^₱[\d,.]+ left until Mar 24$/).waitFor();
          await p.shot('year-home-money');
        });
        await step('year: a savings goal, and its window', async () => {
          await open('Money');
          assert.equal(await p.app.getByRole('button', { name: /^Rainy day savings: / }).count(), 0); // it fills itself in
          await p.button('Joint savings: add an amount').tap();
          await p.app.getByLabel('How much?').fill('1500');
          await p.button('Save').tap();
          await goal('Joint savings').getByText('₱10,500 of ₱60,000').waitFor();
          await goal('Joint savings').tap();
          await p.app.getByText('You and Alex fill this one together.').waitFor();
          await p.button('Add a step').tap();
          await p.app.getByLabel('What is it?').fill('Open an account for it');
          await p.button('Save').tap();
          await goal('Joint savings').getByText('Next: Open an account for it').waitFor();
          await goal('Joint savings').tap();
          await p.shot('year-goal');
          await p.axe();
          await p.button('Remove Mar 10').tap();
          await goal('Joint savings').getByText('₱9,000 of ₱60,000').waitFor();
          await p.button('Undo').tap();
          await goal('Joint savings').getByText('₱10,500 of ₱60,000').waitFor();
          await goal('Rainy day savings').tap();
          await p.button('Which savings count?').tap();
          await p.app.getByRole('radio', { name: 'I’ll add it here myself' }).check();
          await p.button('Next').tap();
          await goal('Rainy day savings').getByText('₱0 of ₱30,000').waitFor();
          await p.button('Rainy day savings: add an amount').waitFor();
          assert.deepEqual(p.errors, []);
        });
        await step('year: a milestone, a reward, and a small party', async () => {
          await back();
          await open('Gym');
          await p.app.getByText('Milestones and rewards').tap();
          await p.button('Add a milestone').first().tap();
          assert.deepEqual(await p.app.locator('.choice label').allInnerTexts(), ['5 days', '25 days', '50 days', '100 days']);
          await p.app.getByLabel('Another number').fill('4');
          assert.equal(await p.app.locator('.choice input:checked').count(), 0);
          await p.button('A movie night').tap();
          await p.shot('year-milestone');
          await p.axe();
          await p.button('Save').tap();
          await p.app.locator('.fold').getByText('4 days', { exact: true }).waitFor();
          await p.axe();
          await p.button('Wednesday').tap(); // any way of logging it counts
          await back();
          await p.app.getByRole('button', { name: /^You reached 4 days!/ }).tap();
          await title('4 days!');
          await p.app.locator('.prize').getByText('A movie night').waitFor();
          await p.shot('year-party');
          await p.axe();
          await p.button('We celebrated').tap();
          await until('.end', []);
          assert.deepEqual(p.errors, []);
        });
      }),
      year({}, async (p, { open, back, big, goal, title }) => {
        const trip = (name) => p.app.getByRole('button', { name: new RegExp(`^${name},`) });
        await step('year: trips say what to book next, each with a checklist and a budget', async () => {
          await open('Trips');
          await big('Book where to stay');
          await trip('Island week').getByText('2 weeks to go · 1 of 4 ready').waitFor();
          await p.shot('year-trips');
          await p.axe();
          await p.button('Done').tap();
          await trip('Island week').getByText('2 of 4 ready').waitFor();
          await p.button('Undo').tap();
          await trip('Island week').getByText('1 of 4 ready').waitFor();
          await trip('Island week').tap();
          await title('Island week');
          await p.app.getByText('Mar 27 to Mar 30 · 2 weeks to go').waitFor();
          await p.app.getByText('1 of 4 ready').waitFor();
          await p.app.getByText('₱8,000 of ₱20,000').waitFor();
          await p.app.getByText('₱14,000 with everything on the list').waitFor();
          await p.app.getByText('₱9,000', { exact: true }).waitFor(); // joint savings
          await p.shot('year-trip');
          await p.axe();
          await p.button('Book where to stay: done').tap();
          await p.app.getByText('₱14,000 of ₱20,000').waitFor();
          await p.button('Add something').tap();
          await p.app.getByLabel('What needs to happen?').fill('Rent a scooter');
          await p.app.getByRole('radio', { name: 'Alex' }).check();
          await p.app.getByLabel('What does it cost? (optional)').fill('1,500');
          await p.shot('year-item');
          await p.axe();
          await p.button('Save').tap();
          await p.app.getByText('Alex · Sunday · ₱1,500').waitFor();
          await p.button('Change Rent a scooter').tap();
          await p.button('Remove this').tap();
          await p.button('Tap again to remove it').tap();
          await p.app.getByText('2 of 4 ready').waitFor();
          await p.button('Undo').tap();
          await p.app.getByText('2 of 5 ready').waitFor();
        });
        await step('year: a trip you took counts for the goal', async () => {
          await p.button('We went!').tap();
          await goal('Travel more together').getByText('1 of 3 trips').waitFor();
          assert.equal(await trip('Island week').count(), 0);
          await p.button('Undo').tap();
          await trip('Island week').waitFor();
          await goal('Travel more together').getByText('0 of 3 trips').waitFor();
        });
        await step('year: an idea becomes a trip, with a list that knows its days', async () => {
          await trip('The mountains').tap();
          await p.app.getByText('No month yet').waitFor();
          await p.button('Change').tap();
          await p.app.getByLabel('Which month?').selectOption('2027-05-01');
          await p.app.getByLabel('Budget for both of you (optional)').fill('12000');
          await p.shot('year-trip-change');
          await p.axe();
          await p.button('Save').tap();
          await p.app.getByText('May · 7 weeks to go').waitFor();
          await p.button('A hike').tap();
          await p.app.getByText('0 of 6 ready').waitFor();
          await p.app.getByText('Both · Mar 27').first().waitFor();
          await back();
          await p.button('Plan a trip').tap();
          await p.app.getByLabel('Where to?').fill('The old town');
          await p.button('Save').tap();
          await title('The old town');
          await back();
          await trip('The old town').waitFor();
          assert.deepEqual(p.errors, []);
        });
      }),
      year({ now: '2027-03-17T09:00:00+08:00' }, async (p, { until, title, big }) =>
        step('year: after a week away, what slipped is a short list', async () => {
          await p.button('Since Mar 10: 4 things').tap();
          await title('Welcome back');
          await until('.slip p:first-child', ['Gym', 'Finish one lesson', 'Book where to stay', 'Pack my bag the night before']);
          await p.shot('year-away');
          await p.axe();
          await p.button('Finish one lesson: today').tap();
          await p.button('Pack my bag the night before: let go').tap();
          await p.button('Undo').waitFor();
          await p.button('Book where to stay: no day for now').tap();
          await until('.slip p:first-child', ['Gym']);
          await p.button('Gym: today').tap();
          await title('Session C');
          assert.deepEqual(p.errors, []);
        }),
      ),
      year({ url: helped.shellUrl }, async (p, { open, back, big, goal }) =>
        step('year: without a gym plan, every bit of movement counts', async () => {
          const words = () => p.app.locator('#root').innerText();
          const harsh = /missed|behind|of 3|more days?|slipped/i;
          assert.equal(await p.app.getByRole('heading', { name: 'Start small' }).count(), 0); // no questions first
          await open('Gym');
          const first = await p.app.locator('.now .big').innerText();
          await p.shot('year-gentle');
          await p.axe();
          await p.button('Another idea').tap();
          assert.notEqual(await p.app.locator('.now .big').innerText(), first);
          assert.doesNotMatch(await words(), harsh);
          await p.button('I did it').tap();
          await big('You moved today');
          await goal('Work out').getByText('3 days this week').waitFor();
          await p.shot('year-gentle-done');
          await p.axe();
          assert.doesNotMatch(await words(), harsh);
          await goal('Work out').tap();
          assert.doesNotMatch(await p.app.locator('#sheet').innerText(), harsh);
          await p.button('Close').tap();
          await p.button('Choose it').tap();
          await p.button('A slow day off').tap();
          await p.button('Save').tap();
          await p.app.getByText('A slow day off').first().waitFor();
          await back();
          await open('Money');
          await goal('Rainy day savings').getByText('₱0 of ₱30,000').waitFor();
          await p.button('Savings: put away').tap(); // ticked in the expenses, counted for the goal
          await goal('Rainy day savings').getByText('₱2,500 of ₱30,000').waitFor();
          await back();
          assert.doesNotMatch(await words(), harsh);
          assert.deepEqual(p.errors, []);
        }),
      ),
      year({}, async (p, { open, back, goal, big, title }) => {
        const saves = (on) => p.page.evaluate((off) => (window.unsaved = off), !on);
        const sorry = async () => {
          await p.app.getByText("That didn't save. Try again.").waitFor();
          await p.page.clock.runFor(8000);
          await p.app.getByText("That didn't save. Try again.").waitFor({ state: 'hidden' });
        };
        const island = () => p.app.getByRole('button', { name: /^Island week,/ });
        await step('year: when Notion does not save, everything goes back and can be tried again', async () => {
          await saves(false);
          await open('Gym');
          await p.button('Leg press: done').tap();
          await sorry();
          assert.equal(await p.app.locator('.lift.over').count(), 0);
          await p.button('Finish session C').tap();
          await sorry();
          await title('Session C');
          await goal('Work out').getByText('2 of 3 days this week').waitFor();
          await back();
          await open('Career');
          await p.button('Done').tap();
          await sorry();
          await big('Finish one lesson');
          assert.equal(await p.app.locator('.now .done').count(), 0);
          await back();
          await open('Trips');
          await p.button('Plan a trip').tap();
          await p.app.getByLabel('Where to?').fill('The old town');
          await p.button('Save').tap();
          await sorry();
          assert.equal(await p.app.locator('main').getByText('The old town').count(), 0);
          await island().tap();
          await p.button('Book where to stay: done').tap();
          await sorry();
          await p.app.getByText('1 of 4 ready').waitFor();
          await p.app.getByText('₱8,000 of ₱20,000').waitFor();
          await p.button('We went!').tap();
          await sorry();
          await island().waitFor();
          await goal('Travel more together').getByText('0 of 3 trips').waitFor();
          await p.app.getByText('Milestones and rewards').tap();
          await p.button('Add a milestone').tap();
          await p.app.getByLabel('What do you get for it?').fill('A movie night');
          await p.button('Save').tap();
          await sorry();
          assert.equal(await p.app.locator('.fold li').count(), 0);
          await saves(true);
          await back();
          await open('Gym');
          await p.button('Leg press: done').tap();
          await p.app.locator('.lift.over').waitFor();
          await p.button('Finish session C').tap();
          await big('Session C done');
          await goal('Work out').getByText('3 of 3 days this week').waitFor();
        });
      }),
      year({ now: '2027-03-14T19:00:00+08:00' }, async (p, { open, back, title, goal }) =>
        step('year: the check-in on Sunday asks only about goals you began', async () => {
          await open('Reading');
          await p.button('Done').tap(); // so it has no next step
          await p.app.locator('.now .done').waitFor();
          await back();
          await p.app.getByRole('button', { name: /^Look back on your week/ }).tap();
          await p.app.locator('.weekly li').first().waitFor();
          assert.deepEqual(await p.app.locator('.weekly li > span:first-child').allInnerTexts(), ['Work out', 'Read more', 'Joint savings', 'A new direction at work']);
          await p.shot('year-week');
          await p.axe();
          await p.button('Next').tap();
          await p.app.getByLabel('What went well?').fill('Two mornings');
          await p.button('Next').tap();
          await p.app.getByLabel('What got in the way?').fill('Late nights');
          await p.button('Next').tap();
          await title('Read more');
          await p.app.locator('.ideas button').first().tap();
          await p.shot('year-ask');
          await p.axe();
          await p.button('Next').tap();
          await p.button('Back').tap();
          await p.app.getByLabel('The next small step').fill('Ask a friend for a good one');
          await p.button('Next').tap();
          await title('Agree on one number');
          await p.app.getByText('₱50,000').waitFor();
          await p.app.getByLabel('Your goal together').fill('55000');
          await p.shot('year-agree');
          await p.axe();
          await p.button('Next').tap();
          await title('Alex’s week ahead');
          await p.app.getByText('Sit next to me while I practise.').waitFor();
          await p.app.getByText('Play the first page slowly').waitFor();
          await p.shot('year-other');
          await p.axe();
          await p.button('Next').tap();
          await p.app.getByLabel('What matters most next week?').fill('Sleep first');
          await p.button('Next').tap();
          await title('That’s your week.');
          await p.button('Done').tap();
          await p.app.getByText('Sleep first').waitFor();
          assert.equal(await p.app.getByText('Look back on your week').count(), 0);
          await open('Reading');
          await goal('Read more').tap();
          await p.app.locator('#sheet').getByText('Ask a friend for a good one', { exact: true }).waitFor(); // going back changed the same step
          assert.equal(await p.app.locator('#sheet .task:not(.over)').count(), 1);
          await p.button('Close').tap();
          await back();
          await open('Money');
          await goal('Joint savings').getByText('₱9,000 of ₱55,000').waitFor();
          assert.deepEqual(p.errors, []);
        }),
      ),
      year({ url: fresh.shellUrl }, async (p) =>
        step('year: nothing in it yet', async () => {
          await p.app.getByText('No goals yet. Add them in Today.').waitFor();
          await p.shot('year-empty');
          await p.axe();
          assert.deepEqual(p.errors, []);
        }),
      ),
      year({ size: { width: 1440, height: 820 }, mouse: true }, async (p, { lines, open, goal, title }) => {
        const card = (name) => p.app.getByRole('region', { name, exact: true });
        const menu = (name) => p.app.locator('.menu').getByRole('button', { name, exact: true });
        await step('year: a big screen has a menu and a dashboard', async () => {
          assert.deepEqual(await lines('.menu button'), ['Home', 'Gym', 'Money', 'Trips', 'Reading', 'Career']);
          assert.equal(await menu('Home').getAttribute('aria-current'), 'page');
          assert.deepEqual(await lines('.today .name'), ['Session C is next | Gym', 'Put away your savings | Money', 'Book where to stay | Trips · Island week · Friday', 'Choose the next book | Reading · Mar 20', 'Finish one lesson | Career · From yesterday']);
          await card('Money').getByText('₱10,151').waitFor();
          await card('Money').getByText('About ₱725 a day until Mar 24').waitFor(); // as on the Money page
          await card('Next trip').getByText('1 of 4 ready').waitFor();
          assert.deepEqual(await lines('.goal .name b'), ['Read more', 'Rainy day savings', 'Joint savings', 'A new direction at work', 'Travel more together']);
        });
        await step('year: log and tick right from the dashboard', async () => {
          await p.button('Finish one lesson: done').click();
          await p.app.locator('.today .over').waitFor();
          await goal('A new direction at work').getByText('2 of 3 steps').waitFor();
          await p.button('Undo').click();
          await goal('A new direction at work').getByText('1 of 3 steps').waitFor();
          await p.button('Something else for Career').click();
          assert.equal(await p.app.locator('.today').getByText('Finish one lesson').count(), 0);
          await p.button('Read more: add 1').click();
          await goal('Read more').getByText('3 of 24 books').waitFor();
          await p.button('Wednesday').click();
          await p.button('Wednesday').and(p.app.locator('[aria-pressed="true"]')).waitFor();
          await p.button('Add an expense').click();
          await p.app.getByLabel('How much?').fill('151');
          await p.button('Save').click();
          await card('Money').getByText('₱10,000').waitFor();
          await goal('Joint savings').click();
          await p.app.getByText('You and Alex fill this one together.').waitFor();
          await p.button('Close').click();
        });
        await step('year: the menu stays, and a smaller window is the phone again', async () => {
          await p.button('Open Island week').click();
          await title('Island week');
          assert.equal(await menu('Trips').getAttribute('aria-current'), 'page');
          await menu('Money').click();
          await p.app.locator('.cutoff').waitFor();
          assert.equal(await p.button('Back').isVisible(), false);
          await menu('Home').click();
          await p.page.setViewportSize({ width: 600, height: 820 });
          await p.app.locator('.cats').waitFor();
          assert.equal(await p.app.locator('.menu, .board').count(), 0);
          await p.page.setViewportSize({ width: 1440, height: 820 });
          await p.app.locator('.board').waitFor();
          assert.deepEqual(p.errors, []);
        });
      }),
      ...[{ size: { width: 320, height: 568 }, dark: true }, { size: { width: 834, height: 1100 } }, { size: { width: 1194, height: 720 }, dark: true }, { size: { width: 1440, height: 820 }, mouse: true }, { size: { width: 2328, height: 1130 }, mouse: true }].map((screen) =>
        year(screen, async (p, { open, back, goal }) =>
          step(`year: fits a screen of ${screen.size.width} by ${screen.size.height}`, async () => {
            const press = (at) => (screen.mouse ? at.click() : at.tap());
            const good = async (name) => {
              assert.equal(await p.frame().evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth))), 0, name);
              await p.axe();
              await p.shot(`year-${name}-${screen.size.width}`);
            };
            await p.app.getByText('Session C is next').first().waitFor();
            await good('home');
            for (const name of ['Gym', 'Money', 'Trips', 'Career']) {
              await open(name);
              await p.app.locator('h1').waitFor();
              await good(name.toLowerCase());
              await back();
            }
            await open('Career');
            await press(goal('A new direction at work'));
            await press(p.button('Add a step'));
            await p.app.getByLabel('What is it?').fill(`${'Extraordinarilylongword'.repeat(4)} and more`);
            await press(p.button('Today'));
            await good('sheet');
            await press(p.button('Save'));
            await press(p.button('Something else'));
            await p.app.locator('.now').getByText('Extraordinarily', { exact: false }).waitFor();
            await good('long');
            await back();
            assert.deepEqual(p.errors, []);
          }),
        ),
      ),
    ];
  })(),
  /* ---------- My day ---------- */
  visit({ block: 'day' }, async (p) => {
    const list = () => p.app.locator('ol .thing').evaluateAll((all) => all.map((li) => `${li.querySelector('.name').innerText}${li.classList.contains('over') ? ' (done)' : ''}`));
    const next = () => p.app.getByLabel('Third thing for today');
    await step('day: shows today, what is left over and the habits', async () => {
      await p.app.getByText('1 of 2 done').waitFor();
      assert.equal(await p.app.locator('h1').innerText(), 'Wednesday');
      assert.deepEqual(await list(), ['Finish the workshop slides (done)', 'Call the venue']);
      assert.deepEqual(await p.app.locator('.left li > span').allInnerTexts(), ['Book the dentist\nFrom Monday']);
      await p.app.getByText('Yesterday you learned').waitFor();
      await p.app.getByText('An index is a sorted copy', { exact: false }).waitFor();
      assert.deepEqual(await p.app.locator('.habit p:first-child').allInnerTexts(), ['Work out', 'Read books', 'Build my savings']);
      assert.equal(await p.app.getByText('surf', { exact: false }).count(), 0);
      await p.shot('day');
      await p.axe();
    });
    await step('day: a third thing fills the list, and no more are asked for', async () => {
      await next().fill('Write one page');
      await p.button('Add it').waitFor();
      await next().press('Enter');
      await p.app.getByText('1 of 3 done').waitFor();
      assert.deepEqual(await list(), ['Finish the workshop slides (done)', 'Call the venue', 'Write one page']);
      assert.equal(await p.app.locator('#next').isVisible(), false);
      assert.equal(await p.button('Do Book the dentist today').count(), 0);
    });
    await step('day: tick, untick and tick again', async () => {
      const circle = p.button('Write one page: done');
      await circle.tap();
      await p.app.getByText('2 of 3 done').waitFor();
      assert.equal(await circle.getAttribute('aria-pressed'), 'true');
      await circle.tap();
      await p.app.getByText('1 of 3 done').waitFor();
      await circle.tap();
      await p.button('Call the venue: done').tap();
      await p.app.getByText('All done').waitFor();
      await p.shot('day-all-done');
      await p.axe();
    });
    await step('day: rename one, move it to tomorrow, and undo', async () => {
      await p.button('Change Call the venue').tap();
      await p.app.getByLabel('What it is').fill('Call both venues');
      await p.axe();
      await p.button('Save').tap();
      await p.button('Change Call both venues').tap();
      await p.button('Move to tomorrow').tap();
      await said(p, 'Moved to tomorrow');
      assert.equal((await list()).length, 2);
      await p.button('Undo').tap();
      await p.app.getByText('All done').waitFor();
    });
    await step('day: let go of what is left over, and undo', async () => {
      await p.button('Let go of Book the dentist').tap();
      await said(p, 'Let go');
      assert.equal(await p.app.locator('.left').isVisible(), false);
      await p.button('Undo').tap();
      await p.app.getByText('From Monday').waitFor();
    });
    await step('day: log a habit, and undo', async () => {
      await p.button('Work out: log today').tap();
      await said(p, 'Work out: logged');
      await p.app.getByRole('img', { name: 'Work out: done today' }).waitFor();
      await p.app.getByRole('img', { name: '3 of 3 days this week' }).waitFor();
      await p.button('Undo').tap();
      await p.button('Work out: log today').waitFor();
      await p.button('Build my savings: add an amount').tap();
      await p.app.getByLabel('Amount (₱)').fill('500');
      await p.button('Save').tap();
      await said(p, 'Build my savings: +₱500');
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'day', now: '2027-03-10T21:30:00+08:00' }, async (p) => {
    const ask = (text) => p.app.getByRole('heading', { name: text, level: 1 }).waitFor();
    await step('day: in the evening, the look back moves to the top', async () => {
      await p.app.locator('.end.ready').waitFor();
      const [end, first] = await Promise.all(['.end', '#things'].map((at) => p.app.locator(at).boundingBox()));
      assert.ok(end.y < first.y);
      await p.shot('day-evening');
      await p.axe();
    });
    await step('day: what you learned is saved, and kept while you look around', async () => {
      await p.app.locator('.end').tap();
      await ask('What did you learn today?');
      await p.button('Skip').waitFor();
      await p.app.locator('textarea').fill('Ask the question first, then show the answer.');
      await p.shot('day-learned');
      await p.axe();
      await p.button('Next').tap();
      await ask('Did you do this today?');
      await p.button('Back').tap();
      assert.equal(await p.app.locator('textarea').inputValue(), 'Ask the question first, then show the answer.');
      await p.button('Next').tap();
      await p.button('Work out: log today').tap();
      await p.app.getByRole('img', { name: 'Work out: done today' }).waitFor();
      await p.axe();
      await p.button('Next').tap();
      assert.equal(await p.app.locator('#toast').isVisible(), false);
    });
    await step('day: decide what happens to what is not done', async () => {
      await ask('What about this one?');
      const pick = (name) => p.button(`${name}: Call the venue`);
      const on = async () => (await p.app.locator('.sort button').evaluateAll((all) => all.filter((b) => b.ariaPressed === 'true').map((b) => b.innerText))).join();
      await pick('Tomorrow').tap();
      assert.equal(await on(), 'Tomorrow');
      await pick('Let go').tap();
      assert.equal(await on(), 'Let go');
      await pick('Let go').tap();
      assert.equal(await on(), '');
      await pick('Done').tap();
      assert.equal(await on(), 'Done');
      await pick('Tomorrow').tap();
      assert.equal(await on(), 'Tomorrow');
      await p.shot('day-left');
      await p.axe();
      await p.button('Next').tap();
    });
    await step('day: the day ends with what you did', async () => {
      await ask('That’s Wednesday.');
      const said = await p.app.locator('.step section').evaluateAll((all) => all.map((s) => [...s.querySelectorAll('h2, .answer')].map((e) => e.innerText).join(': ')));
      assert.deepEqual(said, ['You finished: Finish the workshop slides', 'You kept up: Work out', 'You learned: Ask the question first, then show the answer.', 'Waiting for tomorrow: Call the venue: Pick up the cake', 'Days you wrote something']);
      await p.app.getByRole('img', { name: '3 of 7 days this week' }).waitFor();
      await p.shot('day-end');
      await p.axe();
      await p.button('Good night').tap();
      await p.app.getByText('Today you learned').waitFor();
      assert.equal(await p.app.locator('.end.ready').count(), 0);
    });
    await step('day: changing what you learned changes the same note', async () => {
      await p.app.locator('.end').tap();
      await p.app.locator('textarea').fill('Questions first.');
      await p.button('Close').tap();
      await p.app.locator('.end').getByText('Questions first.').waitFor();
      await p.app.locator('.end').tap();
      await p.button('Next').tap();
      await p.app.getByRole('img', { name: '3 of 7 days this week' }).waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'day', url: fresh.shellUrl }, async (p) =>
    step('day: starts empty, and takes three things in a row', async () => {
      await p.app.getByText('None yet.', { exact: false }).waitFor();
      await p.shot('day-empty');
      await p.axe();
      const field = p.app.locator('#next');
      for (const [ask, name] of [['What matters most today?', 'One'], ['What else matters?', 'Two'], ['One more, if you can', 'Three']]) {
        assert.equal(await field.getAttribute('placeholder'), ask);
        await field.fill(name);
        await field.press('Enter');
      }
      await p.app.getByText('0 of 3 done').waitFor();
      assert.deepEqual(await p.app.locator('ol .name').allInnerTexts(), ['One', 'Two', 'Three']);
      assert.deepEqual(p.errors, []);
    }),
  ),
  visit({ block: 'day', now: '2027-03-11T01:30:00+08:00', dark: true }, async (p) =>
    step('day: after midnight it is still the same day, until 4', async () => {
      await p.app.getByText('1 of 2 done').waitFor();
      assert.equal(await p.app.locator('h1').innerText(), 'Wednesday');
      await p.app.locator('.end.ready').waitFor();
      await p.shot('day-dark');
      await p.axe();
      await p.app.locator('#next').fill('Half a thou');
      await p.page.clock.runFor(3 * 3600e3);
      await p.app.getByRole('heading', { name: 'Thursday', level: 1 }).waitFor();
      assert.equal(await p.app.locator('#next').inputValue(), 'Half a thou');
      assert.deepEqual(await p.app.locator('ol .name').allInnerTexts(), ['Pick up the cake']);
      assert.deepEqual(await p.app.locator('.left li > span').allInnerTexts(), ['Call the venue\nFrom Wednesday', 'Book the dentist\nFrom Monday']);
    }),
  ),
  visit({ block: 'day', size: { width: 320, height: 568 }, now: '2027-03-10T21:30:00+08:00' }, async (p) =>
    step('day: fits the smallest phones', async () => {
      await p.app.getByText('1 of 2 done').waitFor();
      const wide = () => p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(await wide(), 0);
      await p.shot('day-small');
      await p.app.locator('.end').tap();
      for (let i = 0; i < 3; i++) {
        assert.equal(await wide(), 0);
        await p.app.locator('.pill.strong').tap();
      }
      assert.equal(await wide(), 0);
    }),
  ),
  /* ---------- Second Brain ---------- */
  visit({ block: 'brain' }, async (p) => {
    /** Read in one go, because the list is drawn again whenever Notion sends something. */
    const list = (name) => p.frame().evaluate((name) => [...document.querySelectorAll('.lists > div')].filter((group) => group.querySelector('h3').textContent === name).flatMap((group) => [...group.querySelectorAll('.name')].map((el) => el.innerText)), name);
    const needs = (text) => p.app.locator('.needs').getByText(text, { exact: true }).waitFor();
    const add = () => p.app.getByRole('textbox', { name: 'Add a task' });
    await step('brain: says what needs you, and when', async () => {
      await needs('3 tasks today, 2 ideas to review, and 3 notes to sort.');
      await p.app.getByText('This week’s goal').waitFor();
      assert.deepEqual(await list('Today'), ['Renew the library card\nFrom Jan 20', 'Book the dentist\nFrom Monday', 'Call the venue']);
      assert.deepEqual(await list('Next 7 days'), ['Pick up the cake\nTomorrow', 'Practise the talk once more\nMonday']);
      assert.deepEqual(await list('Waiting on'), ['Feedback on the draft report']);
      assert.deepEqual(await list('Later'), ['Plan the summer trip\nMay 1', 'Someday: learn to surf']);
      assert.deepEqual(await p.app.locator('.side section').allInnerTexts(), ['Studying\nClear writing\nCourse\nModule 2 · Databases\nModule\nOpen the Playbook', 'Deadlines\nGroup presentation\nMar 19\nPortfolio page\nApr 30']);
      await p.shot('brain');
      await p.axe();
    });
    await step('brain: a tick stays in view, and a second tap takes it back', async () => {
      await p.button('Call the venue: done').tap();
      await needs('2 tasks today, 2 ideas to review, and 3 notes to sort.');
      await p.app.getByText('1 of 3 done today').waitFor();
      // Notion doesn't send it any more, and it's still here.
      await p.page.waitForTimeout(600);
      assert.equal(await p.button('Call the venue: done').getAttribute('aria-pressed'), 'true');
      await p.shot('brain-ticked');
      await p.axe();
      await p.button('Call the venue: done').tap();
      await needs('3 tasks today, 2 ideas to review, and 3 notes to sort.');
      await p.button('Feedback on the draft report: done').tap();
      assert.deepEqual(await list('Waiting on'), ['Feedback on the draft report']);
      await p.button('Feedback on the draft report: done').tap();
    });
    await step('brain: a task is one line, for today unless you say so', async () => {
      assert.equal(await p.button('Tomorrow').count(), 0);
      await add().fill('Buy a notebook');
      assert.equal(await p.button('Today').getAttribute('aria-pressed'), 'true');
      await p.shot('brain-adding');
      await p.axe();
      await add().press('Enter');
      await needs('4 tasks today, 2 ideas to review, and 3 notes to sort.');
      assert.ok((await list('Today')).includes('Buy a notebook'));
      assert.equal(await add().inputValue(), '');
      await add().fill('Return the book');
      await p.button('Tomorrow').tap();
      await p.button('Add it').tap();
      await add().fill('Visit the museum');
      await p.app.locator('.adder').getByLabel('Another day').fill('2027-03-20');
      await p.app.locator('.adder').getByText('Sat, Mar 20').waitFor();
      await p.axe();
      await p.button('Add it').tap();
      await add().fill('Reply from the school');
      await p.button('Waiting on someone').tap();
      assert.equal(await p.button('No day').getAttribute('aria-pressed'), 'true');
      await p.button('Add it').tap();
      await p.app.getByText('Reply from the school').waitFor();
      assert.deepEqual(await list('Next 7 days'), ['Pick up the cake\nTomorrow', 'Return the book\nTomorrow', 'Practise the talk once more\nMonday']);
      assert.deepEqual(await list('Waiting on'), ['Feedback on the draft report', 'Reply from the school']);
      assert.ok((await list('Later')).includes('Visit the museum\nMar 20'));
    });
    await step('brain: change a task, give it a day, and take a removal back', async () => {
      await p.button('Change Someday: learn to surf').tap();
      await p.app.getByLabel('What it is').fill('Book a surf lesson');
      await sheet(p).getByRole('button', { name: 'Today' }).tap();
      await p.shot('brain-task');
      await p.axe();
      await p.button('Save').tap();
      assert.ok((await list('Today')).includes('Book a surf lesson'));
      await p.button('Change Feedback on the draft report').tap();
      assert.equal(await sheet(p).getByRole('button', { name: 'Waiting on someone' }).getAttribute('aria-pressed'), 'true');
      await sheet(p).getByRole('button', { name: 'Waiting on someone' }).tap();
      await sheet(p).getByRole('button', { name: 'Tomorrow' }).tap();
      await p.button('Save').tap();
      assert.ok((await list('Next 7 days')).includes('Feedback on the draft report\nTomorrow'));
      await p.button('Change Call the venue').tap();
      await p.button('Remove').tap();
      assert.ok(!(await list('Today')).includes('Call the venue'));
      await p.button('Undo').tap();
      assert.ok((await list('Today')).includes('Call the venue'));
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'brain' }, async (p) => {
    const title = (name) => p.app.getByRole('heading', { name, exact: true }).waitFor();
    const opened = (count) => p.page.waitForFunction((count) => window.opened === count, count);
    await step('brain: review asks first, and Got it works once you checked', async () => {
      await p.app.getByRole('button', { name: /^Review 2 ideas/ }).tap();
      await title('What does a p-value tell you?');
      assert.equal(await p.button('Got it').count(), 0);
      await p.shot('brain-question');
      await p.axe();
      await p.button('Show answer').tap();
      await p.shot('brain-answer');
      await p.axe();
      await p.button('Got it').tap();
      await p.button('Show answer').tap();
      await p.button('Not yet').tap();
      await title('You remembered 1 of 2.');
      await p.button('Done').tap();
      assert.equal(await p.app.getByText('to review', { exact: false }).count(), 0);
    });
    await step('brain: sort suggests the topic, and a concept comes back for review', async () => {
      await p.app.getByRole('button', { name: /^Sort 3 notes/ }).tap();
      await title('Lecture 4');
      assert.equal(await p.button('Databases').getAttribute('aria-pressed'), 'true');
      await p.shot('brain-sort');
      await p.axe();
      await p.button('Open note').tap();
      await opened(1);
      await p.button('Next').tap();
      await title('An index is a sorted copy of a column, so lookups skip the full scan.');
      assert.ok(await p.app.getByRole('radio', { name: 'Concept' }).isChecked());
      await p.app.getByText('It comes back for review.', { exact: false }).waitFor();
      await p.button('Databases').tap();
      await p.button('Next').tap();
      await title('This one has no title');
      await p.button('Archive it').tap();
      await title('All sorted.');
      await p.button('Undo').tap();
      await p.button('Done').tap();
      await p.app.locator('.needs').getByText('3 tasks today and 1 note to sort.', { exact: true }).waitFor();
    });
    await step('brain: a new note opens in Notion, and a course’s note is linked to it', async () => {
      await p.button('New note').tap();
      await opened(2);
      await p.app.locator('.needs').getByText('3 tasks today and 2 notes to sort.', { exact: true }).waitFor();
      await p.app.getByRole('button', { name: /^Module 2/ }).tap();
      await p.shot('brain-course');
      await p.axe();
      await sheet(p).getByRole('button', { name: 'New note' }).tap();
      await opened(3);
      await p.app.getByRole('button', { name: /^Sort 3 notes/ }).tap();
      await p.app.locator('.asked').getByText('Module 2 · Databases', { exact: false }).waitFor();
      await p.button('Close').tap();
    });
    await step('brain: a note Notion won’t open from here is still waiting', async () => {
      await p.frame().evaluate(() => (window.refuse = true));
      await p.button('New note').tap();
      await said(p, 'Your note is ready');
      await p.frame().evaluate(() => (window.refuse = false));
      await p.button('Open').tap();
      await opened(5);
      await p.app.getByRole('button', { name: /^Sort 4 notes/ }).waitFor();
    });
    await step('brain: finish a course, undo, and open the Playbook and a project', async () => {
      await p.app.getByRole('button', { name: /^Clear writing/ }).tap();
      await p.button('Mark as complete').tap();
      assert.equal(await p.app.getByRole('button', { name: /^Clear writing/ }).count(), 0);
      await p.button('Undo').tap();
      await p.app.getByRole('button', { name: /^Clear writing/ }).waitFor();
      await p.button('Open the Playbook').tap();
      await opened(6);
      await p.app.getByRole('button', { name: /^Group presentation/ }).tap();
      await opened(7);
      assert.deepEqual(p.errors, []);
    });
  }),
  ...[['2027-03-14T19:00:00+08:00', 'your week', 'this', 'next'], ['2027-03-15T08:00:00+08:00', 'last week', 'last', 'this']].map(([now, which, that, following]) =>
    visit({ block: 'brain', now }, async (p) =>
      step(`brain: looks back on ${which}, and sets a goal`, async () => {
        const title = (name) => p.app.getByRole('heading', { name, exact: true }).waitFor();
        await p.app.getByRole('button', { name: `Look back on ${which}` }).tap();
        await title(`You wrote down 3 things ${that} week.`);
        await p.shot(`brain-week-${that}`);
        await p.axe();
        await p.button('Next').tap();
        await p.app.locator('textarea').fill('Slow joins');
        await p.button('Next').tap();
        await p.button('Skip').tap();
        await title(`What’s your one goal for ${following} week?`);
        await p.app.locator('textarea').fill('Explain two ideas');
        await p.button('Next').tap();
        await title('Your week is closed.');
        await p.button('Done').tap();
        assert.equal(await p.app.getByText('Look back on', { exact: false }).count(), 0);
        await p.app.getByText(`${following === 'next' ? 'Next' : 'This'} week’s goal`).waitFor();
        await p.app.getByText('Explain two ideas').waitFor();
        assert.deepEqual(p.errors, []);
      }),
    ),
  ),
  visit({ block: 'brain', url: fresh.shellUrl }, async (p) =>
    step('brain: quiet when nothing needs you', async () => {
      await p.app.getByText('Nothing needs you right now.').waitFor();
      await p.app.getByText('Nothing here yet. Write down the first thing on your mind.').waitFor();
      assert.equal(await p.app.locator('.side > *').count(), 0);
      await p.shot('brain-empty');
      await p.axe();
      assert.deepEqual(p.errors, []);
    }),
  ),
  ...[{ size: { width: 320, height: 568 } }, { size: { width: 834, height: 1100 }, dark: true }, { size: { width: 1194, height: 720 } }, { size: { width: 1440, height: 820 }, mouse: true }, { size: { width: 2328, height: 1130 }, mouse: true, dark: true }].map((screen) =>
    visit({ block: 'brain', ...screen }, async (p) =>
      step(`brain: fits a screen of ${screen.size.width} by ${screen.size.height}`, async () => {
        const press = (at) => (screen.mouse ? at.click() : at.tap());
        const fits = async () => assert.equal(await p.frame().evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth))), 0);
        await p.app.locator('main:not(.opening) .end').first().waitFor();
        await fits();
        await p.axe();
        await p.shot(`brain-${screen.size.width}`);
        const [tasks, side] = [await p.app.locator('.tasks').boundingBox(), await p.app.locator('.side').boundingBox()];
        if (screen.size.width >= 720) assert.ok(side.x > tasks.x + tasks.width && Math.abs(side.y - tasks.y) < 1, 'side by side');
        else assert.ok(side.y > tasks.y + tasks.height, 'one below the other');
        await p.app.getByRole('textbox', { name: 'Add a task' }).fill(`${'Extraordinarilylongword'.repeat(4)} and then some more`);
        await fits();
        await p.axe();
        await press(p.button('Add it'));
        await fits();
        await press(p.app.getByRole('button', { name: /^Change Extra/ }));
        await fits();
        await p.axe();
        await press(p.button('Cancel'));
        await press(p.app.getByRole('button', { name: /^Sort 3 notes/ }));
        await fits();
        await p.axe();
        await p.shot(`brain-${screen.size.width}-sort`);
        assert.deepEqual(p.errors, []);
      }),
    ),
  ),
  /* ---------- Playbook ---------- */
  visit({ block: 'playbook' }, async (p) => {
    const next = p.app.locator('.end.ready');
    const part = (name) => p.app.locator(`.tile[aria-label^="${name}"]`);
    const heading = (text) => p.app.locator('h1').getByText(text, { exact: true }).waitFor();
    await step('Playbook opens on the next thing to learn, and says what comes after it', async () => {
      await next.getByText('When do you use padding and when margin?').waitFor();
      assert.deepEqual(await p.app.locator('.after button').allInnerTexts(), ['Then review First pages', 'Then practice Colors and layout']);
      assert.deepEqual(await p.app.locator('.tile').evaluateAll((all) => all.map((t) => t.getAttribute('aria-label'))), ['Lessons: 1 of 4 finished', 'Practice: Code and exercises', 'Review: 1 due', 'Plan: Milestones and your project']);
      assert.equal(await p.app.locator('.quarters .on').count(), 1);
      await p.app.getByText('Finish the phone version of the menu').waitFor();
      assert.equal(await p.app.getByText('Tick what I know').count(), 0);
      await p.axe();
      await p.shot('playbook-home');
    });
    await step('a lesson warms up, teaches one thing at a time, and remembers what was clear', async () => {
      await next.tap();
      await heading('What do you remember about “Rules flow down”?');
      assert.equal(await p.button('Got it').count(), 0);
      await p.button('Show answer').tap();
      await p.app.getByText('everything inside follows').waitFor();
      await p.axe();
      await p.button('Got it').tap();
      await heading('When do you use padding and when margin?');
      await p.button('Show answer').tap();
      await p.shot('playbook-question');
      await p.button('Not yet').tap();
      await heading('You want space between two boxes with a background. What do you use?');
      await p.axe();
      await p.shot('playbook-choices');
      await p.app.locator('.option', { hasText: 'margin' }).tap();
      await p.app.getByText('Right.', { exact: true }).waitFor();
      assert.equal(await p.app.locator('div.option').count(), 3);
      await p.app.getByText('It’s a line around the box').waitFor();
      await p.axe();
      await p.button('Next').tap();
      await heading('1 step done.');
      await p.app.getByText('3 of 4 in “Boxes”').waitFor();
      await p.app.getByText('What wasn’t clear comes back next time.').waitFor();
      await p.axe();
      await p.button('Keep going').tap();
      await p.button('Show answer').tap();
      await p.button('Got it').tap();
      await heading('You’ve read this chapter.');
      await p.app.getByText('Now do it yourself: 1 thing to practice.').waitFor();
      await p.button('Next chapter').tap();
      await heading('Layout');
      await p.button('Start').tap();
      await heading('Flex for a row');
      await p.shot('playbook-idea');
    });
    await step('"Show me" opens an example, its pictures, the usual mistake and the source', async () => {
      assert.equal(await p.app.getByText('Watch out').isVisible(), false);
      await p.app.locator('summary', { hasText: 'Show me' }).tap();
      await p.app.getByText('Watch out').waitFor();
      await p.app.getByLabel('What width.js prints').getByText('260').waitFor();
      assert.equal(await p.app.locator('.points .hide').textContent(), 'nav points at the links. menu points at the links. footer points at the address.');
      await p.button('MDN: Flexbox').waitFor();
      await p.axe();
      await p.shot('playbook-show-me');
      await p.button('Got it').tap();
      await p.app.locator('summary', { hasText: 'Show me' }).tap();
      assert.deepEqual(await p.app.locator('.change .new').allInnerTexts(), ['laptop\t2']);
      await p.axe();
      await p.button('Not clear yet').tap();
      await heading('Contrast before color');
      await p.button('Got it').tap();
      await p.app.getByLabel('page.css', { exact: true }).waitFor();
      await p.button('Show answer').tap();
      await p.button('Got it').tap();
      await p.app.getByText('3 of 4 in “Layout”').waitFor();
      await p.button('Done').tap();
      // You do what you've just read first, and then you go on.
      await next.getByText('style.css').waitFor();
      await p.button('Then read Start with the small screen').waitFor();
    });
    await step('a module shows its steps, and a tick can be taken back', async () => {
      await part('Lessons').tap();
      await p.app.getByRole('button', { name: /^Colors and layout/ }).tap();
      await p.app.getByText('8 of 15 steps').waitFor();
      await p.app.locator('summary', { hasText: '2. Layout' }).tap();
      await p.app.getByRole('checkbox', { name: 'Check the contrast of every color you used.' }).tap();
      await p.app.getByText('9 of 15 steps').waitFor();
      await p.app.locator('summary', { hasText: '3. When it breaks' }).tap();
      await p.button('I know all of this: When it breaks').tap();
      await p.app.getByText('11 of 15 steps').waitFor();
      await p.button('Undo').tap();
      await p.app.getByText('9 of 15 steps').waitFor();
      // The chapters you opened stay open.
      assert.equal(await p.app.locator('.group[open]').count(), 2);
      await p.axe();
      await p.shot('playbook-module');
    });
    await step('an exercise has a hint and a worked answer, only when you ask', async () => {
      await p.app.getByRole('button', { name: /^Check the contrast of every color/ }).tap();
      await p.app.getByText('Every pair of colors reaches 4.5 to 1.').waitFor();
      assert.equal(await p.app.getByText('too faint').isVisible(), false);
      await p.app.locator('summary', { hasText: 'Give me a hint' }).tap();
      await p.app.locator('summary', { hasText: 'Show a worked answer' }).tap();
      await p.app.getByText('too faint').waitFor();
      await p.axe();
      await p.shot('playbook-exercise');
      await p.button('Close').tap();
    });
    await step('code opens big enough to copy from, and counts once you typed it', async () => {
      await p.app.locator('summary', { hasText: '1. Boxes' }).tap();
      await p.app.getByRole('button', { name: /^style\.css/ }).tap();
      await heading('Type this yourself');
      await p.button('Copy style.css').waitFor();
      await p.axe();
      await p.shot('playbook-code');
      await p.button('I typed it').tap();
      await p.button('Close').tap();
      await p.app.getByText('10 of 15 steps').waitFor();
    });
    await step('links between lessons work, and a site is opened by Notion', async () => {
      await p.button('First pages').tap();
      await heading('First pages');
      await p.button('Back').tap();
      await heading('Colors and layout');
      await p.app.getByRole('button', { name: /^MDN: CSS layout/ }).tap();
      // The shell asks first, as Notion does. Saying no is fine, and needs no message.
      const ask = p.page.getByRole('dialog', { name: /Open external link/ });
      await ask.waitFor();
      assert.equal(await p.page.evaluate(() => window.outside), 'https://developer.mozilla.org/en-US/docs/Web/CSS');
      await ask.getByText('Cancel').dispatchEvent('click');
      await ask.waitFor({ state: 'detached' });
      assert.equal(await p.app.locator('dialog[open]').count(), 0);
      // Notion can also refuse a site. Then you get the address to copy.
      await p.frame().evaluate(() => (window.refuse = true));
      await p.app.getByRole('button', { name: /^MDN: CSS layout/ }).tap();
      await ask.getByText('Cancel').dispatchEvent('click');
      assert.equal(await p.app.getByLabel('Address').inputValue(), 'https://developer.mozilla.org/en-US/docs/Web/CSS');
      await p.axe();
      await p.shot('playbook-link');
      await p.app.locator('dialog[open]').getByRole('button', { name: 'Close' }).tap();
      await p.frame().evaluate(() => (window.refuse = false));
      await p.button('Home').tap();
      await heading('Playbook');
    });
    await step('practice keeps what you ticked in its place until you leave', async () => {
      await part('Practice').tap();
      // The layout chapter isn't read yet, so what belongs to it waits.
      await p.app.getByRole('checkbox', { name: 'wide.css' }).waitFor({ state: 'hidden' });
      await p.app.locator('summary', { hasText: 'After the next chapters' }).getByText('2').waitFor();
      await p.button('Back').tap();
      await next.getByText('Start with the small screen').waitFor();
      await next.tap();
      await heading('What do you remember about “Flex for a row”?');
      await p.button('Show answer').tap();
      await p.button('Got it').tap();
      await heading('Start with the small screen');
      await p.button('Got it').tap();
      await heading('You’ve read this chapter.');
      await p.button('See the practice').tap();
      const left = p.app.locator('.ticks').nth(1).locator('li');
      assert.equal(await left.count(), 2);
      await p.app.getByRole('checkbox', { name: 'wide.css' }).tap();
      await p.app.getByText('1 to do').waitFor();
      assert.equal(await left.count(), 2);
      await p.app.getByRole('checkbox', { name: '20 minutes of CSS' }).tap();
      await p.axe();
      await p.shot('playbook-practice');
      await p.button('Back').tap();
      await part('Practice').tap();
      assert.equal(await left.count(), 1);
      assert.equal(await p.app.getByRole('checkbox', { name: '20 minutes of CSS' }).getAttribute('aria-checked'), 'true');
      await p.button('Back').tap();
    });
    await step('a review asks again what you missed, and then comes back later', async () => {
      await part('Review').tap();
      await p.axe();
      await next.tap();
      await p.button('Show answer').tap();
      await p.button('Not yet').tap();
      for (let i = 0; i < 5; i++) {
        await p.button('Show answer').tap();
        await p.button('Got it').tap();
      }
      await heading('You still know it.');
      await p.app.getByText('It comes back on March 31.').waitFor();
      await p.button('Done').tap();
      await p.app.getByText('Nothing is due').waitFor();
      await p.app.getByText('First pages comes back on March 31.').waitFor();
    });
    /** Answers whatever is asked, on purpose right or wrong. */
    const answer = async (right) => {
      const pick = p.app.locator('button.option', { hasText: right ? 'margin' : 'border' });
      await p.button('Show answer').or(pick).tap();
      await p.button(right ? 'Got it' : 'Not yet').or(p.button('Next')).tap();
    };
    await step('a quiz says what is worth another look, and that comes back', async () => {
      await p.app.getByRole('button', { name: /^Quick quiz/ }).tap();
      for (let i = 0; i < 5; i++) await answer(i > 0);
      await heading('You knew 4 of 5.');
      assert.equal(await p.app.locator('.step li button').count(), 1);
      await p.axe();
      await p.button('Done').tap();
      const missed = p.app.getByRole('button', { name: /^Go over what you missed/ });
      const count = Number((await missed.innerText()).match(/\d+/)[0]);
      assert.ok(count === 1 || count === 2, `${count} missed`);
      await missed.tap();
      for (let i = 0; i < count; i++) await answer(true);
      await heading(`You knew ${count} of ${count}.`);
      await p.button('Done').tap();
      assert.equal(await missed.count(), 0);
    });
    await step('something that broke is solved one question at a time', async () => {
      await p.app.getByRole('button', { name: /^Fix a broken pipeline/ }).tap();
      await p.app.getByLabel('This morning’s change', { exact: true }).waitFor();
      await p.shot('playbook-case');
      await p.button('Look into it').tap();
      await p.app.locator('.option', { hasText: 'What changed since yesterday' }).tap();
      await p.button('Next').tap();
      await p.button('Show answer').tap();
      await p.button('Got it').tap();
      await p.app.getByText('So it doesn’t come back').waitFor();
      await p.axe();
      await p.button('Done').tap();
      await heading('You knew 1 of 1.');
      await p.button('Done').tap();
      await p.app.getByText('You’ve solved them all. Try one again').waitFor();
    });
    await step('an interview question shows what a strong answer has in it', async () => {
      await p.app.getByRole('button', { name: /^Interview practice/ }).tap();
      await p.button('Show answer').tap();
      await p.app.getByText('Says how it was tested').waitFor();
      await p.axe();
      await p.shot('playbook-interview');
      await p.button('Got it').tap();
      await p.button('Done').tap();
      await p.app.getByText('1 question, three at a time').waitFor();
    });
    const RIGHT = { 'Which tag is for': '<h1>', 'What does a link': 'An href', 'What does someone hear': 'Its alt text', 'A picture takes': 'A smaller file', 'What puts boxes': 'display: flex', 'Where is the space': 'Padding', 'Gray words': 'Too little contrast' };
    const WRONG = /^\d?\s*(<title>|A class|Its size|A second picture|color: red|Border|A missing link)$/;
    const choose = async (right) => {
      const ask = await p.app.locator('#ask').innerText();
      const [, words] = Object.entries(RIGHT).find(([start]) => ask.startsWith(start));
      await p.app.locator('button.option', right ? { hasText: words } : { hasText: WRONG }).tap();
    };
    await step('exam practice says why right away, asks again, and sends you back to the idea', async () => {
      await p.app.getByRole('button', { name: /^Web basics/ }).tap();
      await p.app.getByText('0 of 7 questions right so far').waitFor();
      await p.axe();
      await p.shot('playbook-exam');
      await next.tap();
      for (let i = 0; i < 7; i++) {
        await p.app.getByText(new RegExp(`^${i + 1} of 7, `)).waitFor();
        await choose(i > 0);
        await p.app.getByText(i ? 'Right.' : 'Not quite.', { exact: true }).waitFor();
        await p.button('Next').tap();
      }
      await p.app.getByText(/^Once more, /).waitFor();
      await choose(true);
      await p.button('Next').tap();
      await heading('6 of 7 right.');
      assert.ok((await p.app.locator('.step li button').count()) >= 1);
      await p.axe();
      await p.shot('playbook-exam-again');
      await p.button('Done').tap();
      await p.app.getByText('6 of 7 questions right so far').waitFor();
    });
    await step('a full exam waits for you when you close it, and says what is still open', async () => {
      await p.button('Start the clock').tap();
      await p.app.getByText('10 minutes left').waitFor();
      await choose(true);
      await p.axe();
      await p.shot('playbook-exam-sit');
      await p.button('Next').tap();
      await p.button('Next').tap();
      await choose(false);
      await p.button('Close').tap();
      await p.app.getByText('You’re at 2 of 6, with 10 minutes left.').waitFor();
      await p.button('Go on').tap();
      // It opens at the first one without an answer.
      await p.app.getByText(/^2 of 6, /).waitFor();
      await p.button('To the end').tap();
      await heading('4 questions still open.');
      await p.axe();
      await p.app.getByRole('button', { name: 'Question 4' }).tap();
      await choose(true);
      await p.button('Next').tap();
      await choose(true);
      await p.button('Next').tap();
      await choose(true);
      await p.button('Finish').tap();
      await heading('1 question still open.');
      await p.button('See my result').tap();
      await heading('4 of 6 right.');
      assert.equal(await p.app.locator('.scores li').count(), 2);
      await p.axe();
      await p.shot('playbook-exam-result');
      await p.button('Go over the mistakes').tap();
      await p.app.getByText(/^1 of 2, /).waitFor();
      await p.button('Close').tap();
      await p.app.getByText('March 10').waitFor();
      await p.app.getByText('4 of 6', { exact: true }).waitFor();
    });
    await step('the exam ends when the time is up', async () => {
      await p.button('Start the clock').tap();
      await choose(true);
      await p.page.clock.runFor(9 * 60_000);
      await p.app.getByText('1 minute left').waitFor();
      await p.page.clock.runFor(61_000);
      await heading('Time’s up.');
      await p.button('See my result').tap();
      await heading('1 of 6 right.');
      await p.button('Done').tap();
      await p.app.getByText('Your best').waitFor();
      await p.axe();
      await p.button('Back').tap();
    });
    await step('the log is saved even when you close it halfway', async () => {
      await p.button('Look back on the week').tap();
      await p.app.getByLabel('Learned').fill('Flex and gap');
      await p.button('Next').tap();
      await p.app.getByLabel('Stuck on').fill('Centering');
      await p.axe();
      await p.button('Close').tap();
      await p.button('Change this week’s log').tap();
      assert.equal(await p.app.getByLabel('Learned').inputValue(), 'Flex and gap');
      await p.button('Next').tap();
      assert.equal(await p.app.getByLabel('Stuck on').inputValue(), 'Centering');
      await p.button('Next').tap();
      await p.app.getByLabel('One goal').fill('Put it online');
      await p.app.getByLabel('Hours you studied this week').fill('5.5');
      await p.button('Save').tap();
      await heading('That’s your week.');
      await p.button('Done').tap();
      await p.app.getByText('Put it online').waitFor();
      await p.button('Back').tap();
      assert.equal(await p.app.locator('.quarters .on').count(), 3);
    });
    await step('the plan shows where you are, and its pages can be read and ticked', async () => {
      await part('Plan').tap();
      await p.app.getByText('You’re at M02, Colors and layout.').waitFor();
      await p.app.getByRole('checkbox', { name: 'Your site looks right on a phone.' }).tap();
      // It stays where it was until you leave.
      await p.app.locator('.ticks [aria-checked="true"]').waitFor();
      await p.axe();
      await p.shot('playbook-plan');
      await p.button('How to use this').tap();
      assert.equal(await p.app.locator('table').count(), 0);
      await p.axe();
      await p.button('Back').tap();
      await p.button('Milestones').tap();
      await p.app.locator('[aria-checked="true"]').nth(1).waitFor();
      await p.app.getByRole('checkbox', { name: /^Online/ }).waitFor();
      await p.axe();
      await p.button('Home').tap();
    });
    await step('looking something up finds it in the lessons, the code and the word list', async () => {
      await p.app.locator('.seek').tap();
      await p.app.locator('summary', { hasText: 'Host' }).tap();
      await p.app.getByText('A computer that keeps your site').waitFor();
      await p.app.getByLabel('Look up').fill('textContent');
      await p.app.getByText('2 found').waitFor();
      await p.axe();
      await p.shot('playbook-look');
      await p.app.getByRole('button', { name: /Change the words/ }).tap();
      await heading('Change the words, not the page');
      await p.button('Close').tap();
      assert.equal(await p.app.getByLabel('Look up').inputValue(), 'textContent');
      await p.app.getByLabel('Look up').fill('zzzz');
      await p.app.getByText('Nothing found. Try a shorter word.').waitFor();
      await p.button('Back').tap();
    });
    await step('finishing the module says so in your list, and holds the next one until then', async () => {
      await part('Lessons').tap();
      await p.app.getByRole('button', { name: /^Colors and layout/ }).tap();
      await p.button('I can do this').tap();
      await p.app.getByText('The next modules build on this one.').waitFor();
      await p.axe();
      await p.button('Yes, I can').tap();
      await p.app.getByText('It comes back on March 17, April 9 and June 8, so it stays with you.').waitFor();
      await p.app.getByText('Next module: A little script.').waitFor();
      await p.button('Done').tap();
      await p.app.getByText('Finished on March 10. Next review on March 17.').waitFor();
      await p.button('Home').tap();
      await next.getByText('Names for values').waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'playbook', url: fresh.shellUrl }, async (p) =>
    step('Playbook starts from nothing, and lets you tick what you already know', async () => {
      await p.button('Tick what I know').tap();
      await p.app.locator('h1').getByText('Colors and layout').waitFor();
      await p.app.locator('summary', { hasText: '1. Boxes' }).tap();
      await p.button('I know all of this: Boxes').tap();
      await p.app.getByText('4 of 15 steps').waitFor();
      await p.button('Back').tap();
      await p.app.locator('.end.ready').getByText('style.css').waitFor();
      assert.equal(await p.app.getByText('Done some of this already?').count(), 0);
      await p.axe();
      assert.deepEqual(p.errors, []);
    }),
  ),
  visit({ block: 'playbook', now: '2027-03-14T20:00:00+08:00' }, async (p) =>
    step('a review that waited a few days goes first', async () => {
      await p.app.locator('.end.ready').getByText('First pages').waitFor();
      await p.app.getByRole('button', { name: /^Then read When do you use padding/ }).waitFor();
    }),
  ),
  visit({ block: 'playbook', size: { width: 1200, height: 800 }, mouse: true }, async (p) => {
    const heading = (text) => p.app.locator('h1').getByText(text, { exact: true }).waitFor();
    const wide = async () => assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await step('on a MacBook Playbook uses the room it has', async () => {
      const [card, week] = await Promise.all(['.end.ready', '.quarters'].map((at) => p.app.locator(at).boundingBox()));
      assert.ok(week.x > card.x + card.width, 'the week stands next to the card');
      await wide();
      await p.axe();
      await p.shot('playbook-mac-home');
    });
    await step('a whole lesson works from the keyboard', async () => {
      await p.app.locator('.end.ready').click();
      await heading('What do you remember about “Rules flow down”?');
      const keys = () => p.app.locator('.keys').innerText();
      assert.match(await keys(), /Enter\s+Show answer/);
      await p.page.keyboard.press('Enter');
      await p.app.getByText('everything inside follows').waitFor();
      assert.match(await keys(), /Enter\s+Got it\s+→\s+Not yet/);
      await p.axe();
      await p.page.keyboard.press('Enter');
      await heading('When do you use padding and when margin?');
      await p.page.keyboard.press('ArrowLeft');
      await heading('What do you remember about “Rules flow down”?');
      await p.page.keyboard.press('Enter');
      await p.page.keyboard.press('Enter');
      await p.page.keyboard.press('Enter');
      await p.page.keyboard.press('ArrowRight');
      await heading('You want space between two boxes with a background. What do you use?');
      const margin = (await p.app.locator('.option').allInnerTexts()).findIndex((text) => text.includes('margin')) + 1;
      await p.page.keyboard.press(String(margin));
      await p.app.getByText('Right.', { exact: true }).waitFor();
      assert.match(await keys(), /Enter\s+Next\s+←/);
      await p.page.keyboard.press('Enter');
      await heading('1 step done.');
      await p.page.keyboard.press('Escape');
      await heading('Playbook');
      await p.app.locator('.end.ready').getByText('When do you use padding and when margin?').waitFor();
    });
    await step('the down arrow opens "Show me"', async () => {
      await p.app.locator('.seek').click();
      await p.app.getByLabel('Look up').fill('flex for a row');
      await p.app.getByRole('button', { name: /Flex for a row/ }).click();
      await heading('Flex for a row');
      assert.match(await p.app.locator('.keys').innerText(), /↓\s+Show me/);
      await p.page.keyboard.press('ArrowDown');
      await p.app.getByText('Watch out').waitFor();
      await wide();
      await p.axe();
      await p.shot('playbook-mac-idea');
      await p.page.keyboard.press('Escape');
      await p.button('Back').click();
    });
    await step('typing in the log is never taken for a shortcut', async () => {
      await p.app.locator('.tile[aria-label^="Review"]').click();
      await p.button('Look back on the week').click();
      await p.app.getByLabel('Learned').pressSequentially('One');
      for (const key of ['Enter', 'ArrowLeft', 'ArrowRight']) await p.page.keyboard.press(key);
      await p.app.getByLabel('Learned').pressSequentially('Two');
      assert.equal(await p.app.getByLabel('Learned').inputValue(), 'One\nTwo');
      await p.button('Close').click();
      await p.button('Back').click();
    });
    await step('every big screen fits, with real tables', async () => {
      for (const part of ['Lessons', 'Practice', 'Review', 'Plan']) {
        await p.app.locator(`.tile[aria-label^="${part}"]`).click();
        await wide();
        await p.axe();
        await p.shot(`playbook-mac-${part.toLowerCase()}`);
        if (part !== 'Plan') await p.button('Back').click();
      }
      await p.button('How to use this').click();
      await p.app.getByRole('columnheader', { name: 'Where' }).waitFor();
      await p.axe();
      // Turning the iPad, or making the window small, brings the cards back.
      await p.page.setViewportSize({ width: 600, height: 800 });
      await p.app.locator('.cards').waitFor();
      assert.equal(await p.app.locator('table').count(), 0);
      assert.deepEqual(p.errors, []);
    });
  }),
  visit({ block: 'playbook', size: { width: 820, height: 1100 }, dark: true }, async (p) =>
    step('Playbook fits an iPad, also in the dark', async () => {
      const tops = await p.app.locator('.tile').evaluateAll((all) => all.map((t) => t.getBoundingClientRect().top));
      assert.equal(new Set(tops).size, 1, 'four tiles in a row');
      await p.axe();
      await p.shot('playbook-ipad-home');
      await p.app.locator('.tile[aria-label^="Lessons"]').tap();
      await p.app.getByRole('button', { name: /^Colors and layout/ }).tap();
      await p.app.locator('summary', { hasText: '2. Layout' }).tap();
      await p.axe();
      await p.app.getByRole('button', { name: /^Flex for a row/ }).tap();
      await p.app.locator('summary', { hasText: 'Show me' }).tap();
      await p.axe();
      await p.shot('playbook-ipad-show-me');
      await p.button('Close').tap();
      await p.app.locator('summary', { hasText: '1. Boxes' }).tap();
      await p.app.getByRole('button', { name: /^style\.css/ }).tap();
      assert.equal(await p.app.locator('.keys').isVisible(), false);
      await p.axe();
      await p.shot('playbook-ipad-code');
      assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    }),
  ),
  visit({ block: 'playbook', size: { width: 320, height: 568 }, dark: true }, async (p) =>
    step('Playbook fits the smallest iPhone', async () => {
      const fits = async (where) => assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, where);
      await fits('home');
      await p.axe();
      await p.shot('playbook-small-home');
      for (const part of ['Lessons', 'Practice', 'Review', 'Plan']) {
        await p.app.locator(`.tile[aria-label^="${part}"]`).tap();
        await fits(part);
        if (part === 'Lessons') {
          await p.app.getByRole('button', { name: /^Colors and layout/ }).tap();
          for (const group of ['1. Boxes', '2. Layout', '3. When it breaks']) await p.app.locator('summary', { hasText: group }).tap();
          await fits('module');
          for (const idea of ['Flex for a row', 'Start with the small screen']) {
            await p.app.getByRole('button', { name: new RegExp(`^${idea}`) }).tap();
            await p.app.locator('summary', { hasText: 'Show me' }).tap();
            await fits(idea);
            await p.button('Close').tap();
          }
          await p.app.getByRole('button', { name: /^You want space/ }).tap();
          await p.button('I don’t know').tap();
          await fits('choices');
          await p.button('Close').tap();
          await p.app.getByRole('button', { name: /^wide\.css/ }).tap();
          await fits('code');
          await p.axe();
          await p.shot('playbook-small-code');
          await p.button('Close').tap();
          await p.button('Home').tap();
        } else if (part === 'Plan') {
          await p.button('How to use this').tap();
          await fits('page');
        } else await p.button('Back').tap();
      }
    }),
  ),
];
try {
  await Promise.all(visits);
} finally {
  await browser.close();
  for (const shell of shells) process.kill(-shell.pid);
}
console.log(`\n${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
