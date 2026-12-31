import type { Context, MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from './env';

/** An error whose message is written for the person using the app. */
export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const invalid = (message: string): ApiError => new ApiError(400, 'invalid', message);
export const notFound = (what: string): ApiError => new ApiError(404, 'not_found', `That ${what} no longer exists.`);

/** Cookies are sent automatically, so writes must come from our own pages. */
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    if (c.req.header('origin') !== new URL(c.req.url).origin) {
      throw new ApiError(403, 'origin', 'This request came from another site.');
    }
  }
  await next();
};

const MAX_BODY = 32 * 1024;

export async function body(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.length > MAX_BODY) throw new ApiError(413, 'too_large', 'That is too much text.');
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Falls through to the error below.
  }
  throw invalid('The request was not valid.');
}

/** Trimmed text of a limited length. */
export function text(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== 'string') throw invalid(`${label} is missing.`);
  const trimmed = value.trim();
  if (required && !trimmed) throw invalid(`${label} can't be empty.`);
  if (trimmed.length > max) throw invalid(`${label} can be at most ${max} characters.`);
  return trimmed;
}
