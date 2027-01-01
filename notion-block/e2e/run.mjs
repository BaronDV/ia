/**
 * Drives the block in a phone-sized browser, inside Notion's own test shell with sample data.
 * Needs Playwright and Chromium. Screenshots go to e2e/output.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const axeSource = `${readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')};0`;
const here = new URL('.', import.meta.url).pathname;
mkdirSync(`${here}output`, { recursive: true });

const shells = [];
async function startShell(...options) {
  const shell = spawn('npx', ['custom-blocks-dev-shell', '--json', ...options], { cwd: `${here}..`, detached: true });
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
const ready = await startShell();
/** The same block for someone who has nothing in it yet. */
const fresh = await startShell('--bind-data-source', 'today.resolutions=empty_resolutions.json');

const browser = await chromium.launch();
/** One phone on the block, with its own copy of the sample data. */
async function phone({ now = '2027-03-10T13:00:00+08:00', dark = false, size, url = ready.shellUrl, block = 'today' } = {}) {
  const { defaultBrowserType, ...iphone } = devices['iPhone 14'];
  const context = await browser.newContext({
    ...iphone,
    timezoneId: 'Asia/Manila',
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: 'reduce',
    ...(size && { viewport: size }),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.clock.install({ time: new Date(now) });
  await page.goto(url);
  if (block === 'guide') {
    // The shell opens the first block. The other one is in its picker.
    await page.getByRole('button', { name: /Today/ }).last().click();
    await page.getByText('Start here', { exact: true }).last().click();
  }
  // The shell surrounds the block with its own controls. Stretch the block over them, as Notion does on a phone.
  await page.addStyleTag({ content: 'iframe[title="Custom block"]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:9999}' });
  const app = page.frameLocator('iframe[title="Custom block"]');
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
    // Evaluated by the test browser, because the sandbox rightly refuses injected scripts.
    await frame().evaluate(axeSource);
    const { violations } = await frame().evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] }));
    assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join('; ')}`), []);
  };
  await app.locator('h1').waitFor();
  return { page, app, frame, rows, button, shot, axe, errors, context };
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
/** Steps that share one phone, in order. */
async function visit(options, run) {
  const p = await phone(options);
  await run(p);
  await p.context.close();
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
      for (let i = 0; i < 5; i++) await p.button('Skip').tap();
      await p.app.getByRole('heading', { name: 'What do you want to stick to?' }).waitFor();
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
  visit({ block: 'guide', now: '2027-01-02T13:00:00+08:00' }, async (p) => {
    await step('the guide opens without asking for access', async () => {
      assert.equal(await p.app.locator('h1').innerText(), 'Our 2027');
      assert.deepEqual(await p.app.locator('h2').allInnerTexts(), ['Two apps and one list', 'First, plan the year', 'Tap + when you’ve done it', 'Look back on Sundays', 'Change anything, anytime', 'Good to know']);
      await p.axe();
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
    await step('nothing went wrong in the guide', async () => assert.deepEqual(p.errors, []));
  }),
  visit({ block: 'guide', dark: true, size: { width: 320, height: 568 } }, async (p) =>
    step('the guide fits a small phone in the dark', async () => {
      assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await p.axe();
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
