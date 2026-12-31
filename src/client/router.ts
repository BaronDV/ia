import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/**
 * The browser goes back a moment after it's asked to. Until then, a second "back"
 * could leave the app, and a page opened in between would be the one gone back from.
 */
let goingBack = false;
let afterwards: (() => void) | null = null;

function arrived(): void {
  if (!goingBack) return;
  goingBack = false;
  const next = afterwards;
  afterwards = null;
  next?.();
}

addEventListener('popstate', () => {
  notify();
  arrived();
});

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (goingBack) {
    afterwards = () => navigate(path, options);
    return;
  }
  if (path === location.pathname) return;
  // Replacing a page doesn't add one to go back to, so it keeps that page's state.
  if (options.replace) history.replaceState(history.state, '', path);
  else history.pushState({ inApp: true }, '', path);
  scrollTo(0, 0);
  notify();
}

/** Goes back inside the app, or home when the app was opened on this page. */
export function goBack(): void {
  if (goingBack) return;
  if (!history.state?.inApp) return navigate('/', { replace: true });
  goingBack = true;
  history.back();
  setTimeout(arrived, 1000); // in case the browser never says it's done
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
