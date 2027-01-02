/**
 * Drives the block in a phone-sized browser, inside Notion's own test shell with sample data.
 * Needs Playwright and Chromium. Screenshots go to e2e/output.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { NOTES, standIn } from './brain.mjs';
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
const ready = await startShell('--bind-page', 'guide.home=00000000-0000-4000-8000-0000000000e1');
/** The same block for someone who has nothing in it yet. */
const fresh = await startShell('--bind-data-source', 'today.resolutions=empty_resolutions.json', '--bind-data-source', 'dates.dates=empty_dates.json', ...['day.resolutions', 'day.tasks', 'day.notes', 'brain.notes', 'brain.topics', 'brain.courses', 'brain.helper', 'playbook.progress', 'answers.first_plan', 'answers.second_plan', 'answers.first_goals', 'answers.second_goals'].flatMap((key) => ['--bind-data-source', `${key}=empty_${key.split('.')[1].replace(/^(first|second)_/, '').replace('goals', 'resolutions')}.json`]));
/** The journal with a photo helper. Nothing is really there: each visit answers for it. */
const HELPER = 'https://helper.example/photo';
/** And Second Brain with its own helper. That one runs for real, in brain.mjs, with made-up notes behind it. */
const BRAIN = 'https://helper.example/brain';
const helped = await startShell('--bind-data-source', 'answers.second_plan=unfinished_plan.json', { VITE_PHOTO_HELPER: HELPER, VITE_BRAIN_HELPER: BRAIN });
const NAMES = { guide: 'Start here', dates: 'Our dates', day: 'My day', brain: 'Second Brain', playbook: 'Playbook', answers: 'Our answers' };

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

/** Second Brain with its helper, and a way to close and open it again. */
const brain = (options, run) =>
  visit({ block: 'brain', url: helped.shellUrl, ...options }, async (p) => {
    const helper = await standIn(p, BRAIN);
    // Only the app starts again. What it saved is still in Notion.
    p.reopen = async () => {
      const pick = async (from, to) => {
        await p.page.getByRole('button', { name: from }).last().dispatchEvent('click');
        await p.page.getByText(to, { exact: true }).last().dispatchEvent('click');
      };
      await pick(/Second Brain/, 'Today');
      await p.app.getByRole('heading', { name: 'On track', exact: false }).or(p.app.locator('.row')).first().waitFor();
      await pick(/Today/, 'Second Brain');
      await p.app.locator('main:not(.opening) .tile').first().waitFor();
    };
    await p.app.locator('main:not(.opening) .tile').first().waitFor();
    await run(p, helper);
  });
