import { fromBase64Url, toBase64Url } from './crypto';

/** Web push: message encryption (RFC 8291) and server identity (RFC 8292). */

export interface Message {
  title: string;
  body: string;
  /** Where tapping the notification goes. */
  url: string;
  /** A newer message with the same tag replaces the older one. */
  tag: string;
}

export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  origin: string;
}

const encoder = new TextEncoder();
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const RECORD_SIZE = 4096;

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** The key pair and salt are parameters only so the published example can be checked. */
export async function encrypt(
  text: string,
  subscription: Pick<Subscription, 'p256dh' | 'auth'>,
  pair?: CryptoKeyPair,
  salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16)),
): Promise<Uint8Array<ArrayBuffer>> {
  const local = pair ?? ((await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair);
  const localPublic = new Uint8Array((await crypto.subtle.exportKey('raw', local.publicKey)) as ArrayBuffer);
  const phonePublic = fromBase64Url(subscription.p256dh);
  const phoneKey = await crypto.subtle.importKey('raw', phonePublic, EC, false, []);
  // Cloudflare's types name this field `$public`, but the runtime follows the standard.
  const algorithm = { name: 'ECDH', public: phoneKey } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const shared = new Uint8Array(await crypto.subtle.deriveBits(algorithm, local.privateKey, 256));

  const secret = await hkdf(
    fromBase64Url(subscription.auth),
    shared,
    concat(encoder.encode('WebPush: info\0'), phonePublic, localPublic),
    32,
  );
  const contentKey = await hkdf(salt, secret, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, secret, encoder.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  // A trailing 2 marks the last (and here, only) record.
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(encoder.encode(text), new Uint8Array([2])));

  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_SIZE);
  return concat(salt, size, new Uint8Array([localPublic.length]), localPublic, new Uint8Array(sealed));
}

interface ServerKeys {
  publicKey: string;
  privateKey: JsonWebKey;
}

/** Created on first use and kept in the database, so there is nothing to set up. */
export async function serverKeys(db: D1Database): Promise<ServerKeys> {
  const read = () => db.prepare("SELECT value FROM config WHERE key = 'push_keys'").first<{ value: string }>();
  let row = await read();
  if (!row) {
    const pair = (await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify'])) as CryptoKeyPair;
    const keys = {
      publicKey: toBase64Url(new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)),
      privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey),
    };
    // Two first requests at once must agree on one pair, so read back the winner.
    await db.prepare("INSERT OR IGNORE INTO config (key, value) VALUES ('push_keys', ?)").bind(JSON.stringify(keys)).run();
    row = await read();
  }
  return JSON.parse(row!.value) as ServerKeys;
}

async function authorization(keys: ServerKeys, subscription: Subscription): Promise<string> {
  const part = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(subscription.endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subscription.origin,
  })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateKey, SIGN, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

const PUSH_HOSTS = ['push.apple.com', 'fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com'];

/** The server posts to this address, so only real push services are accepted. */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1000 || !URL.canParse(value)) return false;
  const { protocol, hostname, port } = new URL(value);
  return protocol === 'https:' && port === '' && PUSH_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

/** Sends to every device the person turned on. Returns how many accepted it. */
export async function notify(db: D1Database, userId: string, message: Message): Promise<number> {
  const { results } = await db
    .prepare('SELECT endpoint, p256dh, auth, origin FROM push_subscriptions WHERE user_id = ?')
    .bind(userId)
    .all<Subscription>();
  if (!results.length) return 0;
  const keys = await serverKeys(db);
  const text = JSON.stringify(message);

  const accepted = await Promise.all(
    results.map(async (subscription) => {
      try {
        const response = await fetch(subscription.endpoint, {
          method: 'POST',
          headers: {
            Authorization: await authorization(keys, subscription),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            // Late reminders are worse than none, so give up after four hours.
            TTL: String(4 * 3600),
            Urgency: 'high',
          },
          body: await encrypt(text, subscription),
          signal: AbortSignal.timeout(10_000),
        });
        await response.body?.cancel();
        if (response.status === 404 || response.status === 410) {
          // The app was removed or reminders were turned off on that device.
          await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(subscription.endpoint).run();
        } else if (!response.ok) {
          console.error(`Push refused by ${new URL(subscription.endpoint).hostname}: ${response.status}`);
        }
        return response.ok;
      } catch (error) {
        console.error('Push failed', error);
        return false;
      }
    }),
  );
  return accepted.filter(Boolean).length;
}
