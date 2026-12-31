import { useEffect, useState } from 'react';

const localDate = (): string => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** Today's date on this phone. Moves on at midnight if the app is left open. */
export function useToday(): string {
  const [today, setToday] = useState(localDate);
  useEffect(() => {
    const update = () => setToday(localDate());
    const timer = setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return today;
}

// iPads report themselves as Macs, but Macs have no touch screen.
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const isInstalled =
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Accepts 1,250.50 and 12,5. Returns null when it isn't a positive amount. */
export function parseAmount(input: string): number | null {
  let value = input.replace(/[^\d.,]/g, '');
  value = /^\d+,\d{1,2}$/.test(value) ? value.replace(',', '.') : value.replaceAll(',', '');
  const amount = Math.round(Number(value) * 100) / 100;
  return value && Number.isFinite(amount) && amount > 0 ? amount : null;
}

export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
