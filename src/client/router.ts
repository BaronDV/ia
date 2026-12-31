import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
addEventListener('popstate', notify);

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (path === location.pathname) return;
  history[options.replace ? 'replaceState' : 'pushState']({ inApp: true }, '', path);
  scrollTo(0, 0);
  notify();
}

/** Goes back inside the app, or home when the app was opened on this page. */
export function goBack(): void {
  if (history.state?.inApp) history.back();
  else navigate('/', { replace: true });
}

export const usePath = (): string =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => location.pathname);
