/** The server said no, with a message written for the person using the app. */
export class RequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

/** The request never got an answer. */
export class OfflineError extends Error {
  constructor() {
    super("You're offline. Connect to the internet and try again.");
  }
}

export async function request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new OfflineError();
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new RequestError(
      response.ok ? 502 : response.status,
      data?.error?.code ?? 'server',
      data?.error?.message ?? 'Something went wrong. Please try again.',
    );
  }
  return data as T;
}

export const messageOf = (error: unknown): string =>
  error instanceof RequestError || error instanceof OfflineError
    ? error.message
    : 'Something went wrong. Please try again.';
