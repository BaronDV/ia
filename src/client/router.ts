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

/**
 * Leaves a page once a request finishes, unless the person already has. Call it
 * before the request to note which page that is.
 */
export function leaveWhenDone(): () => void {
  const page = location.pathname;
  return () => {
    if (location.pathname === page) goBack();
  };
}

export const usePath = (): string =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => location.pathname);
