/**
 * Drives the built app in a phone-sized browser, against a throwaway database.
 * Needs Playwright and Chromium: `npm install --no-save playwright`, then
 * `npm run build && npm run test:e2e`. Screenshots go to e2e/output.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { steps } from './steps.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = Number(process.env.E2E_PORT ?? 8799);
export const BASE = `http://localhost:${PORT}`;
const output = new URL('./output/', import.meta.url).pathname;
mkdirSync(output, { recursive: true });
const state = mkdtempSync(join(tmpdir(), 'on-pace-e2e-'));

const server = spawn(
  'npx',
  ['wrangler', 'dev', '--port', String(PORT), '--persist-to', state, '--test-scheduled', '--var', 'SETUP_CODE:e2e-setup-code-123'],
  { env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' }, detached: true },
);
let log = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => (log += chunk));

let browser;
try {
  const deadline = Date.now() + 40_000;
  while (!(await fetch(`${BASE}/api/auth/status`).then((r) => r.ok, () => false))) {
    if (Date.now() > deadline) throw new Error('The server did not start.');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  browser = await chromium.launch();

  /** A separate phone: its own storage, and its own Face ID. */
  const phone = async (options = {}) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US', timezoneId: 'America/New_York',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
      ...options,
    });
    context.setDefaultTimeout(8000);
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('console', (message) => {
      // Refused requests are part of the test, so the browser's notes on them are expected.
      if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) problems.push(`console: ${message.text()}`);
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    return { context, page };
  };
  const problems = [];
  /** Takes a screenshot, and checks the screen for accessibility problems. */
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  const shot = async (page, name) => {
    await page.screenshot({ path: join(output, `${name}.png`), fullPage: true });
    await page.evaluate(axe);
    const { violations } = await page.evaluate(() => window.axe.run());
    for (const { id, help, nodes } of violations) problems.push(`${name}: ${id}, ${help}: ${nodes.map((n) => n.html.slice(0, 140)).join(' | ')}`);
  };

  await steps({ assert, BASE, phone, shot });
  assert.deepEqual(problems, []);
  console.log('\nAll steps passed.');
} catch (error) {
  console.error(error);
  for (const [i, page] of (browser?.contexts() ?? []).flatMap((c) => c.pages()).entries()) {
    await page.screenshot({ path: join(output, `failed-${i}.png`) }).catch(() => {});
    console.error(`Page ${i} was at ${page.url()}`);
  }
  console.error('\nServer log:\n', log.slice(-3000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  try { process.kill(-server.pid); } catch { /* already stopped */ }
  rmSync(state, { recursive: true, force: true });
}
