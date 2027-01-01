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

const shell = spawn('npx', ['custom-blocks-dev-shell', '--json'], { cwd: `${here}..`, detached: true });
let out = '';
let err = '';
shell.stderr.on('data', (d) => (err += d));
const ready = await new Promise((resolve, reject) => {
  shell.stdout.on('data', (d) => ((out += d), out.includes('\n') && resolve(JSON.parse(out.split('\n')[0]))));
  shell.on('exit', () => reject(new Error(err)));
  setTimeout(() => reject(new Error(`The test shell did not start.\n${err}`)), 40_000).unref();
});

const browser = await chromium.launch();
/** One phone on the block, with its own copy of the sample data. */
async function phone({ now = '2027-03-10T13:00:00+08:00', dark = false, size, before } = {}) {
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
  await before?.(page);
  await page.goto(ready.shellUrl);
  // The shell surrounds the block with its own controls. Stretch the block over them, as Notion does on a phone.
  await page.addStyleTag({ content: 'iframe[title="Custom block"]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:9999}' });
  const app = page.frameLocator('iframe[title="Custom block"]');
  const frame = () => page.frames().find((f) => f.url().includes('//today.'));
  const bands = async () => (await app.locator('.txt').allInnerTexts()).map((t) => t.replace(/\n+/g, ' | '));
  const button = (name) => app.getByRole('button', { name, exact: true });
  const shot = (name) => page.screenshot({ path: `${here}output/${name}.png` });
  const axe = async () => {
    // Evaluated by the test browser, because the sandbox rightly refuses injected scripts.
    await frame().evaluate(axeSource);
    const { violations } = await frame().evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] }));
    assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join('; ')}`), []);
  };
  await app.locator('header h1').waitFor();
  return { page, app, frame, bands, button, shot, axe, errors, context };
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
const MARCH = ['Work out | 1 more day this week | 2 of 3 days', 'Read books | Behind. 1 a week gets you there | 2 of 24 books', 'Build my savings | ₱2,184 ahead | ₱11,500 of ₱50,000'];
const settled = (p) => p.app.locator('.band').nth(2).waitFor();

const visits = [
  visit({}, async (p) => {
    await step('opens with the right sums', async () => {
      await settled(p);
      assert.deepEqual(await p.bands(), MARCH);
      assert.match(await p.app.locator('header').innerText(), /Wed, Mar 10[\s\S]*Focus: Pack the gym bag the night before/);
      await p.shot('today');
      await p.axe();
    });
    await step('logs a workout, then undoes it', async () => {
      await p.button('Work out: log today').tap();
      await p.app.getByText('Work out: logged', { exact: true }).waitFor();
      assert.match((await p.bands())[0], /Week done \| 3 of 3 days/);
      await p.app.getByRole('img', { name: 'Work out: done today' }).waitFor();
      await p.shot('logged');
      await p.axe();
      await p.button('Undo').tap();
      await p.app.getByText('Removed', { exact: true }).waitFor();
      assert.deepEqual(await p.bands(), MARCH);
      await p.button('Work out: log today').waitFor();
    });
    await step('adds a book', async () => {
      await p.button('Read books: add 1').tap();
      await p.app.getByText('Read books: +1', { exact: true }).waitFor();
      assert.match((await p.bands())[1], /3 of 24 books/);
    });
    await step('adds savings for an earlier day', async () => {
      await p.button('Build my savings: add an amount').tap();
      await p.app.locator('dialog[open]').waitFor();
      await p.button('Save').tap(); // nothing typed yet
      assert.equal(await p.app.locator('dialog[open]').count(), 1);
      await p.button('₱2,500').tap();
      assert.equal(await p.app.getByLabel('Amount (₱)').inputValue(), '2500');
      await p.app.getByLabel('Amount (₱)').fill('1500.50');
      await p.app.getByLabel('Day', { exact: true }).fill('2027-03-09');
      await p.shot('amount');
      await p.axe();
      await p.button('Save').tap();
      await p.app.getByText('Build my savings: +₱1,500.50 for Mar 9').waitFor();
      assert.match((await p.bands())[2], /₱13,000.50 of ₱50,000/);
    });
    await step('the Enter key saves an amount', async () => {
      await p.button('Build my savings: add an amount').tap();
      await p.app.getByLabel('Amount (₱)').fill('100');
      await p.app.getByLabel('Amount (₱)').press('Enter');
      await p.app.getByText('Build my savings: +₱100', { exact: true }).waitFor();
      assert.match((await p.bands())[2], /₱13,100.50 of/);
    });
    await step('no errors along the way', async () => assert.deepEqual(p.errors, []));
  }),
  visit({ now: '2027-01-01T08:00:00+08:00' }, async (p) => {
    await step("New Year's Day", async () => {
      await settled(p);
      assert.deepEqual(await p.bands(), ['Work out | 1 more day this week | 0 of 1 day', 'Read books | On pace | 0 of 24 books', 'Build my savings | On pace | ₱0 of ₱50,000']);
      await p.shot('new-year');
    });
  }),
  visit({ now: '2027-03-11T01:30:00+08:00' }, async (p) => {
    await step('a late night counts on the local day', async () => {
      await settled(p);
      await p.button('Work out: log today').tap();
      await p.app.getByText('Work out: logged', { exact: true }).waitFor();
      assert.match((await p.bands())[0], /Week done \| 3 of 3/);
      await p.button('Undo').waitFor();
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
      await p.app.getByText('Read books: +1', { exact: true }).waitFor();
      await p.page.waitForTimeout(300);
      assert.match((await p.bands())[1], /3 of 24 books/);
    });
  }),
  visit({ dark: true }, async (p) => {
    await step('dark mode', async () => {
      await settled(p);
      await p.frame().evaluate(() => (document.documentElement.dataset.theme = 'dark'));
      await p.shot('dark');
      await p.axe();
    });
  }),
  ...[['small', { width: 360, height: 640 }], ['tablet', { width: 820, height: 1000 }], ['landscape', { width: 780, height: 340 }]].map(([name, size]) =>
    visit({ size }, async (p) => {
      await step(`fits: ${name}`, async () => {
        await settled(p);
        await p.shot(name);
        assert.equal(await p.frame().evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      });
    }),
  ),
];
try {
  await Promise.all(visits);
} finally {
  await browser.close();
  process.kill(-shell.pid);
}
console.log(`\n${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
