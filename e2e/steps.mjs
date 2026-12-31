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
    await page.getByLabel('Ends').fill(day(319));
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
    await page.getByRole('button', { name: 'Archive' }).click();
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('link', { name: 'Gym' }).click();
    await page.getByRole('button', { name: 'Bring back' }).click();
    await page.getByRole('button', { name: 'Archive' }).waitFor();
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
}