const tile = (p, name) => p.app.locator(`.tile[aria-label^="${name}"]`);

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
  brain({}, async (p) => {
    await step('brain: Home has five parts, and points at the next one', async () => {
      await tile(p, 'Review: 2 cards due').waitFor();
      assert.deepEqual(await p.app.locator('.tile').evaluateAll((all) => all.map((t) => t.getAttribute('aria-label'))), ['Write: A note, or one line', 'Notes: 11 notes, 3 to sort', 'Review: 2 cards due', 'Ask: 40 of 300 credits used', 'Progress: Module 2 of 5']);
      assert.equal(await p.app.locator('.tile.ready').count(), 1);
      assert.match(await p.app.locator('.home .block').first().innerText(), /This week\s+0 of 4/);
      await p.app.getByText('Read one query plan without help').waitFor();
      await p.shot('brain');
      await p.axe();
    });
    await step('brain: remember asks first, and shows the answer after', async () => {
      await tile(p, 'Review').tap();
      await p.app.locator('.end', { hasText: 'Remember 2 ideas' }).waitFor();
      assert.deepEqual(await p.app.locator('.after li').allInnerTexts(), ['Then sort 3 notes', 'Then explain one idea']);
      await p.shot('brain-review');
      await p.axe();
      await p.app.locator('.end').tap();
      await p.app.getByRole('heading', { name: 'What does a p-value tell you?' }).waitFor();
      assert.equal(await p.app.getByText('How surprising', { exact: false }).count(), 0);
      assert.equal(await p.button('Got it').isVisible(), false);
      await p.shot('brain-question');
      await p.axe();
      await p.button('Show answer').tap();
      await p.app.getByText('How surprising', { exact: false }).waitFor();
      await p.shot('brain-answer');
      await p.button('Got it').tap();
      await p.button('Show answer').tap();
      await p.button('Not yet').tap();
      await p.app.getByRole('heading', { name: 'You remembered 1 of 2.' }).waitFor();
      await p.button('Done').tap();
      await p.app.locator('.end', { hasText: 'Sort 3 notes' }).waitFor();
    });
    await step('brain: sort suggests the topic, and a sentence becomes a question', async () => {
      await p.button('Home').tap();
      await tile(p, 'Write').tap();
      await p.app.getByLabel('What did you learn?').fill('A query plan reads from the inside out.');
      await p.button('From Module 2 · Databases').tap();
      await p.button('Save').tap();
      await said(p, 'Saved to Module 2 · Databases');
      await p.button('Home').tap();
      await tile(p, 'Review: 4 notes to sort').tap();
      await p.app.locator('.end').tap();
      await p.app.getByRole('heading', { name: 'A query plan reads from the inside out.' }).waitFor();
      assert.equal(await p.button('Databases').getAttribute('aria-pressed'), 'true');
      assert.equal(await p.button('Next').isDisabled(), true); // nothing is guessed about what it is
      await p.app.getByRole('radio', { name: 'Concept' }).check();
      await p.app.getByText('It comes back as a card.', { exact: false }).waitFor();
      await p.shot('brain-sort');
      await p.axe();
      await p.button('Next').tap();
      await p.app.getByRole('heading', { name: 'What question does this answer?' }).waitFor();
      assert.equal(await p.app.getByRole('textbox', { name: 'Your answer' }).inputValue(), 'A query plan reads from the inside out.');
      await p.app.getByRole('textbox', { name: 'Question' }).fill('How do you read a query plan?');
      await p.shot('brain-card');
      await p.axe();
      await p.button('Save').tap();
      // Back skips the question that has its answer now.
      await p.app.getByRole('heading', { name: 'Lecture 4' }).waitFor();
      await p.button('Back').tap();
      await p.app.getByRole('heading', { name: 'How do you read a query plan?' }).waitFor();
      await p.button('Next').tap();
      await p.app.getByRole('radio', { name: 'Session' }).check();
      await p.button('Next').tap();
      await p.app.getByRole('heading', { name: 'An index is a sorted copy', exact: false }).waitFor();
      assert.equal(await p.app.getByRole('radio', { name: 'Concept' }).isChecked(), true);
      await p.button('Next').tap();
      await p.button('Skip').tap();
      await p.app.getByRole('heading', { name: 'This one has no title' }).waitFor();
      await p.button('Archive it').tap();
      await p.app.getByRole('heading', { name: 'All sorted.' }).waitFor();
      await p.button('Undo').tap();
      await p.button('Back').tap();
      await p.button('Archive it').tap();
      await p.button('Done').tap();
      // One idea was explained this week, so that is all.
      await p.app.getByText('You’re all caught up').waitFor();
      await p.app.getByText('The next idea comes back on Mar 14').waitFor();
      await p.shot('brain-done');
      await p.axe();
      await p.button('Home').tap();
      await tile(p, 'Review: All caught up').waitFor();
      assert.match(await p.app.locator('.home .block').first().innerText(), /2 of 4/);
    });
    await step('brain: notes by topic and course, and change a card', async () => {
      await tile(p, 'Notes: 11 notes').tap();
      await p.shot('brain-notes');
      await p.axe();
      await p.button('Topics').tap();
      await p.app.getByRole('button', { name: /^No topic yet/ }).waitFor();
      await p.app.getByRole('button', { name: /^Databases/ }).tap();
      assert.deepEqual(await p.app.locator('.find h2').allInnerTexts(), ['Ideas', 'Open questions', 'Notes']);
      await p.shot('brain-topic');
      await p.axe();
      await p.app.getByRole('button', { name: /^How do you read a query plan/ }).tap();
      await p.app.getByText('A query plan reads from the inside out.').waitFor();
      await p.button('Change the card').tap();
      await p.app.getByRole('textbox', { name: 'Your answer' }).fill('From the inside out.');
      await p.button('Save').tap();
      await p.app.getByText('From the inside out.', { exact: true }).waitFor();
      await p.button('Open in Notion').tap();
      await p.page.waitForFunction(() => window.opened === 1);
      await p.button('Back').tap();
      await p.app.getByRole('heading', { name: 'Databases', level: 1 }).waitFor();
      await p.button('Back').tap();
      await p.button('Courses').tap();
      await p.app.getByRole('button', { name: /^Module 2 · Databases/ }).tap();
      await p.app.getByRole('button', { name: /^Lecture 4/ }).waitFor();
      await p.button('Back').tap();
      await p.axe();
    });
    await step('brain: find by any word, as you type', async () => {
      const box = p.app.getByLabel('Search your notes');
      await box.fill('joins slow');
      assert.deepEqual(await p.app.locator('.find li .name').evaluateAll((all) => all.map((b) => b.firstChild.textContent)), ['Week of 2027-03-01', 'Lecture 3: How joins work']);
      await p.shot('brain-find');
      await box.fill('nothing like this');
      await p.app.getByText('Nothing with those words', { exact: false }).waitFor();
      await box.fill('');
      await p.app.getByRole('button', { name: /^Lecture 4/ }).waitFor({ state: 'detached' });
      await p.button('Home').tap();
    });
    await step('brain: finish a course, undo, and start the next', async () => {
      await tile(p, 'Progress').tap();
      await p.app.getByRole('heading', { name: '7 ideas' }).waitFor();
      await p.app.getByText('1 of 3 class notes explained').waitFor();
      await p.app.getByText('1 idea, 1 of 3 reviews passed').waitFor({ state: 'detached' });
      await p.app.getByText('2 ideas, 5 of 6 reviews passed').waitFor();
      await p.app.getByRole('img', { name: '1 finished, 1 in progress, 3 to go' }).waitFor();
      await p.shot('brain-progress');
      await p.axe();
      await p.button('Finish Module 2 · Databases').tap();
      await p.app.getByRole('img', { name: '2 finished, 0 in progress, 3 to go' }).waitFor();
      await p.button('Undo').tap();
      await p.app.getByRole('img', { name: '1 finished, 1 in progress, 3 to go' }).waitFor();
      await p.button('Start Module 3 · Statistics').tap();
      await p.button('Finish Module 3 · Statistics').waitFor();
      await p.app.getByText('Start something else').tap();
      await p.button('Start Rotation with the data team').waitFor();
      await p.app.getByRole('button', { name: /^Statistics/ }).tap();
      await p.app.getByRole('heading', { name: 'Statistics', level: 1 }).waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  brain({}, async (p, helper) => {
    const title = () => p.app.getByLabel('What did you learn?');
    const lines = () => p.app.locator('.writing .row-of').evaluateAll((all) => all.map((row) => [row.className.replace('row-of ', ''), row.querySelector('textarea').value].join(': ')));
    const added = () => Object.entries(helper.bodies).filter(([id]) => !(id in NOTES)).map(([, text]) => text);
    await step('brain: write a whole note, with headings, lists and to-dos', async () => {
      await tile(p, 'Write').tap();
      assert.equal(await p.button('Save').isDisabled(), true);
      await title().fill('Indexes');
      await title().press('Enter');
      await p.page.keyboard.type('# When to add one\nA column you join on\n- saves reading the table\ncosts space\n\n[] try it on orders');
      assert.deepEqual(await lines(), ['head: When to add one', 'text: A column you join on', 'list: saves reading the table', 'list: costs space', 'todo: try it on orders']);
      await p.shot('brain-writing');
      await p.axe();
      await p.button('From Module 2 · Databases').tap();
    });
    await step('brain: a line can be split, joined and turned into something else', async () => {
      const box = p.app.getByLabel('The note, line 2');
      await box.evaluate((el) => (el.focus(), el.setSelectionRange(8, 8)));
      await p.page.keyboard.press('Enter');
      assert.deepEqual((await lines()).slice(1, 3), ['text: A column', 'text:  you join on']);
      await p.page.keyboard.press('Backspace');
      assert.equal((await lines())[1], 'text: A column you join on');
      assert.equal(await p.frame().evaluate(() => document.activeElement.selectionStart), 8);
      await p.button('To-do').tap();
      assert.equal((await lines())[1], 'todo: A column you join on');
      await p.page.keyboard.press('Home');
      await p.page.keyboard.press('Backspace');
      assert.equal((await lines())[1], 'text: A column you join on');
    });
    await step('brain: a draft is still there after Notion closes the app', async () => {
      await p.button('Home').tap();
      await tile(p, 'Write: 1 draft').waitFor();
      assert.equal(await p.app.locator('.tile.ready').innerText().then((t) => t.split('\n')[0]), 'Write');
      await p.reopen();
      await tile(p, 'Write: 1 draft').tap();
      assert.equal(await title().inputValue(), 'Indexes');
      assert.equal((await lines()).length, 5);
      assert.equal(await p.button('From Module 2 · Databases').getAttribute('aria-pressed'), 'true');
    });
    await step('brain: saves the page first, and then its text', async () => {
      await p.button('Save').tap();
      await said(p, 'Saved to Module 2 · Databases');
      await p.app.getByText('Saving the text…').waitFor({ state: 'detached' });
      assert.equal(await title().inputValue(), '');
      assert.deepEqual(added(), ['## When to add one\n\nA column you join on\n\n- saves reading the table\n- costs space\n- [ ] try it on orders']);
      await p.button('Home').tap();
      await tile(p, 'Write: A note, or one line').waitFor();
      await tile(p, 'Notes: 12 notes, 4 to sort').tap();
      await p.app.getByRole('button', { name: /^Indexes/ }).tap();
      await p.app.getByRole('heading', { name: 'When to add one' }).waitFor();
      await p.button('Back').tap();
      await p.button('Home').tap();
    });
    await step('brain: without a connection the text waits here, and goes once', async () => {
      await tile(p, 'Write').tap();
      helper.options.offline = true;
      await title().fill('Left joins');
      await title().press('Enter');
      await p.page.keyboard.type('They keep the left side.');
      await p.button('Save').tap();
      await p.app.getByText('Its text isn’t in Notion yet. It’s safe here.').waitFor();
      await p.shot('brain-unsent');
      await p.axe();
      await p.button('Home').tap();
      await tile(p, 'Write: 1 draft').waitFor();
      helper.options.offline = false;
      // It goes by itself the next time the app opens.
      await p.reopen();
      await tile(p, 'Write: A note, or one line').waitFor();
      assert.deepEqual(added().slice(1), ['They keep the left side.']);
      p.errors.length = 0; // the connection that was cut on purpose
    });
    await step('brain: one line is enough, and Undo takes it back', async () => {
      await tile(p, 'Write').tap();
      await title().fill('One line');
      await p.button('Save').tap();
      await p.button('Undo').tap();
      await p.button('Home').tap();
      await tile(p, 'Notes: 13 notes, 5 to sort').waitFor();
      await tile(p, 'Write').tap();
      await p.app.getByLabel('The note, line 1').fill('No title here');
      await p.button('Save').tap();
      await p.button('Home').tap();
      await tile(p, 'Notes: 14 notes').tap();
      await p.app.getByRole('button', { name: /^No title here/ }).waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  brain({}, async (p, helper) => {
    const LECTURE = Object.keys(NOTES)[0];
    const part = () => p.app.getByRole('textbox', { name: 'This part' });
    await step('brain: read a whole note, with everything in it', async () => {
      await tile(p, 'Notes').tap();
      await p.app.getByRole('button', { name: /^Lecture 3/ }).tap();
      await p.app.getByRole('heading', { name: 'Which rows stay' }).waitFor();
      await p.app.getByRole('cell', { name: 'Customers without orders' }).waitFor();
      await p.shot('brain-reading');
      assert.equal(await p.app.locator('pre').innerText(), 'select c.name, o.total\nfrom customers c\nleft join orders o on o.customer_id = c.id');
      assert.equal(await p.app.getByText('Often the column on the right has no index', { exact: false }).isVisible(), false);
      await p.app.getByText('Why is my left join slow?').tap();
      assert.equal(await p.app.getByText('Often the column on the right has no index', { exact: false }).isVisible(), true);
      await p.shot('brain-note');
      await p.axe();
    });
    await step('brain: tap a line, change it, and nothing else moves', async () => {
      const before = helper.bodies[LECTURE];
      await p.app.getByText('Full join: every row from both').tap();
      await p.shot('brain-edit');
      await p.axe();
      await part().fill('Full join: every row from both <tables>');
      await p.button('Save').tap();
      await said(p, 'Saved');
      await p.app.getByText('Full join: every row from both <tables>').waitFor();
      assert.equal(helper.bodies[LECTURE], before.replace('every row from both', 'every row from both \\<tables>'));
      // Bold words keep their signs, and nothing is sent when nothing changed.
      const calls = helper.calls.length;
      await p.app.getByText('only rows with a match', { exact: false }).tap();
      assert.equal(await part().inputValue(), '**Inner join:** only rows with a match');
      await p.button('Save').tap();
      await said(p, 'Saved');
      assert.equal(helper.calls.length, calls);
    });
    await step('brain: a to-do ticks at once, and goes back when it can’t be saved', async () => {
      const box = p.app.getByRole('checkbox', { name: 'Turn it into a left join' });
      await box.tap();
      assert.equal(await box.getAttribute('aria-checked'), 'true');
      await p.page.waitForFunction(() => true);
      for (let i = 0; i < 50 && !helper.bodies[LECTURE].includes('- [x] Turn it'); i++) await p.page.waitForTimeout(20);
      assert.ok(helper.bodies[LECTURE].includes('- [x] Turn it into a left join'));
      helper.options.offline = true;
      await p.app.getByRole('checkbox', { name: 'Ask about it in class' }).tap();
      await said(p, 'The app can’t reach Notion. Check your connection and try again.');
      assert.equal(await p.app.getByRole('checkbox', { name: 'Ask about it in class' }).getAttribute('aria-checked'), 'false');
      helper.options.offline = false;
      p.errors.length = 0;
    });
    await step('brain: says so when a line was changed in Notion meanwhile', async () => {
      await p.app.getByText('before the next class', { exact: false }).evaluate((el) => el.querySelector('.pen')).then(() => {});
      helper.bodies[LECTURE] = helper.bodies[LECTURE].replace('No match on the right means empty cells', 'Empty cells on the right');
      await p.app.getByText('No match on the right means empty cells').tap();
      await part().fill('Mine');
      await p.button('Save').tap();
      await sheet(p).getByText('This part was changed in Notion since you opened it', { exact: false }).waitFor();
      assert.equal(await part().inputValue(), 'Mine');
      assert.ok(!helper.bodies[LECTURE].includes('Mine'));
      await p.button('Cancel').tap();
      await p.app.getByText('Empty cells on the right').waitFor();
    });
    await step('brain: add to the end, follow a link, and come back', async () => {
      await p.button('Add to the end').tap();
      await p.page.keyboard.type('- bring an example');
      await p.axe();
      await p.button('Save').tap();
      await said(p, 'Saved');
      assert.ok(helper.bodies[LECTURE].endsWith('- [ ] Ask about it in class\n\n- bring an example'));
      await p.button('Lecture 2').tap();
      await p.app.getByRole('heading', { name: 'Lecture 2: Reading a query plan' }).waitFor();
      await p.app.getByText('The innermost step runs first.', { exact: false }).waitFor();
      await p.button('Back').tap();
      await p.app.getByRole('heading', { name: 'Lecture 3: How joins work' }).waitFor();
      // It shows at once, because it was opened before.
      await p.app.getByText('bring an example').waitFor();
    });
    await step('brain: archive a note, and take that back', async () => {
      await p.button('Archive').tap();
      await p.app.getByRole('heading', { name: 'Notes', level: 1 }).waitFor();
      await said(p, 'Archived');
      assert.equal(await p.app.getByRole('button', { name: /^Lecture 3/ }).count(), 0);
      await p.button('Undo').tap();
      await p.app.getByRole('button', { name: /^Lecture 3/ }).waitFor();
    });
    await step('brain: says what it can’t show, and asks again when the helper is slow', async () => {
      helper.options.missing = true;
      await p.app.getByRole('button', { name: /^Lecture 2/ }).tap();
      await p.app.getByText('Some of this note can’t be shown here.', { exact: false }).waitFor();
      await p.button('Back').tap();
      helper.options.asleep = true;
      await p.app.getByRole('button', { name: /^Lecture 4/ }).tap();
      await p.app.locator('.note .wait').waitFor();
      await p.shot('brain-opening');
      for (let i = 0; i < 50 && helper.rows[helper.calls.at(-1)]?.job.title[0].plain_text !== 'open'; i++) await p.page.waitForTimeout(20);
      const calls = helper.calls.length;
      await p.page.clock.runFor(16_000);
      for (let i = 0; i < 50 && helper.calls.length === calls; i++) await p.page.waitForTimeout(20);
      assert.equal(helper.calls.length, calls + 1);
      assert.equal(helper.calls.at(-1), helper.calls.at(-2)); // the same request, not a new one
      await p.page.clock.runFor(50_000);
      await p.app.getByText('This is taking too long.', { exact: false }).waitFor();
      await p.axe();
      helper.options.asleep = helper.options.missing = false;
      await p.button('Try again').tap();
      await p.app.getByText('No text yet.').waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  brain({}, async (p, helper) => {
    await step('brain: ask your notes, and open the ones it used', async () => {
      await tile(p, 'Ask').tap();
      await p.shot('brain-ask');
      await p.axe();
      helper.options.ai = 'in_progress';
      await p.app.getByLabel('Ask your notes').fill('What do I know about joins?');
      await p.button('Ask').tap();
      await p.app.getByText('Reading your notes.', { exact: false }).waitFor();
      await p.shot('brain-thinking');
      await p.axe();
      // The helper stopped waiting. The app asks it to look again, and the same answer arrives.
      for (let i = 0; i < 100 && !Object.keys(helper.sessions).length; i++) await p.page.waitForTimeout(20);
      await p.page.waitForTimeout(1200);
      helper.options.ai = 'completed';
      await p.page.clock.runFor(61_000);
      await p.app.getByText('You wrote down two things about joins:').waitFor();
      assert.equal(Object.keys(helper.sessions).length, 1);
      assert.equal(await p.app.locator('.said').count(), 1);
      assert.deepEqual(await p.app.locator('.said li .name').evaluateAll((all) => all.map((b) => b.firstChild.textContent)), ['Lecture 3: How joins work', 'Why does a left join keep every row on the left?']);
      await p.app.getByText('46 of 300').waitFor();
      await p.shot('brain-asked');
      await p.axe();
      // The text was only passing through.
      const row = helper.calls.at(-1);
      await p.page.waitForTimeout(200);
      await p.app.getByRole('button', { name: /^Lecture 3/ }).tap();
      await p.app.getByRole('heading', { name: 'Which rows stay' }).waitFor();
      await p.button('Back').tap();
      await p.app.getByText('You wrote down two things about joins:').waitFor();
      assert.ok(row);
    });
    await step('brain: a quiz asks, listens, and says what was missing', async () => {
      await p.button('Quiz me on Databases').tap();
      await p.app.getByRole('heading', { name: 'What does a join do?' }).waitFor();
      await p.shot('brain-quiz');
      await p.axe();
      await p.app.getByLabel('Your answer').fill('Matches rows on a shared column');
      await p.button('Next').tap();
      await p.app.getByLabel('Your answer').fill('The left side');
      await p.button('Back').tap();
      assert.equal(await p.app.getByLabel('Your answer').inputValue(), 'Matches rows on a shared column');
      await p.button('Next').tap();
      await p.button('Next').tap();
      await p.button('Check my answers').tap();
      await p.app.getByRole('heading', { name: '1 of 3 right.' }).waitFor();
      assert.deepEqual(await p.app.locator('.marks li > .small').allInnerTexts(), ['Right', 'Almost', 'Not yet']);
      await p.app.getByText('Compare the answers').nth(2).tap();
      await p.app.getByText('You left this one empty.', { exact: true }).waitFor();
      await p.shot('brain-marks');
      await p.axe();
      await p.button('Done').tap();
    });
    await step('brain: suggested cards are saved only in your own words', async () => {
      await p.app.getByRole('button', { name: /^Lecture 3/ }).tap();
      await p.button('Suggest review cards').tap();
      await p.app.getByRole('heading', { name: 'When do you use a left join instead of an inner join?' }).waitFor();
      assert.equal(await p.button('Save card').isDisabled(), true);
      assert.equal(await p.app.getByText('When you also want the rows', { exact: false }).count(), 0);
      await p.app.getByLabel('Your answer').fill('When rows without a match matter too.');
      await p.button('See a suggestion').tap();
      await p.app.getByText('When you also want the rows that have no match.').waitFor();
      await p.shot('brain-cards');
      await p.axe();
      await p.button('Save card').tap();
      await p.button('Skip').tap();
      await p.app.getByRole('heading', { name: '1 card saved.' }).waitFor();
      await p.button('Done').tap();
      assert.equal(Object.values(helper.bodies).length, Object.keys(NOTES).length); // nothing was written in the note
    });
    await step('brain: a summary goes above the note once you save it', async () => {
      const LECTURE = Object.keys(NOTES)[0];
      await p.button('Write a summary').tap();
      await p.app.getByRole('heading', { name: 'Here’s a short version.' }).waitFor();
      assert.equal(helper.bodies[LECTURE], NOTES[LECTURE]);
      await p.shot('brain-summary');
      await p.axe();
      await p.app.getByLabel('Summary, line 4').fill('Indexes make joins fast.');
      await p.button('Save it above the note').tap();
      await said(p, 'Saved above your text');
      assert.equal(helper.bodies[LECTURE], `## Summary\n\n- A join matches rows from two tables on a shared column.\n- A left join keeps every row on the left, even without a match.\n- Indexes make joins fast.\n\n${NOTES[LECTURE]}`);
    });
    await step('brain: says why the AI did not answer, and costs nothing twice', async () => {
      helper.options.ai = 'failed';
      helper.options.why = 'credit_limit';
      await p.button('Quiz me').tap();
      await p.app.getByText('The AI reached its limit for this month', { exact: false }).waitFor();
      await p.axe();
      await p.button('Close').tap();
      await p.button('Back').tap();
      helper.options.noAgent = true;
      await p.app.getByLabel('Ask your notes').fill('Anything?');
      await p.button('Ask').tap();
      await p.app.getByText('The AI isn’t connected yet.').waitFor();
      Object.assign(helper.options, { ai: 'completed', why: '', noAgent: false });
      await p.button('Try again').tap();
      await p.app.locator('.said').first().getByText('You wrote down two things about joins:').waitFor();
      assert.equal(await p.app.locator('.said').count(), 2);
      // Closing while it works doesn't ask for it again.
      helper.options.ai = 'in_progress';
      const before = Object.keys(helper.sessions).length;
      await p.button('Quiz me on Databases').tap();
      for (let i = 0; i < 100 && Object.keys(helper.sessions).length === before; i++) await p.page.waitForTimeout(20);
      await p.button('Close').tap();
      await p.button('Quiz me on Databases').tap();
      await p.page.waitForTimeout(1200);
      helper.options.ai = 'completed';
      await p.page.clock.runFor(61_000);
      await p.app.getByRole('heading', { name: 'What does a join do?' }).waitFor();
      assert.equal(Object.keys(helper.sessions).length, before + 1);
      assert.deepEqual(p.errors, []);
    });
  }),
  brain({}, async (p, helper) => {
    await step('brain: an answer still arrives when the app was closed meanwhile', async () => {
      await tile(p, 'Ask').tap();
      helper.options.ai = 'in_progress';
      await p.app.getByLabel('Ask your notes').fill('Joins?');
      await p.button('Ask').tap();
      for (let i = 0; i < 100 && !Object.keys(helper.sessions).length; i++) await p.page.waitForTimeout(20);
      await p.reopen();
      await p.page.waitForTimeout(1200);
      helper.options.ai = 'completed';
      await tile(p, 'Ask').tap();
      await p.app.getByRole('heading', { name: 'Joins?' }).waitFor();
      await p.page.clock.runFor(61_000);
      await p.app.getByText('You wrote down two things about joins:').waitFor();
      assert.equal(Object.keys(helper.sessions).length, 1); // paid once
      await p.button('Home').tap();
    });
    await step('brain: a very long note opens, and keeps your place', async () => {
      const LECTURE = Object.keys(NOTES)[0];
      helper.bodies[LECTURE] = Array.from({ length: 600 }, (_, i) => `Line ${i + 1}. ${'A sentence about joins. '.repeat(4)}`).join('\n\n') + `\n\nSee <mention url="https://app.example/${Object.keys(NOTES)[1].replaceAll('-', '')}">Lecture 2</mention>`;
      await tile(p, 'Notes').tap();
      await p.app.getByRole('button', { name: /^Lecture 3/ }).tap();
      await p.app.getByText('Line 600.', { exact: false }).waitFor();
      await p.button('Lecture 2').scrollIntoViewIfNeeded();
      const top = await p.frame().evaluate(() => scrollY);
      assert.ok(top > 10_000);
      await p.button('Lecture 2').tap();
      await p.app.getByText('The innermost step runs first.', { exact: false }).waitFor();
      assert.equal(await p.frame().evaluate(() => scrollY), 0);
      await p.button('Back').tap();
      await p.app.getByText('Line 600.', { exact: false }).waitFor();
      assert.ok(Math.abs((await p.frame().evaluate(() => scrollY)) - top) < 5);
      assert.deepEqual(p.errors, []);
    });
  }),
  brain({}, async (p) => {
    const question = () => p.app.getByRole('textbox', { name: 'Question' });
    const answer = () => p.app.getByRole('textbox', { name: 'Your answer' });
    await step('brain: explain keeps what you typed when you close it', async () => {
      await tile(p, 'Review').tap();
      await p.app.getByRole('button', { name: 'Then explain one idea' }).tap();
      assert.deepEqual(await p.app.locator('.step li .name').evaluateAll((all) => all.map((b) => b.firstChild.textContent)), ['Lecture 2: Reading a query plan', 'Join types on one page']);
      await p.axe();
      await p.app.getByRole('button', { name: /^Lecture 2/ }).tap();
      await question().fill('Where do I start reading?');
      await p.button('Next').tap();
      await answer().fill('At the innermost');
      await p.button('Close').tap();
      await p.app.getByRole('button', { name: 'Then explain one idea' }).tap();
      await p.app.getByRole('button', { name: /^Lecture 2/ }).tap();
      assert.equal(await question().inputValue(), 'Where do I start reading?');
      await p.button('Next').tap();
      assert.equal(await answer().inputValue(), 'At the innermost');
      await p.shot('brain-explain');
      await p.axe();
    });
    await step('brain: going back changes the same idea', async () => {
      await answer().fill('At the innermost step.');
      await p.button('Save').tap();
      await p.app.getByRole('heading', { name: 'That one is yours now.' }).waitFor();
      await p.button('Back').tap();
      await answer().fill('At the innermost step, then outwards.');
      await p.button('Save').tap();
      await p.button('Done').tap();
      assert.equal(await p.app.getByText('explain one idea', { exact: false }).count(), 0);
      await p.button('Home').tap();
      await tile(p, 'Notes').tap();
      await p.app.getByLabel('Search your notes').fill('innermost');
      await p.app.getByText('1 note', { exact: true }).waitFor();
      await p.app.getByRole('button', { name: /^Where do I start reading/ }).tap();
      await p.app.getByText('At the innermost step, then outwards.').waitFor();
      await p.app.getByText('Comes back on Mar 17').waitFor();
      await p.app.getByText('Concept, Databases').waitFor();
      assert.deepEqual(p.errors, []);
    });
  }),
  brain({ now: '2027-03-14T19:00:00+08:00' }, async (p) =>
    step('brain: Sunday goes through the week and sets a goal', async () => {
      const title = (name) => p.app.getByRole('heading', { name }).waitFor();
      await tile(p, 'Review: Look back on your week').tap();
      await p.app.locator('.end', { hasText: 'Look back on your week' }).tap();
      await title('Lecture 4');
      await p.app.getByRole('radio', { name: 'Session' }).check();
      await p.button('Next').tap();
      await p.button('Archive').tap();
      await p.button('Archive it').tap();
      for (let i = 0; i < 3; i++) {
        await p.button('Show answer').tap();
        await p.button('Got it').tap();
      }
      await title('Pick something to explain.');
      await p.button('Skip this week').tap();
      await title('You wrote down 2 things this week.');
      await p.shot('brain-week');
      await p.axe();
      await p.button('Next').tap();
      await p.app.locator('textarea').fill('Slow joins');
      await p.button('Next').tap();
      await p.button('Skip').tap();
      await p.app.locator('textarea').fill('Explain two ideas');
      await p.button('Next').tap();
      await title('Your week is closed.');
      await p.button('Done').tap();
      await p.app.locator('.end', { hasText: 'Explain one idea' }).waitFor();
      assert.equal(await p.app.getByText('Look back on', { exact: false }).count(), 0);
      await p.button('Home').tap();
      await p.app.getByText('Next week’s goal').waitFor();
      assert.match(await p.app.locator('.home .block').first().innerText(), /3 of 4/);
      await tile(p, 'Notes').tap();
      await p.app.getByLabel('Search your notes').fill('Week of 2027-03-08');
      await p.app.getByText('1 note', { exact: true }).waitFor();
      await p.app.getByRole('button', { name: /^Week of 2027-03-08/ }).tap();
      assert.match(await p.app.locator('.note .answer').innerText(), /^Learned\n• Lecture 4\n• People remember.*\n\nStuck on\nSlow joins\n\nOne goal for next week\nExplain two ideas$/);
      assert.deepEqual(p.errors, []);
    }),
  ),
  visit({ block: 'brain', url: fresh.shellUrl }, async (p) =>
    step('brain: starts empty, and works without a helper', async () => {
      await tile(p, 'Ask: Not connected yet').tap();
      await p.app.getByText('The AI isn’t connected yet.').waitFor();
      await p.axe();
      await p.button('Home').tap();
      await p.shot('brain-empty');
      await p.axe();
      for (const [part, words] of [['Progress', 'No ideas yet'], ['Notes', 'No notes yet. Write your first one from Home.'], ['Review', 'You’re all caught up']]) {
        await tile(p, part).tap();
        await p.app.getByText(words).first().waitFor();
        await p.axe();
        await p.button('Home').tap();
      }
      await tile(p, 'Write').tap();
      assert.equal(await p.app.locator('.editor').count(), 0);
      await p.app.getByLabel('What did you learn?').fill('Why do cats purr?');
      await p.app.getByLabel('What did you learn?').press('Enter');
      await said(p, 'Saved');
      await p.button('Home').tap();
      await tile(p, 'Review: 1 note to sort').tap();
      await p.app.locator('.end', { hasText: 'Sort 1 note' }).tap();
      await p.app.getByRole('radio', { name: 'Concept' }).check();
      await p.button('Next').tap();
      // It is a question already, so only the answer is missing.
      await p.app.getByRole('heading', { name: 'What’s the answer?' }).waitFor();
      assert.equal(await p.app.getByRole('textbox', { name: 'Question' }).inputValue(), 'Why do cats purr?');
      await p.app.getByRole('textbox', { name: 'Your answer' }).fill('To calm down.');
      await p.button('Save').tap();
      await p.button('Done').tap();
      await p.app.getByText('The next idea comes back on Mar 17').waitFor();
      await p.button('Home').tap();
      await tile(p, 'Notes').tap();
      await p.app.getByRole('button', { name: /^Why do cats purr/ }).tap();
      await p.app.getByText('Reading isn’t connected yet.', { exact: false }).waitFor();
      assert.equal(await p.button('Quiz me').count(), 0);
      assert.deepEqual(p.errors, []);
    }),
  ),
  brain({ dark: true }, async (p) =>
    step('brain: dark, and it says so when Notion cannot open a note', async () => {
      await p.shot('brain-dark');
      await p.axe();
      await tile(p, 'Review').tap();
      await p.app.getByRole('button', { name: 'Then sort 3 notes' }).tap();
      await p.axe();
      await p.frame().evaluate(() => (window.refuse = true));
      await p.button('Open note').tap();
      await said(p, "Notion can't open it from here. Find this note in Notion instead.");
      await p.button('Close').tap();
      await p.button('Home').tap();
      await tile(p, 'Notes').tap();
      await p.app.getByRole('button', { name: /^Lecture 3/ }).tap();
      await p.app.getByRole('heading', { name: 'Which rows stay' }).waitFor();
      await p.shot('brain-dark-note');
      await p.axe();
      await p.button('Back').tap();
      await p.button('Home').tap();
      await tile(p, 'Write').tap();
      await p.axe();
    }),
  ),
  brain({}, async (p) =>
    step('brain: Save and the formatting buttons stay in reach in a long note', async () => {
      await tile(p, 'Write').tap();
      await p.app.getByLabel('What did you learn?').fill('Joins');
      await p.app.getByLabel('What did you learn?').press('Enter');
      await p.page.keyboard.type(Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n'));
      await p.frame().evaluate(() => scrollTo(0, document.body.scrollHeight));
      const [bar, tools] = await p.frame().evaluate(() => ['main > .bar', '.tools'].map((one) => document.querySelector(one).getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })));
      assert.ok(bar.top >= 0 && bar.bottom <= tools.top + 1 && tools.bottom < 140, JSON.stringify([bar, tools]));
      await p.shot('brain-long');
      await p.axe();
    }),
  ),
  brain({ size: { width: 320, height: 568 } }, async (p, helper) =>
    step('brain: fits the smallest phones', async () => {
      const fits = async () => assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      const LONG = `${'Extraordinarilylongword'.repeat(4)} and then some more words`;
      await p.shot('brain-small');
      await fits();
      await tile(p, 'Write').tap();
      await p.app.getByLabel('What did you learn?').fill(LONG);
      await p.app.getByLabel('The note, line 1').fill(LONG);
      await fits();
      await p.shot('brain-small-write');
      await p.button('Save').tap();
      await p.button('Home').tap();
      await tile(p, 'Notes').tap();
      await p.app.getByRole('button', { name: /^Extraordinarily/ }).tap();
      await p.app.locator('.text').getByText('and then some more words').waitFor();
      await fits();
      await p.button('Back').tap();
      await p.app.getByRole('button', { name: /^Lecture 3/ }).tap();
      await p.app.getByRole('table').waitFor();
      await fits();
      await p.shot('brain-small-note');
      await p.button('Back').tap();
      await p.button('Home').tap();
      for (const part of ['Progress', 'Ask', 'Review']) {
        await tile(p, part).tap();
        await fits();
        if (part === 'Progress') await p.shot('brain-small-progress');
        if (part !== 'Review') await p.button('Home').tap();
      }
      await p.app.getByRole('button', { name: 'Then sort 4 notes' }).tap();
      await fits();
      await p.shot('brain-small-sort');
      assert.ok(helper);
    }),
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
