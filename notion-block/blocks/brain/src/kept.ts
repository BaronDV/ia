/** What was being written, in case Notion closes the app. Some phones don't allow this, and then it lasts until you leave. */
const here = new Map<string, unknown>();
export const kept = {
  get<T>(key: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(`brain:${key}`) ?? 'null') ?? here.get(key) ?? null;
    } catch {
      return (here.get(key) as T) ?? null;
    }
  },
  set(key: string, value: unknown) {
    if (value === null) here.delete(key);
    else here.set(key, value);
    try {
      if (value === null) localStorage.removeItem(`brain:${key}`);
      else localStorage.setItem(`brain:${key}`, JSON.stringify(value));
    } catch {}
  },
};
