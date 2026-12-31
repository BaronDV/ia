import { createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker/index';
import { fromBase64Url, toBase64Url } from '../src/worker/crypto';
import { encrypt, isPushEndpoint, serverKeys } from '../src/worker/push';
import { api, goal, ORIGIN, person } from './helpers';

const EC = { name: 'ECDH', namedCurve: 'P-256' };

const jwk = (publicKey: string, privateKey: string) => {
  const point = fromBase64Url(publicKey);
  return { kty: 'EC', crv: 'P-256', x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)), d: privateKey };
};

/** Decrypts as a phone would. Written separately from the code under test. */
async function open(sealed: Uint8Array, phone: { publicKey: string; privateKey: CryptoKey; auth: string }): Promise<string> {
  const derive = async (salt: Uint8Array, secret: ArrayBuffer | Uint8Array, info: Uint8Array, bits: number) =>
    crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info },
      await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']),
      bits,
    );
  const ascii = (text: string) => new TextEncoder().encode(text);
  const salt = sealed.slice(0, 16);
  const sender = sealed.slice(21, 21 + sealed[20]!);
  const senderKey = await crypto.subtle.importKey('raw', sender, EC, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: senderKey } as never, phone.privateKey, 256);
  const info = new Uint8Array([...ascii('WebPush: info\0'), ...fromBase64Url(phone.publicKey), ...sender]);
  const secret = await derive(fromBase64Url(phone.auth), shared, info, 256);
  const key = await crypto.subtle.importKey(
    'raw', await derive(salt, secret, ascii('Content-Encoding: aes128gcm\0'), 128), 'AES-GCM', false, ['decrypt'],
  );
  const iv = await derive(salt, secret, ascii('Content-Encoding: nonce\0'), 96);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed.slice(21 + sealed[20]!)));
  expect(plain.at(-1)).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

it('encrypts exactly like the example in RFC 8291', async () => {
  const example = {
    text: 'When I grow up, I want to be a watermelon',
    senderPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    senderPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    salt: 'DGv6ra1nlYgDCS1FRnbzlw',
    result:
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  };
  const pair = {
    publicKey: await crypto.subtle.importKey('raw', fromBase64Url(example.senderPublic), EC, true, []),
    privateKey: await crypto.subtle.importKey('jwk', jwk(example.senderPublic, example.senderPrivate), EC, true, ['deriveBits']),
  } as CryptoKeyPair;
  const sealed = await encrypt(example.text, example, pair, fromBase64Url(example.salt));
  expect(toBase64Url(sealed)).toBe(example.result);
});

it('only posts to real push services', () => {
  expect(isPushEndpoint('https://web.push.apple.com/QGuQyavXutnMH')).toBe(true);
  expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
  for (const bad of [
    'http://web.push.apple.com/a', 'https://evilpush.apple.com.example/a', 'https://notpush.apple.com.evil.io',
    'https://fakefcm.googleapis.com.evil.io/', 'https://xpush.apple.com/a', 'https://web.push.apple.com:8443/a',
    'https://169.254.169.254/', 'https://user@evil.io/push.apple.com', '', null,
  ]) {
    expect(isPushEndpoint(bad)).toBe(false);
  }
});

