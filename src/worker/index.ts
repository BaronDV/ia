import { Hono } from 'hono';
import type { AppEnv } from './env';
import { ApiError, sameOrigin } from './http';
import { auth } from './routes/auth';
import { tracking } from './routes/tracking';
import { ensureSchema } from './schema';

const app = new Hono<AppEnv>().basePath('/api');

app.use('*', sameOrigin, async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
  c.header('Cache-Control', 'no-store');
});

app.route('/auth', auth);
app.route('/', tracking);

app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: { code: error.code, message: error.message } }, error.status);
  }
  console.error(error);
  return c.json({ error: { code: 'server', message: 'Something went wrong on the server. Please try again.' } }, 500);
});

export default { fetch: app.fetch };
