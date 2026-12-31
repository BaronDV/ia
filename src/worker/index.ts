import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { ApiError, sameOrigin } from './http';
import { sendReminders } from './reminders';
import { auth } from './routes/auth';
import { friends } from './routes/friends';
import { push } from './routes/push';
import { tracking } from './routes/tracking';
import { ensureSchema } from './schema';

const app = new Hono<AppEnv>().basePath('/api');

app.use('*', sameOrigin, async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
  c.header('Cache-Control', 'no-store');
});

app.route('/auth', auth);
app.route('/push', push);
app.route('/friends', friends);
app.route('/', tracking);

app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: { code: error.code, message: error.message } }, error.status);
  }
  console.error(error);
  return c.json({ error: { code: 'server', message: 'Something went wrong on the server. Please try again.' } }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    await ensureSchema(env.DB);
    await sendReminders(env.DB, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;