describe('sending', () => {
  let sent: { url: string; headers: Headers; body: Uint8Array }[] = [];
  let reply = 201;
  beforeEach(() => {
    sent = [];
    reply = 201;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ url, headers: new Headers(init.headers), body: init.body as Uint8Array });
      return new Response(null, { status: reply });
    });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await env.DB.exec('DELETE FROM users');
  });

  async function withPhone(name: string, timeZone: string) {
    const user = await person(name, timeZone);
    const pair = (await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair;
    const phone = {
      publicKey: toBase64Url(new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)),
      privateKey: pair.privateKey,
      auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    };
    const endpoint = `https://web.push.apple.com/${user.id}`;
    const saved = await api('PUT', '/push/subscription', {
      as: user.session, body: { endpoint, keys: { p256dh: phone.publicKey, auth: phone.auth } },
    });
    expect(saved.status).toBe(200);
    return { ...user, phone, endpoint };
  }

  const add = async (as: string, changes: Record<string, unknown>) => {
    const { body } = await api('POST', '/resolutions', { as, body: goal({ reminderTime: '18:00', ...changes }) });
    // Reminder times are otherwise ignored until after the moment they were set.
    await env.DB.prepare('UPDATE resolutions SET reminder_set_at = 0 WHERE id = ?').bind(body.id).run();
    return body.id as string;
  };

  const runAt = async (iso: string) => {
    const context = createExecutionContext();
    await worker.scheduled(createScheduledController({ scheduledTime: new Date(iso) }) as never, env);
    await waitOnExecutionContext(context);
  };

  const gym = { title: 'Gym', category: 'fitness', kind: 'weekly', target: 3, unit: '' };

  it('reminds once at the local time, encrypted and signed', async () => {
    const ana = await withPhone('Ana', 'Europe/Madrid'); // UTC+1 in winter
    await add(ana.session, gym);
    await runAt('2027-01-12T16:45:00Z');
    expect(sent).toHaveLength(0);
    // Overlapping and repeated runs must still send one reminder.
    await Promise.all([runAt('2027-01-12T17:00:00Z'), runAt('2027-01-12T17:00:00Z')]);
    await runAt('2027-01-12T17:15:00Z');
    expect(sent).toHaveLength(1);

    const [{ url, headers, body }] = sent as [(typeof sent)[number]];
    expect(url).toBe(ana.endpoint);
    expect(JSON.parse(await open(body, ana.phone))).toEqual({ title: 'Gym', body: '3 more days this week', url: '/', tag: 'reminder' });

    // The push service checks this signature against our public key.
    const [, token, publicKey] = /^vapid t=(.+), k=(.+)$/.exec(headers.get('authorization')!)!;
    const [head, claims, signature] = token!.split('.') as [string, string, string];
    expect(publicKey).toBe((await serverKeys(env.DB)).publicKey);
    const ecdsa = { name: 'ECDSA', namedCurve: 'P-256' };
    const key = await crypto.subtle.importKey('raw', fromBase64Url(publicKey!), ecdsa, false, ['verify']);
    const signed = new TextEncoder().encode(`${head}.${claims}`);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromBase64Url(signature), signed)).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(claims)))).toMatchObject({ aud: 'https://web.push.apple.com', sub: ORIGIN });

    await runAt('2027-01-13T17:00:00Z');
    expect(sent).toHaveLength(2);
  });

  it('combines what is due, and leaves out what is done', async () => {
    const ana = await withPhone('Ana', 'UTC');
    await add(ana.session, gym);
    await add(ana.session, { title: 'House fund' });
    const done = await add(ana.session, { ...gym, title: 'Stretch' });
    await env.DB.prepare("INSERT INTO entries VALUES ('e1', ?, ?, '2027-01-12', 1, '', 0)").bind(done, ana.id).run();
    await runAt('2027-01-12T18:00:00Z');
    expect(JSON.parse(await open(sent[0]!.body, ana.phone))).toMatchObject({ title: '2 things to log today', body: 'Gym and House fund' });
  });

  it('keeps money amounts off the lock screen', async () => {
    const ana = await withPhone('Ana', 'UTC');
    await add(ana.session, { title: 'House fund' });
    await runAt('2027-01-12T18:00:00Z');
    expect(await open(sent[0]!.body, ana.phone)).not.toMatch(/\$/);
  });

  it('does not fire for a time that had passed when it was chosen', async () => {
    const ana = await withPhone('Ana', 'UTC');
    const id = await add(ana.session, gym);
    await env.DB.prepare('UPDATE resolutions SET reminder_set_at = ? WHERE id = ?').bind(Date.parse('2027-01-12T18:10:00Z'), id).run();
    await runAt('2027-01-12T18:15:00Z');
    expect(sent).toHaveLength(0);
    await runAt('2027-01-13T18:00:00Z');
    expect(sent).toHaveLength(1);
  });

  it('asks for the review on Sunday, unless it is written', async () => {
    const ana = await withPhone('Ana', 'UTC');
    await add(ana.session, { ...gym, reminderTime: null });
    await runAt('2027-01-09T18:00:00Z'); // Saturday
    expect(sent).toHaveLength(0);
    await runAt('2027-01-10T18:00:00Z');
    expect(JSON.parse(await open(sent[0]!.body, ana.phone))).toMatchObject({ title: 'How did your week go?', url: '/review' });
    await env.DB.prepare("INSERT INTO reviews VALUES (?, '2027-01-11', '', '', 0, 0)").bind(ana.id).run();
    await runAt('2027-01-17T18:00:00Z');
    expect(sent).toHaveLength(1);
  });

  it('forgets a phone that is gone, and reports a failed test', async () => {
    const ana = await withPhone('Ana', 'UTC');
    expect((await api('POST', '/push/test', { as: ana.session, body: {} })).status).toBe(200);
    reply = 410;
    expect((await api('POST', '/push/test', { as: ana.session, body: {} })).body.error.code).toBe('push');
    expect(await env.DB.prepare('SELECT * FROM push_subscriptions').first()).toBeNull();
  });

  it('waits before a test, so the phone can be locked first', async () => {
    const ana = await withPhone('Ana', 'UTC');
    const request = api('POST', '/push/test', { as: ana.session, body: { delay: 0.6 } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toHaveLength(0);
    expect((await request).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("can't be pointed at another address", async () => {
    const { session: as } = await person('Eve');
    const keys = { p256dh: toBase64Url(new Uint8Array(65)), auth: toBase64Url(new Uint8Array(16)) };
    expect((await api('PUT', '/push/subscription', { as, body: { endpoint: 'https://internal.example/', keys } })).status).toBe(400);
  });
});

it('saves a review for a real week only', async () => {
  const { session: as } = await person('Ana');
  const body = { wentWell: 'Ran in the rain', focus: 'Pack the bag the night before', shared: false };
  expect((await api('PUT', '/reviews/2026-12-21', { as, body })).status).toBe(200);
  expect((await api('PUT', '/reviews/2026-12-21', { as, body: { ...body, focus: 'Sleep' } })).status).toBe(200);
  expect((await api('PUT', '/reviews/2026-12-22', { as, body })).status).toBe(400);
  expect((await api('PUT', '/reviews/2099-01-05', { as, body })).status).toBe(400);
  expect((await api('GET', '/state', { as })).body.reviews).toEqual([{ weekStart: '2026-12-21', ...body, focus: 'Sleep' }]);
});
