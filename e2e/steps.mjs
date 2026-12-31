const day = (offset) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(Date.now());
  return new Date(Date.parse(`${parts}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
};

export async function steps({ assert, BASE, phone, shot }) {
  const step = async (name, run) => {
    await run();
    console.log(`ok  ${name}`);
  };
  const sam = await phone();
  const { page } = sam;
  const call = (target, method, path, body) =>
    target.evaluate(async ([m, p, b]) => {
      const r = await fetch(`/api${p}`, { method: m, body: b && JSON.stringify(b) });
      return r.json();
    }, [method, path, body]);
  const resolution = (changes) => ({
    title: 'Gym', category: 'fitness', kind: 'weekly', target: 3, unit: '', step: 1, startDate: day(-45), endDate: day(200),
    why: '', shared: false, shareAmounts: true, reminderTime: '18:00', reminderDays: 127, ...changes,
  });
  let recoveryCode;

  await step('an iPhone is told to install the app first', async () => {
    await page.goto(BASE);
    await page.getByText('Add it to your Home Screen first').waitFor();
    await shot(page, '01-install');
    await page.getByRole('button', { name: 'Continue in Safari instead' }).click();
  });

  await step('the setup code creates the first account, with Face ID', async () => {
    await page.getByLabel('Your name').fill('Sam');
    await page.getByLabel('Setup code').fill('not-the-code');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByText("That code didn't work").waitFor();
    await page.getByLabel('Setup code').fill('e2e-setup-code-123');
    await shot(page, '02-signup');
    await page.getByRole('button', { name: 'Create account' }).click();
    recoveryCode = await page.locator('.code.big').innerText();
    await shot(page, '03-recovery-code');
    await page.getByRole('button', { name: "I've saved it" }).click();
    await page.getByRole('button', { name: 'Set up Face ID' }).click();
    await page.getByText('What do you want to keep up this year?').waitFor();
    await shot(page, '04-empty');
  });

  await step('a template becomes a resolution', async () => {
    await page.getByRole('link', { name: 'Add a resolution' }).click();
    await shot(page, '05-templates');
    await page.getByRole('button', { name: 'Save money' }).click();
    await page.getByLabel('Name').fill('House deposit');
    await page.getByLabel('Target').fill('5,000');
    await page.getByLabel(/Why it matters/).fill('A place of our own');
    await page.getByLabel('Starts').fill(day(-45));
    await page.getByLabel('Ends', { exact: true }).fill(day(319));
    await shot(page, '06-form');
    await page.getByRole('button', { name: 'Add resolution' }).click();
    await page.getByRole('heading', { name: 'House deposit' }).waitFor();
  });

  await step('one tap logs, and undo takes it back', async () => {
    await page.getByRole('button', { name: 'House deposit: add $20' }).click();
    await page.getByText('$20 of $5,000').waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByText('$0 of $5,000').waitFor();
    await page.getByRole('button', { name: 'Other amount' }).click();
    await page.getByLabel(/Amount/).fill('612.50');
    await page.getByLabel('Day').fill(day(-20));
    await page.getByLabel(/Note/).fill('December bonus');
    await page.waitForTimeout(300);
    await shot(page, '07-log-sheet');
    await page.getByRole('button', { name: 'Log it' }).click();
    await page.getByText('$612.50 of $5,000').waitFor();
  });

  await step('history from other days adds up', async () => {
    const gym = await call(page, 'POST', '/resolutions', resolution({ why: 'To keep up with the kids' }));
    const books = await call(page, 'POST', '/resolutions', resolution({ title: 'Read 24 books', category: 'learning', kind: 'total', target: 24, unit: 'books', endDate: day(319) }));
    for (let i = 1; i < 45; i++) {
      if ([0, 2, 5].includes(i % 7)) await call(page, 'PUT', `/entries/${crypto.randomUUID()}`, { resolutionId: gym.id, date: day(-i), amount: 1, note: '' });
    }
    for (const i of [40, 30, 21, 12, 4]) await call(page, 'PUT', `/entries/${crypto.randomUUID()}`, { resolutionId: books.id, date: day(-i), amount: 1, note: '' });
    await page.reload();
    await page.getByText('ahead of pace').waitFor();
    const done = page.getByRole('button', { name: 'Gym: done today' });
    await done.click();
    assert.equal(await done.getAttribute('aria-pressed'), 'true');
    await page.waitForTimeout(300);
    await shot(page, '08-today');
  });

  await step('logging offline is kept, and arrives once when back online', async () => {
    await page.reload(); // lets the service worker take over
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await sam.context.setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: 'Read 24 books: add 1 book' }).click();
    await page.getByText('1 change is saved on this phone').waitFor();
    await page.reload();
    await page.getByText('6 of 24 books').waitFor();
    await shot(page, '09-offline');
    await sam.context.setOffline(false);
    await page.getByText('1 change is saved on this phone').waitFor({ state: 'detached', timeout: 20_000 });
    const { entries, resolutions } = await call(page, 'GET', '/state');
    const books = resolutions.find((r) => r.title === 'Read 24 books');
    assert.equal(entries.filter((e) => e.resolutionId === books.id).length, 6);
  });

  await step('details, editing and archiving', async () => {
    await page.getByRole('link', { name: 'House deposit' }).click();
    await page.getByText('A place of our own').waitFor();
    await page.getByText('December bonus').click();
    await page.getByLabel(/Amount/).fill('700');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByText('$700 of $5,000').waitFor();
    await page.waitForTimeout(400);
    await shot(page, '10-detail');
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Name').fill('Flat deposit');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('heading', { name: 'Flat deposit' }).waitFor();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('link', { name: 'Gym' }).click();
    // Going back takes the browser a moment. A tab tapped in between has to win, and a double tap goes back once.
    await page.getByRole('button', { name: 'Archive' }).waitFor();
    await page.evaluate(() => {
      const back = document.querySelector('[aria-label="Back"]');
      back.click();
      back.click();
      document.querySelector('nav a[href="/settings"]').click();
    });
    await page.waitForTimeout(300);
    assert.equal(new URL(page.url()).pathname, '/settings');
    await page.goBack();
    await page.getByRole('link', { name: 'Gym' }).click();
    await page.getByRole('button', { name: 'Archive' }).click();
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('link', { name: 'Gym' }).click();
    await page.getByRole('button', { name: 'Bring back' }).click();
    await page.getByRole('button', { name: 'Archive' }).waitFor();
  });

  await step('the weekly review sets a focus for the week', async () => {
    // The review covers last week, except on Sundays, so check the app's own week.
    await page.getByRole('link', { name: 'Review', exact: true }).click();
    await page.getByLabel('What went well?').fill('Went to the gym even when it rained');
    await page.getByLabel('One focus for next week').fill('Pack the bag the night before');
    await page.waitForTimeout(300);
    await shot(page, '12-review');
    await page.getByRole('button', { name: 'Save review' }).click();
    await page.getByText('Review saved').waitFor();
    const { reviews } = await call(page, 'GET', '/state');
    assert.equal(reviews[0].focus, 'Pack the bag the night before');
    await page.getByRole('link', { name: 'Today' }).click();
    if (new Date(`${day(0)}T00:00:00Z`).getUTCDay() !== 0) await page.getByText('Pack the bag the night before').waitFor();
  });

  await step('an installed app turns reminders on and off', async () => {
    // Headless Chromium refuses notifications and has no push service, so both are
    // stood in for. Encryption and delivery are covered by test/push.test.ts.
    const installed = await phone();
    await installed.context.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: true });
      let permission = 'default';
      Object.defineProperty(Notification, 'permission', { get: () => permission });
      Notification.requestPermission = async () => (permission = 'granted');
      let subscription = null;
      const b64 = (n, first) => btoa(String.fromCharCode(first, ...Array(n - 1).fill(7))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
      PushManager.prototype.getSubscription = async () => subscription;
      PushManager.prototype.subscribe = async (options) =>
        (subscription = {
          endpoint: 'https://web.push.apple.com/fake', options: { applicationServerKey: options.applicationServerKey.buffer },
          toJSON: () => ({ endpoint: 'https://web.push.apple.com/fake', keys: { p256dh: b64(65, 4), auth: b64(16, 1) } }),
          unsubscribe: async () => { subscription = null; return true; },
        });
    });
    const other = installed.page;
    await other.goto(BASE);
    await other.getByRole('button', { name: 'Use a recovery code' }).click();
    await other.getByLabel('Recovery code').fill(recoveryCode);
    await other.getByRole('button', { name: 'Sign in' }).click();
    await other.getByText('Turn on reminders?').waitFor();
    await shot(other, '13-reminder-prompt');
    await other.getByRole('button', { name: 'Turn on' }).click();
    await other.getByText('Reminders are on').waitFor();
    await other.getByRole('link', { name: 'Settings' }).click();
    const toggle = other.getByRole('switch', { name: 'Reminders on this device' });
    assert.equal(await toggle.isChecked(), true);
    await other.getByLabel('Sunday review').selectOption('19:30');
    await other.waitForTimeout(300);
    assert.equal((await call(other, 'GET', '/state')).me.reviewTime, '19:30');
    await shot(other, '14-reminder-settings');
    await toggle.click();
    await other.getByRole('button', { name: 'Send a test reminder' }).waitFor({ state: 'detached' });

    const [worker] = installed.context.serviceWorkers();
    const shown = await worker.evaluate(async () => {
      const calls = [];
      self.registration.showNotification = async (title, options) => void calls.push([title, options.body, options.data.url]);
      self.dispatchEvent(new PushEvent('push', { data: JSON.stringify({ title: 'Gym', body: '1 more day', url: '/review' }) }));
      self.dispatchEvent(new PushEvent('push', { data: 'not json' }));
      self.dispatchEvent(new PushEvent('push'));
      return calls;
    });
    const fallback = ['Time to check in', 'Open On Pace to log today.', '/'];
    assert.deepEqual(shown, [['Gym', '1 more day', '/review'], fallback, fallback]);
    await installed.context.close();
  });

  await step('a friend joins by invite, and sees only what is shared', async () => {
    await page.goto(BASE);
    await page.getByRole('link', { name: 'Flat deposit' }).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByRole('switch', { name: 'Friends can see this' }).check();
    await page.waitForTimeout(200);
    await shot(page, '15-sharing');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('button', { name: 'Log an entry' }).waitFor();
    await page.getByRole('link', { name: 'Friends' }).click();
    await page.getByRole('button', { name: 'Invite a friend' }).waitFor();
    await page.waitForTimeout(300);
    await shot(page, '16-no-friends');
    await page.getByRole('button', { name: 'Invite a friend' }).click();
    await page.getByRole('button', { name: 'Create invite' }).click();
    const code = await page.locator('.code.big').innerText();
    await page.waitForTimeout(300);
    await shot(page, '17-invite');
    await page.getByRole('button', { name: 'Done' }).click();

    // Riley opens the link on an iPhone, and types the code into the installed app.
    const riley = await phone();
    await riley.page.goto(`${BASE}/join/${code}`);
    await riley.page.getByText(`enter the code ${code}`).waitFor();
    await riley.page.getByRole('button', { name: 'Continue in Safari instead' }).click();
    await riley.page.getByLabel('Your name').fill('Riley');
    assert.equal(await riley.page.getByLabel('Invite code').inputValue(), code);
    await riley.page.getByRole('button', { name: 'Create account' }).click();
    await riley.page.getByRole('button', { name: "I've saved it" }).click();
    await riley.page.getByRole('button', { name: 'Not now' }).click();
    await riley.page.getByRole('link', { name: 'Friends' }).click();
    await riley.page.getByRole('heading', { name: 'Flat deposit' }).waitFor();
    const text = await riley.page.locator('main').innerText();
    assert.match(text, /On pace/);
    assert.match(text, /14% done/);
    assert.doesNotMatch(text, /\$|Gym|Read 24 books|A place of our own/);
    await shot(riley.page, '18-friend');

    await riley.page.getByRole('button', { name: 'Cheer' }).click();
    await riley.page.getByRole('button', { name: 'Keep it going!' }).click();
    await riley.page.waitForTimeout(300);
    await shot(riley.page, '19-cheer');
    await riley.page.getByRole('button', { name: 'Send' }).click();
    await riley.page.getByRole('button', { name: 'Nudge' }).click();
    await riley.page.getByRole('button', { name: 'Send' }).click();
    await riley.page.getByRole('button', { name: 'Nudged today' }).waitFor();
    await riley.context.close();

    await page.goto(BASE);
    await page.getByText('Keep it going!').waitFor();
    await shot(page, '20-cheers');
    await page.getByRole('button', { name: 'Got it' }).click();
    await page.getByText('Keep it going!').waitFor({ state: 'detached' });
  });

  await step("a resolution that hasn't started waits quietly", async () => {
    const id = [];
    for (const changes of [{ title: 'Practise Spanish', category: 'learning' }, { title: 'Run 500 km', kind: 'total', target: 500, unit: 'km', step: 5 }]) {
      id.push((await call(page, 'POST', '/resolutions', resolution({ ...changes, startDate: day(1) }))).id);
    }
    await page.goto(BASE);
    await page.getByText('Starts tomorrow').first().waitFor();
    assert.equal(await page.getByRole('button', { name: /Practise Spanish|Run 500 km/ }).count(), 0);
    await shot(page, '26-tomorrow');
    await page.getByRole('link', { name: 'Run 500 km' }).click();
    await page.getByText(/^Logging opens on/).waitFor();
    for (const one of id) await call(page, 'DELETE', `/resolutions/${one}`);
  });

  await step('the year and pace views, in light and dark', async () => {
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await page.goto(BASE);
      await page.getByRole('heading', { name: 'Gym' }).waitFor();
      await shot(page, `21-today-${colorScheme}`);
      await page.getByRole('link', { name: 'Read 24 books' }).click();
      await page.getByRole('slider').press('PageUp');
      await page.getByText(/^\w+ \d+: 4$/).waitFor();
      await shot(page, `22-pace-${colorScheme}`);
      await page.getByRole('button', { name: 'Back' }).click();
      await page.getByRole('link', { name: 'Gym' }).click();
      await page.getByText('Your year').waitFor();
      await shot(page, `23-year-${colorScheme}`);
      for (const path of ['new', 'review', 'friends', 'settings']) {
        await page.goto(`${BASE}/${path}`);
        await page.getByRole('heading', { level: 1 }).waitFor();
        await page.waitForTimeout(150);
        await shot(page, `24-${path}-${colorScheme}`);
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
  });

  await step('signing out, then back in with Face ID and with the recovery code', async () => {
    await page.goto(`${BASE}/settings`);
    await shot(page, '11-settings');
    for (const way of ['passkey', 'recovery']) {
      await page.goto(`${BASE}/settings`);
      await page.getByRole('button', { name: 'Sign out' }).click();
      await page.getByRole('button', { name: 'Continue in Safari instead' }).click();
      assert.equal(await page.evaluate(() => localStorage.length), 0);
      if (way === 'passkey') await page.getByRole('button', { name: /Sign in with Face ID/ }).click();
      else {
        await page.getByRole('button', { name: 'Use a recovery code' }).click();
        await page.getByLabel('Recovery code').fill(recoveryCode.toLowerCase());
        await page.getByRole('button', { name: 'Sign in' }).click();
      }
      await page.getByRole('heading', { name: 'Flat deposit' }).waitFor();
    }
  });

  await step('exporting, then deleting the account', async () => {
    await page.goto(`${BASE}/settings`);
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Entries as a spreadsheet' }).click()]);
    const csv = await file.createReadStream().then(async (stream) => Buffer.concat(await stream.toArray()).toString());
    assert.match(csv, /^Date,Resolution,Amount,Unit,Note\r\n/);
    assert.match(csv, /Flat deposit,700,\$,December bonus/);
    await page.getByRole('button', { name: 'Delete account' }).click();
    const remove = page.getByRole('button', { name: 'Delete everything' });
    assert.equal(await remove.isDisabled(), true);
    await page.getByLabel('Type DELETE to confirm').fill('delete');
    await page.waitForTimeout(300);
    await shot(page, '25-delete');
    await remove.click();
    await page.getByRole('button', { name: 'Continue in Safari instead' }).waitFor();
    assert.equal((await call(page, 'POST', '/auth/recover', { code: recoveryCode })).error.code, 'code');
  });
}
