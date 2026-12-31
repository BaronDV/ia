import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { request } from './api';

export const passkeysSupported = browserSupportsWebAuthn();

/** Closing the Face ID prompt is a choice, not an error worth reporting. */
export const wasCancelled = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError');

export async function addPasskey(): Promise<void> {
  const optionsJSON = await request<never>('POST', '/auth/passkey/options', {});
  const response = await startRegistration({ optionsJSON });
  await request('POST', '/auth/passkey/verify', { response });
}

export async function signInWithPasskey(): Promise<void> {
  const optionsJSON = await request<never>('POST', '/auth/login/options', {});
  const response = await startAuthentication({ optionsJSON });
  await request('POST', '/auth/login/verify', { response });
}
